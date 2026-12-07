import os
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pymongo import MongoClient, DESCENDING
from dotenv import load_dotenv

# Variable de entorno .env
load_dotenv()

MONGO_URI = os.getenv("MONGO_URI")
DB_NAME = os.getenv("DB_NAME", "invernadero_iot")

# Conexion a MongoDB
client = MongoClient(MONGO_URI)
db = client[DB_NAME]
col_lecturas = db["lecturas"]
col_config = db["configuracion"]

app = FastAPI(
    title="Api Invernadero IoT - Cultivo de Rosas",
    description="Backend para telemetría de sensores y control de riego automatizado",
    version="1.0.0"
)

# Permiso de peticion por parte del Frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Luego de produccion se puede restringir a la URL de Vercel
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Modelos de datos [Contrato JSON con el ESP32 y React] -- Datos Mayerli

class LecturaIn(BaseModel):
    dispositivo_id: str = "modulo_piloto_01"
    humedad_suelo: float =  Field(..., ge=0, le=100)
    temperatura: float = Field(..., ge=-10, le=60)
    humedad_aire: float = Field(..., ge=0, le=100)
    valvula_activa: bool
    modo: str = "AUTO" # "AUTO" o "MANUAL"

class ConfiguracionIn(BaseModel):
    variedad: str = "Freedom"
    humedad_min: float = Field(40.0, ge=0, le=100)
    humedad_max: float = Field(60.0, ge=0, le=100)
    modo_operacion: str = "AUTO"  # "AUTO" o "MANUAL"
    valvula_manual: bool = False

# ENDPOINTS

@app.get("/")
def verificar_estado():
    return {"mensaje" : "API Invernadero IoT operativa y conectadad a MongoDB Atlas"}

# 1. Recibir datos del ESP32 o Simulador para guardarlos en Time-Series
@app.post("/api/lecturas")
def guardar_lectura(lectura: LecturaIn):
    documento = lectura.model_dump()
    documento["timestamp"] = datetime.now( timezone.utc) # MongoDB Time-Series exige que 'timestamp' sea un objeto datetime real

    resultado = col_lecturas.insert_one(documento)
    return {
        "status": "ok",
        "id": str(resultado.inserted_id),
        "timestamp": documento["timestamp"]
    }

# 2. Obtener la ultima lectura (Targetas en vivo de React)
@app.get("/api/lecturas/ultima")
def obtener_ultima_lectura(dispositivo_id: str = "modulo_piloto_01"):
    dato = col_lecturas.find_one(
        {"dispositivo_id": dispositivo_id},
        sort=[("timestamp", DESCENDING)]
    )
    if not dato:
        raise HTTPException(status_code=404, detail="Aun no existen lecturas registradas")

    dato["_id"] = str(dato["_id"])
    return dato

# 3. Obtener historial reciente (Graficas de Recharts)
@app.get("/api/lecturas/historial")
def obtener_historial(dispositivo_id: str = "modulo_piloto_01", limite: int = 50):
    cursor = col_lecturas.find(
        {"dispositivo_id": dispositivo_id}
    ).sort("timestamp", DESCENDING).limit(limite)

    historial = []
    for doc in cursor:
        doc["_id"] = str(doc["_id"])
        historial.append(doc)

    # Invertimos la lista para que las graficas vayan de mas antiguo a mas reciente
    historial.reverse()
    return historial
    
# 4. Leer configuracion actual (Consulta tanto React como el ESP32)
@app.get("/api/configuracion")
def obtener_configuracion(dispositivo_id: str = "modulo_piloto_01"):
    config = col_config.find_one({"dispositivo_id": dispositivo_id})

    # Si es la primera vez, creamos la configuracion por defecto automaticamente
    if not config:
        config_defecto = {
            "dispositivo_id": dispositivo_id,
            "variedad": "Freedom",
            "humedad_min": 40.0,
            "humedad_max": 60.0,
            "modo_operacion": "AUTO",
            "valvula_manual": False,
            "actualizado_en": datetime.now(timezone.utc)
        }
        col_config.insert_one(config_defecto)
        config = col_config.find_one({"dispositivo_id": dispositivo_id})

    config["_id"] = str(config["_id"])
    return config

# 5. Actualizar umbrales o activar boton manual de emergencia desde React
@app.put("/api/configuracion")
def actualizar_configuracion(nueva_config: ConfiguracionIn, dispositivo_id: str = "modulo_piloto_01"):
    datos = nueva_config.model_dump()
    datos["dispositivo_id"] = dispositivo_id
    datos["actualizado_en"] = datetime.now(timezone.utc)

    col_config.update_one(
        {"dispositivo_id": dispositivo_id},
        {"$set": datos},
        upsert=True
    )
    return {"status": "configuracion_actualizada", "config": datos}