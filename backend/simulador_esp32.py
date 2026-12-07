import time
import random
import requests

API_URL = "http://127.0.0.1:8000"
DISPOSITIVO_ID = "modulo_piloto_01"

# Estado inicial simulado del mini invernadero
humedad_suelo = 45.0
temperatura = 21.0
humedad_aire = 72.0
valvula_activa = False

print("🌱 Iniciando simulador ESP32 (Presiona Ctrl+C para detener)...")

while True:
    try:
        # 1. Consultar configuración actual (setpoints y modo AUTO/MANUAL)
        res_cfg = requests.get(
            f"{API_URL}/api/configuracion",
            params={"dispositivo_id": DISPOSITIVO_ID},
            timeout=5
        )
        config = res_cfg.json()

        modo = config.get("modo_operacion", "AUTO")
        h_min = config.get("humedad_min", 40.0)
        h_max = config.get("humedad_max", 60.0)
        valvula_manual = config.get("valvula_manual", False)

        # 2. Lógica de control (Edge Computing + Histéresis)
        if modo == "MANUAL":
            valvula_activa = valvula_manual
        else:
            if humedad_suelo < h_min:
                valvula_activa = True
            elif humedad_suelo >= h_max:
                valvula_activa = False

        # 3. Simular comportamiento físico del invernadero
        if valvula_activa:
            humedad_suelo = min(100.0, humedad_suelo + random.uniform(2.5, 4.5))
        else:
            humedad_suelo = max(0.0, humedad_suelo - random.uniform(1.0, 2.5))

        temperatura = round(max(15.0, min(28.0, temperatura + random.uniform(-0.4, 0.4))), 2)
        humedad_aire = round(max(55.0, min(92.0, humedad_aire + random.uniform(-1.0, 1.0))), 2)
        humedad_suelo = round(humedad_suelo, 2)

        # 4. Enviar telemetría al Backend (Contrato JSON)
        payload = {
            "dispositivo_id": DISPOSITIVO_ID,
            "humedad_suelo": humedad_suelo,
            "temperatura": temperatura,
            "humedad_aire": humedad_aire,
            "valvula_activa": valvula_activa,
            "modo": modo
        }

        res_post = requests.post(f"{API_URL}/api/lecturas", json=payload, timeout=5)
        estado_txt = "ABIERTA 💧" if valvula_activa else "CERRADA"
        print(
            f"[{res_post.status_code}] Suelo: {humedad_suelo}% | "
            f"Temp: {temperatura}°C | Aire: {humedad_aire}% | "
            f"Válvula: {estado_txt} ({modo})"
        )

    except Exception as e:
        print(f"⚠️ Error de conexión con la API: {e}")

    time.sleep(5)