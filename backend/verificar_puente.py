"""
Verifica el puente ESP32 <-> backend DESDE LA PC, antes (o mientras) pruebas el ESP32.

Uso (desde la carpeta backend/, con el backend ya arrancado con --host 0.0.0.0):
  python verificar_puente.py                 # revisa red, puerto y API key
  python verificar_puente.py --esperar       # además, muestra en vivo las lecturas que llegan del ESP32
  python verificar_puente.py --enviar-prueba # además, envía UNA lectura falsa (queda guardada en la base)

Lee DEVICE_API_KEY del archivo .env (igual que el simulador).
"""
import argparse
import getpass
import os
import socket
import sys
import time

import requests
from dotenv import load_dotenv

load_dotenv()

DISPOSITIVO_ID = "modulo_piloto_01"
OK, FALLO = "[ OK ]", "[FALLO]"


def ip_local() -> str:
    """IP de esta PC en la red (la que debe ir en API_URL del ESP32)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # no envía nada; solo elige la interfaz de red
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--puerto", type=int, default=8000)
    ap.add_argument("--esperar", action="store_true", help="muestra las lecturas nuevas que lleguen")
    ap.add_argument("--enviar-prueba", action="store_true", help="envía una lectura falsa de prueba")
    args = ap.parse_args()

    clave = os.getenv("DEVICE_API_KEY")
    if not clave:
        sys.exit(f"{FALLO} Falta DEVICE_API_KEY en el archivo .env (debe estar en la carpeta backend/)")

    ip = ip_local()
    print(f"IP de esta PC en la red: {ip}")
    print(f'En secrets.h del ESP32:  #define API_URL "http://{ip}:{args.puerto}"\n')
    if ip.startswith("127."):
        print(f"{FALLO} No se detectó una red (¿WiFi apagado?). El ESP32 no podrá conectarse.")

    # 1) El backend responde en la IP de la red (no solo en localhost)
    base = f"http://{ip}:{args.puerto}"
    try:
        r = requests.get(base + "/", timeout=5)
        print(f"{OK if r.ok else FALLO} Backend responde en {base}  (HTTP {r.status_code})")
    except requests.RequestException as e:
        print(f"{FALLO} No responde en {base}: {e.__class__.__name__}")
        print("       - ¿Arrancaste con: uvicorn main:app --host 0.0.0.0 --port 8000 ?")
        print("       - ¿El firewall de Windows permite el puerto 8000 en red privada?")
        sys.exit(1)

    # 2) La API key del .env es aceptada
    r = requests.get(
        base + "/api/dispositivo/configuracion",
        params={"dispositivo_id": DISPOSITIVO_ID},
        headers={"X-API-Key": clave},
        timeout=5,
    )
    if r.status_code == 200:
        print(f"{OK} La API key del .env es válida. Configuración actual: modo {r.json().get('modo_operacion')}")
    else:
        print(f"{FALLO} La API key fue rechazada (HTTP {r.status_code}). Revisa DEVICE_API_KEY y seed_seguridad.py")
        sys.exit(1)
    print("       Recuerda: la misma clave debe estar en DEVICE_API_KEY de secrets.h del ESP32.")

    # 3) Lectura de prueba (opcional)
    if args.enviar_prueba:
        prueba = {
            "dispositivo_id": DISPOSITIVO_ID, "humedad_suelo_a": 50, "humedad_suelo_b": 50,
            "temperatura": 22, "humedad_aire": 65, "luz": 50, "nivel_tanque": 80, "modo": "AUTO",
        }
        r = requests.post(base + "/api/lecturas", json=prueba, headers={"X-API-Key": clave}, timeout=5)
        print(f"{OK if r.status_code == 201 else FALLO} Lectura de prueba enviada (HTTP {r.status_code})")

    # 4) Ver llegar las lecturas del ESP32 (requiere iniciar sesión como usuario)
    if args.esperar:
        print("\nInicia sesión con tu usuario de la página para ver las lecturas llegar:")
        email = input("  Correo: ").strip()
        r = requests.post(
            base + "/api/auth/login",
            json={"email": email, "password": getpass.getpass("  Contraseña: ")},
            timeout=5,
        )
        if r.status_code != 200:
            sys.exit(f"{FALLO} No se pudo iniciar sesión (HTTP {r.status_code})")
        cab = {"Authorization": f"Bearer {r.json()['token']}"}
        print("\nEsperando lecturas (Ctrl+C para salir)...\n")
        ultimo = None
        while True:
            try:
                r = requests.get(base + "/api/lecturas/ultima", headers=cab, timeout=5)
                if r.status_code == 200 and r.json()["timestamp"] != ultimo:
                    d = r.json()
                    ultimo = d["timestamp"]
                    print(
                        f"{ultimo}  A {d.get('humedad_suelo_a')}%  B {d.get('humedad_suelo_b')}%  "
                        f"T {d.get('temperatura')}°C  HR {d.get('humedad_aire')}%  "
                        f"Luz {d.get('luz')}%  Tanque {d.get('nivel_tanque')}%"
                    )
            except requests.RequestException as e:
                print(f"{FALLO} {e.__class__.__name__}")
            except KeyboardInterrupt:
                break
            time.sleep(2)


if __name__ == "__main__":
    main()