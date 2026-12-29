"""
Simulador del módulo ESP32 del invernadero (v3.6).

Hardware que representa:
  - 2 sensores capacitivos de humedad de suelo v1.2 (Zona A = Freedom, Zona B = Mondial)
  - 2 bombas de 12 V (una por zona, cada una riega 2 plantas)
  - 1 DHT22 (temperatura y humedad del aire)
  - 1 HC-SR04 (nivel del tanque, ya convertido a %)
  - 1 fotocelda LDR (luz, en %)
  - 1 ventilador para regular la temperatura
  - 1 MQ-135 (CO2 equivalente aproximado, en ppm)
  - 2 sondas DS18B20 (temperatura de la raíz, una por zona)
  - 1 módulo TDS en el tanque (se mide cada hora o cuando la página pulsa "Medir ahora")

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
HISTERESIS_VENTILADOR = 1.0  # °C: el ventilador se apaga a (umbral - 1), igual que el firmware


# Lectura cruda del sensor de suelo en seco y en saturado de fábrica (los valores iniciales del .ino)
FABRICA = {"a": (1627, 735), "b": (1382, 490)}   # los mismos del firmware v3.14
SESGO_SONDA = 0.78   # la sonda TDS simulada lee 22 % de menos hasta que se calibra desde la página


# --- Riego por balance hídrico (mismas constantes y fórmulas que el firmware v3.11) ---
RA_QUITO = 15.0
KC = {"a": 1.05, "b": 0.95}            # Freedom, Mondial
AREA_ZONA_M2, FACTOR_COB_FC, EFICIENCIA_ER = 0.36, 0.85, 0.90
CAUDAL_ZONA_LH = 4.0                   # 2 goteros x 2 L/h por zona
DOSIS_MIN_L, DOSIS_MAX_S, DOSIS_EMERGENCIA_S = 0.05, 90.0, 45.0
DEFICIT_MAX_L, CREDITO_MAX_L = 0.25, 0.50
GANANCIA_SUELO = 60.0                  # % de humedad que sube el suelo por cada litro (maceta pequeña)
LITROS_MANUAL_POR_CICLO = 0.06         # un ciclo en MANUAL equivale a ~50 s de bomba


def necesidad_diaria(zona, t_max, t_min):
    """FAO-56 / Hargreaves: ETc (mm/día) y litros por día de la zona."""
    t_media = (t_max + t_min) / 2
    delta = max(t_max - t_min, 4.0)
    eto = 0.0023 * (t_media + 17.8) * math.sqrt(delta) * RA_QUITO
    etc = KC[zona] * eto
    return etc, etc * AREA_ZONA_M2 * FACTOR_COB_FC / EFICIENCIA_ER


def decidir_riego(pct, h_min, h_max, deficit, tanque_ok, luz_ok):
    """Devuelve (litros_a_regar, motivo). Techo del sensor > seguridades > piso del sensor > balance."""
    if pct >= h_max:
        return 0.0, "techo"
    if not tanque_ok or not luz_ok:
        return 0.0, "bloqueado"
    emergencia = pct < h_min
    if emergencia or deficit >= DOSIS_MIN_L:
        seg = min(DOSIS_MAX_S, max(deficit / CAUDAL_ZONA_LH * 3600, DOSIS_EMERGENCIA_S if emergencia else DOSIS_MIN_L / CAUDAL_ZONA_LH * 3600))
        return CAUDAL_ZONA_LH * seg / 3600, "emergencia" if emergencia else "balance"
    return 0.0, "espera"


def luz_simulada(hora):
    """Curva de día: 0 % de noche, máximo al mediodía (6 h a 18 h)."""
    if hora < 6 or hora > 18:
        return 0.0
    return max(0.0, math.sin((hora - 6) / 12 * math.pi)) * 100


def main():
    parser = argparse.ArgumentParser(description="Simulador del ESP32 del invernadero")
    parser.add_argument("--intervalo", type=float, default=5, help="segundos entre lecturas")
    parser.add_argument("--aceleracion", type=float, default=120,
                        help="cuántos segundos simulados pasan por cada segundo real (el déficit de agua crece a ese ritmo)")
    parser.add_argument("--consumo", type=float, default=1.0,
                        help="cuánta agua pierde realmente el suelo respecto a lo que calcula la fórmula (1 = acierta, 0.5 = la fórmula sobrestima)")
    parser.add_argument("--nivel", type=float, default=90, help="nivel inicial del tanque (%%)")
    parser.add_argument("--ph", type=float, default=6.1, help="pH del suelo que simula el sensor RS485")
    parser.add_argument("--hora", type=float, default=None, help="hora simulada fija (0-23)")
    parser.add_argument("--tds-cada", type=float, default=3600, help="segundos entre mediciones automáticas de TDS")
    parser.add_argument("--evaluar-sustrato", type=float, default=60,
                        help="segundos tras terminar un riego para evaluar el drenaje (en el firmware real son 15 min)")
    args = parser.parse_args()

    # Estado inicial simulado
    suelo = {"a": 48.0, "b": 52.0}
    bomba = {"a": False, "b": False}
    temperatura = 22.0
    humedad_aire = 70.0
    ventilador = False
    nivel_tanque = max(0.0, min(100.0, args.nivel))
    co2 = 560.0
    temp_suelo = {"a": 19.5, "b": 20.5}
    ph = args.ph   # pH del suelo (sensor RS485): deriva lenta alrededor de este valor
    ultimo_id_tds = None      # se fija con la primera configuración, para no repetir tras un reinicio
    ultima_tds = 0.0          # 0 => mide al arrancar
    tds_agua = 190.0          # ppm base del agua del tanque
    fin_riego = {"a": None, "b": None}   # instante en que terminó el último riego de cada zona
    bomba_previa = {"a": False, "b": False}
    deficit = {"a": 0.0, "b": 0.0}
    litros_pend = {"a": 0.0, "b": 0.0}
    temps_recientes = []                  # (instante real, temperatura) de las últimas 24 h
    ultimo_ciclo = time.time()
    necesidad, etc_zona = {"a": 0.0, "b": 0.0}, {"a": 0.0, "b": 0.0}
    motivo = {"a": "espera", "b": "espera"}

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
                "a": (config.get("humedad_min_a", 40.0), config.get("humedad_max_a", 75.0)),
                "b": (config.get("humedad_min_b", 65.0), config.get("humedad_max_b", 80.0)),
            }
            temp_ventilador = config.get("temp_ventilador", 26.0)
            ventilador_manual = config.get("ventilador_manual")  # None = automático

            # Calibración: el sensor "físico" da una lectura cruda (suelo seco = valor alto) y la placa la
            # convierte a % con los puntos seco/húmedo de la configuración, igual que el firmware v3.10.
            crudo, pct = {}, {}
            for z in ("a", "b"):
                seco_f, humedo_f = FABRICA[z]
                seco = int(config.get(f"suelo_seco_{z}", seco_f))
                humedo = int(config.get(f"suelo_humedo_{z}", humedo_f))
                crudo[z] = int(round(seco_f - suelo[z] / 100 * (seco_f - humedo_f) + random.uniform(-6, 6)))
                pct[z] = max(0.0, min(100.0, (crudo[z] - seco) / (humedo - seco) * 100)) if seco != humedo else 0.0

            ahora = datetime.now()
            hora = args.hora if args.hora is not None else ahora.hour + ahora.minute / 60
            luz = luz_simulada(hora)

            # 2. Lógica de control en el borde
            tanque_ok = nivel_tanque > NIVEL_MINIMO_BOMBAS
            luz_ok = luz <= 85                              # con luz muy fuerte no se riega (evaporación)
            ahora_s = time.time()
            dt_sim = max(0.0, ahora_s - ultimo_ciclo) * args.aceleracion
            ultimo_ciclo = ahora_s
            temps_recientes = [(t, v) for t, v in temps_recientes if ahora_s - t < 86400] + [(ahora_s, temperatura)]
            t_max = max(v for _, v in temps_recientes)
            t_min = min(v for _, v in temps_recientes)
            litros_ciclo = {"a": 0.0, "b": 0.0}
            for z in ("a", "b"):
                etc_zona[z], necesidad[z] = necesidad_diaria(z, t_max, t_min)
                deficit[z] = min(DEFICIT_MAX_L, deficit[z] + necesidad[z] * dt_sim / 86400)
                if modo == "MANUAL":
                    quiere = bool(config.get(f"bomba_{z}_manual", False))
                    litros_ciclo[z] = LITROS_MANUAL_POR_CICLO if (quiere and tanque_ok) else 0.0
                    motivo[z] = "manual"
                else:
                    litros_ciclo[z], motivo[z] = decidir_riego(pct[z], *limites[z], deficit[z], tanque_ok, luz_ok)
                    if motivo[z] == "techo":
                        deficit[z] = min(deficit[z], 0.0)       # suelo saturado: nada que reponer
                    quiere = litros_ciclo[z] > 0
                # Seguridad: nunca regar en seco
                bomba[z] = quiere and tanque_ok
                if bomba[z]:
                    deficit[z] = max(-CREDITO_MAX_L, deficit[z] - litros_ciclo[z])
                    litros_pend[z] += litros_ciclo[z]

            if ventilador_manual is not None:
                ventilador = bool(ventilador_manual)
            elif temperatura > temp_ventilador:
                ventilador = True
            elif temperatura <= temp_ventilador - HISTERESIS_VENTILADOR:
                ventilador = False

            # 2b. TDS: la página sube "tds_solicitud_id" y la placa mide al verlo cambiar
            id_tds = int(config.get("tds_solicitud_id", 0))
            if ultimo_id_tds is None:
                ultimo_id_tds = id_tds
            medir_tds = False
            id_para_enviar = None
            if id_tds > ultimo_id_tds:
                medir_tds, id_para_enviar, ultimo_id_tds = True, id_tds, id_tds
            elif time.time() - ultima_tds >= args.tds_cada:
                medir_tds = True

            # 3. Simular la física del invernadero
            for z in ("a", "b"):
                # El suelo pierde agua según lo que pide la planta (por --consumo) y gana lo que se riega
                perdida = args.consumo * necesidad[z] * GANANCIA_SUELO * dt_sim / 86400 * random.uniform(0.9, 1.1)
                suelo[z] = max(0.0, min(100.0, suelo[z] - perdida))
                if bomba[z]:
                    suelo[z] = min(100.0, suelo[z] + GANANCIA_SUELO * litros_ciclo[z])
                    nivel_tanque = max(0.0, nivel_tanque - CONSUMO_POR_BOMBA)

            objetivo_temp = 19 + luz / 100 * 8 - (5 if ventilador else 0)
            temperatura += (objetivo_temp - temperatura) * 0.15 + random.uniform(-0.2, 0.2)
            temperatura = round(max(12.0, min(40.0, temperatura)), 2)

            co2 += (420 + 600 * luz / 100 - co2) * 0.05 + random.uniform(-15, 15) + (25 if not ventilador else -40)
            co2 = max(380.0, min(2500.0, co2))
            for z in ("a", "b"):
                temp_suelo[z] += (temperatura - 3 - temp_suelo[z]) * 0.03 + random.uniform(-0.05, 0.05)
            ph += (args.ph - ph) * 0.002 + random.uniform(-0.01, 0.01)   # el pH casi no cambia en minutos

            humedad_aire += random.uniform(-0.8, 0.8)
            humedad_aire += 0.4 * (bomba["a"] + bomba["b"]) - (0.6 if ventilador else 0)
            humedad_aire = round(max(55.0, min(92.0, humedad_aire)), 2)

            # 4. Enviar telemetría (contrato JSON)
            payload = {
                "dispositivo_id": DISPOSITIVO_ID,
                "humedad_suelo_a": round(pct["a"], 2),
                "humedad_suelo_b": round(pct["b"], 2),
                "crudo_a": crudo["a"],
                "crudo_b": crudo["b"],
                "temperatura": temperatura,
                "humedad_aire": humedad_aire,
                "luz": round(luz, 1),
                "nivel_tanque": round(nivel_tanque, 1),
                "bomba_a": bomba["a"],
                "bomba_b": bomba["b"],
                "ventilador": ventilador,
                "modo": modo,
                "co2_ppm": round(co2),
                "humedad_rs485": round(max(0.0, min(100.0, (suelo["a"] + suelo["b"]) / 2 * 0.95 + random.uniform(-0.4, 0.4))), 1),
                "temp_rs485": round((temp_suelo["a"] + temp_suelo["b"]) / 2 - 0.4, 1),
                "ph_suelo": round(max(3.0, min(9.0, ph + random.uniform(-0.05, 0.05))), 1),
                "temp_suelo_a": round(temp_suelo["a"], 1),
                "temp_suelo_b": round(temp_suelo["b"], 1),
                "vpd_kpa": round(max(0.0, min(10.0, 0.6108 * math.exp(17.27 * temperatura / (temperatura + 237.3)) * (1 - humedad_aire / 100))), 2),
                "etc_a": round(etc_zona["a"], 2),
                "etc_b": round(etc_zona["b"], 2),
                "necesidad_a": round(necesidad["a"], 3),
                "necesidad_b": round(necesidad["b"], 3),
                "deficit_a": round(deficit["a"], 3),
                "deficit_b": round(deficit["b"], 3),
            }
            for z in ("a", "b"):
                if litros_pend[z] > 0:
                    payload[f"litros_{z}"] = round(min(litros_pend[z], 4.9), 4)

            if medir_tds:
                # EC REAL de lo que hay en el tanque (según lo que la página pidió medir) y lectura de una sonda
                # descalibrada (lee SESGO_SONDA veces el valor real). La placa multiplica por el factor de la página.
                tipo_med = config.get("tds_tipo", "agua") if id_para_enviar is not None else (
                    "fertilizante" if config.get("tanque_fertilizante") else "agua")
                ec_real = {"agua": tds_agua * 2, "fertilizante": tds_agua * 2 + 700, "patron": 1413.0}[tipo_med]
                ec_crudo = max(0.0, ec_real * SESGO_SONDA * random.uniform(0.985, 1.015))
                factor = float(config.get("tds_factor", 1.0))
                if not 0.3 <= factor <= 3.0:
                    factor = 1.0
                ppm = ec_crudo * factor / 2
                payload["tds_ppm"] = round(ppm)
                payload["ec_us_cm"] = round(ppm) * 2
                payload["ec_crudo_us_cm"] = round(ec_crudo)
                if id_para_enviar is not None:
                    payload["tds_solicitud_id"] = id_para_enviar
                ultima_tds = time.time()

            # Drenaje: valor SIMULADO (zona A drena normal, zona B lento) cuando pasa el tiempo tras el riego
            for z, tasa in (("a", random.uniform(0.3, 0.5)), ("b", random.uniform(0.04, 0.09))):
                if bomba_previa[z] and not bomba[z]:
                    fin_riego[z] = time.time()
                bomba_previa[z] = bomba[z]
                if fin_riego[z] and time.time() - fin_riego[z] >= args.evaluar_sustrato:
                    payload[f"drenaje_{z}"] = round(tasa, 2)
                    fin_riego[z] = None
            res_post = requests.post(f"{API_URL}/api/lecturas", json=payload, headers=HEADERS, timeout=5)
            if res_post.status_code == 201:                 # solo se descuenta lo que el servidor confirmó
                for z in ("a", "b"):
                    litros_pend[z] = max(0.0, litros_pend[z] - payload.get(f"litros_{z}", 0.0))

            def estado(x):
                return "💧ON " if x else "off "

            print(
                f"[{res_post.status_code}] {modo:6} | "
                f"A {payload['humedad_suelo_a']:5.1f}% {estado(bomba['a'])}({deficit['a']:+.3f} L {motivo['a']}) | "
                f"B {payload['humedad_suelo_b']:5.1f}% {estado(bomba['b'])}({deficit['b']:+.3f} L {motivo['b']}) | "
                f"T {temperatura:4.1f}°C {'🌀' if ventilador else '  '}| "
                f"HR {humedad_aire:4.1f}% | Luz {luz:3.0f}% | Tanque {nivel_tanque:4.1f}% | "
                f"CO2 {co2:4.0f} ppm | Raíz A {temp_suelo['a']:4.1f}°C B {temp_suelo['b']:4.1f}°C"
                + (f" | TDS {payload['tds_ppm']} ppm" if "tds_ppm" in payload else "")
                + (f" | drenaje {payload.get('drenaje_a', '-')}/{payload.get('drenaje_b', '-')}"
                   if "drenaje_a" in payload or "drenaje_b" in payload else "")
                + ("  ⚠️ tanque bajo: bombas bloqueadas" if not tanque_ok else "")
            )

        except Exception as e:
            print(f"⚠️ Error de conexión con la API: {e}")

        time.sleep(args.intervalo)


if __name__ == "__main__":
    main()
