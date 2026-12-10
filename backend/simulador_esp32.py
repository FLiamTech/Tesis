"""
Simulador del módulo ESP32 del invernadero (v3).

Hardware que representa:
  - 2 sensores capacitivos de humedad de suelo v1.2 (Zona A = Freedom, Zona B = Mondial)
  - 2 bombas de 12 V (una por zona, cada una riega 2 plantas)
  - 1 DHT22 (temperatura y humedad del aire)
  - 1 HC-SR04 (nivel del tanque, ya convertido a %)
  - 1 fotocelda LDR (luz, en %)
  - 1 ventilador para regular la temperatura

Uso:
  python simulador_esp32.py                      # ciclo cada 5 s, tanque al 90 %
  python simulador_esp32.py --intervalo 1        # más rápido para pruebas
  python simulador_esp32.py --nivel 8            # probar la alerta de tanque casi vacío
  python simulador_esp32.py --hora 13            # fijar la hora simulada (0-23), para tener luz/calor
"""
import argparse
import math
import os
import random
import time
from datetime import datetime

import requests
from dotenv import load_dotenv

load_dotenv()

API_URL = os.getenv("API_URL", "http://127.0.0.1:8000")
DISPOSITIVO_ID = "modulo_piloto_01"
DEVICE_API_KEY = os.getenv("DEVICE_API_KEY")

if not DEVICE_API_KEY:
    raise SystemExit("Falta DEVICE_API_KEY en .env")

HEADERS = {"X-API-Key": DEVICE_API_KEY}

# Reglas físicas del prototipo (deben replicarse en el firmware)
NIVEL_MINIMO_BOMBAS = 10.0   # % de tanque por debajo del cual las bombas NO arrancan
CONSUMO_POR_BOMBA = 0.3      # % de tanque que gasta una bomba por ciclo
HISTERESIS_VENTILADOR = 2.0  # °C: el ventilador se apaga a (umbral - 2)


def decidir_bomba(humedad, h_min, h_max, activa):
    """Histéresis: enciende bajo el mínimo, apaga al llegar al máximo, y si no, mantiene."""
    if humedad < h_min:
        return True
    if humedad >= h_max:
        return False
    return activa


def luz_simulada(hora):
    """Curva de día: 0 % de noche, máximo al mediodía (6 h a 18 h)."""
    if hora < 6 or hora > 18:
        return 0.0
    return max(0.0, math.sin((hora - 6) / 12 * math.pi)) * 100


def main():
    parser = argparse.ArgumentParser(description="Simulador del ESP32 del invernadero")
    parser.add_argument("--intervalo", type=float, default=5, help="segundos entre lecturas")
    parser.add_argument("--nivel", type=float, default=90, help="nivel inicial del tanque (%%)")
    parser.add_argument("--hora", type=float, default=None, help="hora simulada fija (0-23)")
    args = parser.parse_args()

    # Estado inicial simulado
    suelo = {"a": 48.0, "b": 52.0}
    bomba = {"a": False, "b": False}
    temperatura = 22.0
    humedad_aire = 70.0
    ventilador = False
    nivel_tanque = max(0.0, min(100.0, args.nivel))

    print("🌱 Simulador ESP32 v3 (Ctrl+C para detener)")
    print("   Zona A = Freedom | Zona B = Mondial")

    while True:
        try:
            # 1. Consultar configuración (setpoints, modo y órdenes manuales)
            res_cfg = requests.get(
                f"{API_URL}/api/dispositivo/configuracion",
                params={"dispositivo_id": DISPOSITIVO_ID},
                headers=HEADERS,
                timeout=5,
            )
            res_cfg.raise_for_status()
            config = res_cfg.json()

            modo = config.get("modo_operacion", "AUTO")
            limites = {
                "a": (config.get("humedad_min_a", 40.0), config.get("humedad_max_a", 60.0)),
                "b": (config.get("humedad_min_b", 45.0), config.get("humedad_max_b", 65.0)),
            }
            temp_ventilador = config.get("temp_ventilador", 25.0)
            ventilador_manual = config.get("ventilador_manual")  # None = automático

            ahora = datetime.now()
            hora = args.hora if args.hora is not None else ahora.hour + ahora.minute / 60
            luz = luz_simulada(hora)

            # 2. Lógica de control en el borde
            tanque_ok = nivel_tanque > NIVEL_MINIMO_BOMBAS
            for z in ("a", "b"):
                if modo == "MANUAL":
                    quiere = bool(config.get(f"bomba_{z}_manual", False))
                else:
                    quiere = decidir_bomba(suelo[z], *limites[z], bomba[z])
                # Seguridad: nunca regar en seco
                bomba[z] = quiere and tanque_ok

            if ventilador_manual is not None:
                ventilador = bool(ventilador_manual)
            elif temperatura > temp_ventilador:
                ventilador = True
            elif temperatura <= temp_ventilador - HISTERESIS_VENTILADOR:
                ventilador = False

            # 3. Simular la física del invernadero
            for z in ("a", "b"):
                if bomba[z]:
                    suelo[z] = min(100.0, suelo[z] + random.uniform(2.5, 4.5))
                    nivel_tanque = max(0.0, nivel_tanque - CONSUMO_POR_BOMBA)
                else:
                    suelo[z] = max(0.0, suelo[z] - random.uniform(0.8, 2.0))

            objetivo_temp = 19 + luz / 100 * 8 - (5 if ventilador else 0)
            temperatura += (objetivo_temp - temperatura) * 0.15 + random.uniform(-0.2, 0.2)
            temperatura = round(max(12.0, min(40.0, temperatura)), 2)

            humedad_aire += random.uniform(-0.8, 0.8)
            humedad_aire += 0.4 * (bomba["a"] + bomba["b"]) - (0.6 if ventilador else 0)
            humedad_aire = round(max(55.0, min(92.0, humedad_aire)), 2)

            # 4. Enviar telemetría (contrato JSON)
            payload = {
                "dispositivo_id": DISPOSITIVO_ID,
                "humedad_suelo_a": round(suelo["a"], 2),
                "humedad_suelo_b": round(suelo["b"], 2),
                "temperatura": temperatura,
                "humedad_aire": humedad_aire,
                "luz": round(luz, 1),
                "nivel_tanque": round(nivel_tanque, 1),
                "bomba_a": bomba["a"],
                "bomba_b": bomba["b"],
                "ventilador": ventilador,
                "modo": modo,
            }
            res_post = requests.post(f"{API_URL}/api/lecturas", json=payload, headers=HEADERS, timeout=5)

            def estado(x):
                return "💧ON " if x else "off "

            print(
                f"[{res_post.status_code}] {modo:6} | "
                f"A {payload['humedad_suelo_a']:5.1f}% {estado(bomba['a'])}| "
                f"B {payload['humedad_suelo_b']:5.1f}% {estado(bomba['b'])}| "
                f"T {temperatura:4.1f}°C {'🌀' if ventilador else '  '}| "
                f"HR {humedad_aire:4.1f}% | Luz {luz:3.0f}% | Tanque {nivel_tanque:4.1f}%"
                + ("  ⚠️ tanque bajo: bombas bloqueadas" if not tanque_ok else "")
            )

        except Exception as e:
            print(f"⚠️ Error de conexión con la API: {e}")

        time.sleep(args.intervalo)


if __name__ == "__main__":
    main()