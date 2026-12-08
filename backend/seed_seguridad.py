import os
from datetime import datetime, timezone
from dotenv import load_dotenv

load_dotenv()

from database import col_config, col_usuarios
from auth import hashear_api_key

DISPOSITIVO_ID = "modulo_piloto_01"
DEVICE_API_KEY = os.getenv("DEVICE_API_KEY")

if not DEVICE_API_KEY:
    raise SystemExit("Falta DEVICE_API_KEY en .env")

col_config.update_one(
    {"dispositivo_id": DISPOSITIVO_ID},
    {"$set": {
        "api_key_hash": hashear_api_key(DEVICE_API_KEY),
        "actualizado_en": datetime.now(timezone.utc),
    }},
    upsert=True,
)

# Índice único para que no existan dos usuarios con el mismo email
col_usuarios.create_index("email", unique=True)

print("✅ API Key registrada (hash) y colección 'usuarios' lista.")