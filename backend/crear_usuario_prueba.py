from datetime import datetime, timezone
from database import col_usuarios
from auth import hashear_password

col_usuarios.update_one(
    {"email": "intruso@test.com"},
    {"$set": {
        "nombre": "Intruso",
        "email": "intruso@test.com",
        "password_hash": hashear_password("Prueba12345"),
        "dispositivos": [],
        "creado_en": datetime.now(timezone.utc),
    }},
    upsert=True,
)
print("Usuario de prueba creado sin dispositivos")