from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import FastAPI, HTTPException, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pymongo import DESCENDING

from database import col_lecturas, col_config, col_usuarios
from auth import (
    hashear_password,
    verificar_password,
    crear_token,
    api_key_valida,
    verificar_usuario,
    verificar_api_key,
)

app = FastAPI(
    title="Api Invernadero IoT - Cultivo de Rosas",
    description="Backend para telemetría de sensores y control de riego automatizado",
    version="3.0.0",
)

# allow_credentials=False: el token va en el header Authorization, no en cookies.
# Con "*" y credenciales el navegador bloquea la petición.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # En producción, restringir a la URL de Vercel
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

PROYECCION_SEGURA = {"api_key_hash": 0}  # Nunca exponer el hash al cliente

# Valores que se usan cuando el documento de configuración aún no los tiene.
# Zona A = Freedom (2 plantas, bomba A, sensor A). Zona B = Mondial (2 plantas, bomba B, sensor B).
CONFIG_DEFECTO = {
    "modo_operacion": "AUTO",
    "humedad_min_a": 40.0,
    "humedad_max_a": 60.0,
    "humedad_min_b": 45.0,
    "humedad_max_b": 65.0,
    "temp_ventilador": 25.0,   # El ventilador se enciende sobre este valor
    "bomba_a_manual": False,   # Solo se respetan en modo MANUAL
    "bomba_b_manual": False,
    "ventilador_manual": None,  # None = automático; True/False = forzado
}


# ---------- Modelos ----------

class LecturaIn(BaseModel):
    dispositivo_id: str = "modulo_piloto_01"
    humedad_suelo_a: float = Field(..., ge=0, le=100)   # Sensor capacitivo, zona A
    humedad_suelo_b: float = Field(..., ge=0, le=100)   # Sensor capacitivo, zona B
    temperatura: float = Field(..., ge=-10, le=60)      # DHT22
    humedad_aire: float = Field(..., ge=0, le=100)      # DHT22
    luz: Optional[float] = Field(None, ge=0, le=100)           # Fotocelda, en %
    nivel_tanque: Optional[float] = Field(None, ge=0, le=100)  # HC-SR04 convertido a %
    bomba_a: bool = False
    bomba_b: bool = False
    ventilador: bool = False
    modo: str = "AUTO"  # "AUTO" o "MANUAL"


class ConfiguracionIn(BaseModel):
    modo_operacion: Literal["AUTO", "MANUAL"] = "AUTO"
    humedad_min_a: float = Field(40.0, ge=0, le=100)
    humedad_max_a: float = Field(60.0, ge=0, le=100)
    humedad_min_b: float = Field(45.0, ge=0, le=100)
    humedad_max_b: float = Field(65.0, ge=0, le=100)
    temp_ventilador: float = Field(25.0, ge=15, le=40)
    bomba_a_manual: bool = False
    bomba_b_manual: bool = False
    ventilador_manual: Optional[bool] = None


class RegistroIn(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=60)
    email: str = Field(..., min_length=5, max_length=120)
    password: str = Field(..., min_length=8, max_length=72)  # bcrypt admite máx. 72 bytes
    dispositivo_id: str = "modulo_piloto_01"
    api_key: str  # Clave de la placa: sirve como código de vinculación


class LoginIn(BaseModel):
    email: str
    password: str


# ---------- Utilidades ----------

def _dispositivo_de_la_peticion(usuario: dict) -> str:
    """
    Por ahora cada usuario tiene un único dispositivo. Se toma el primero de su lista.
    Cuando haya varios dispositivos, este helper debe recibir el ID de la petición.
    """
    return usuario["dispositivos"][0]


def _config_publica(dispositivo_id: str) -> dict:
    """Configuración sin el hash de la API Key y con los valores por defecto que falten."""
    config = col_config.find_one({"dispositivo_id": dispositivo_id}, PROYECCION_SEGURA)
    if not config:
        col_config.insert_one({
            "dispositivo_id": dispositivo_id,
            **CONFIG_DEFECTO,
            "actualizado_en": datetime.now(timezone.utc),
        })
        config = col_config.find_one({"dispositivo_id": dispositivo_id}, PROYECCION_SEGURA)
    config["_id"] = str(config["_id"])
    return {**CONFIG_DEFECTO, **config}


# ---------- Endpoints ----------

@app.get("/")
def verificar_estado():
    return {"mensaje": "API Invernadero IoT operativa y conectada a MongoDB Atlas"}


# --- Autenticación de usuarios ---

@app.post("/api/auth/registro", status_code=201)
def registrar_usuario(datos: RegistroIn):
    # El código de la placa demuestra que el usuario tiene acceso físico al dispositivo
    if not api_key_valida(datos.dispositivo_id, datos.api_key):
        raise HTTPException(status_code=403, detail="API Key del dispositivo inválida")

    email = datos.email.strip().lower()
    if col_usuarios.find_one({"email": email}):
        raise HTTPException(status_code=409, detail="Ya existe una cuenta con ese email")

    usuario = {
        "nombre": datos.nombre.strip(),
        "email": email,
        "password_hash": hashear_password(datos.password),
        "dispositivos": [datos.dispositivo_id],
        "creado_en": datetime.now(timezone.utc),
    }
    col_usuarios.insert_one(usuario)

    return {
        "status": "usuario_creado",
        "token": crear_token(str(usuario["_id"]), email),
        "nombre": usuario["nombre"],
        "dispositivos": usuario["dispositivos"],
    }


@app.post("/api/auth/login")
def iniciar_sesion(datos: LoginIn):
    email = datos.email.strip().lower()
    usuario = col_usuarios.find_one({"email": email})

    # Mismo mensaje para email inexistente y contraseña incorrecta (evita enumeración de usuarios)
    if not usuario or not verificar_password(datos.password, usuario["password_hash"]):
        raise HTTPException(status_code=401, detail="Credenciales incorrectas")

    return {
        "token": crear_token(str(usuario["_id"]), email),
        "nombre": usuario["nombre"],
        "dispositivos": usuario["dispositivos"],
    }


# --- Telemetría (hardware) ---

@app.post("/api/lecturas", status_code=201)
def guardar_lectura(
    lectura: LecturaIn,
    x_api_key: str = Header(default=""),
):
    # Se valida contra el dispositivo indicado en el JSON, no contra la URL
    if not api_key_valida(lectura.dispositivo_id, x_api_key):
        raise HTTPException(status_code=401, detail="API Key inválida")

    documento = lectura.model_dump()
    documento["timestamp"] = datetime.now(timezone.utc)  # Time-Series exige datetime real

    resultado = col_lecturas.insert_one(documento)
    return {
        "status": "ok",
        "id": str(resultado.inserted_id),
        "timestamp": documento["timestamp"],
    }


# --- Telemetría (usuario, protegida) ---

@app.get("/api/lecturas/ultima")
def obtener_ultima_lectura(usuario: dict = Depends(verificar_usuario)):
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    dato = col_lecturas.find_one(
        {"dispositivo_id": dispositivo_id},
        sort=[("timestamp", DESCENDING)],
    )
    if not dato:
        raise HTTPException(status_code=404, detail="Aún no existen lecturas registradas")

    dato["_id"] = str(dato["_id"])
    return dato


@app.get("/api/lecturas/historial")
def obtener_historial(
    limite: int = 50,
    usuario: dict = Depends(verificar_usuario),
):
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    cursor = (
        col_lecturas.find({"dispositivo_id": dispositivo_id})
        .sort("timestamp", DESCENDING)
        .limit(limite)
    )

    historial = []
    for doc in cursor:
        doc["_id"] = str(doc["_id"])
        historial.append(doc)

    historial.reverse()  # De más antiguo a más reciente, para Recharts
    return historial


# --- Configuración ---

@app.get("/api/configuracion")
def obtener_configuracion(usuario: dict = Depends(verificar_usuario)):
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    return _config_publica(dispositivo_id)


@app.put("/api/configuracion")
def actualizar_configuracion(
    nueva_config: ConfiguracionIn,
    usuario: dict = Depends(verificar_usuario),
):
    if nueva_config.humedad_min_a >= nueva_config.humedad_max_a:
        raise HTTPException(status_code=422, detail="Zona A: humedad_min debe ser menor que humedad_max")
    if nueva_config.humedad_min_b >= nueva_config.humedad_max_b:
        raise HTTPException(status_code=422, detail="Zona B: humedad_min debe ser menor que humedad_max")

    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    datos = nueva_config.model_dump()

    # En modo automático las órdenes manuales de las bombas no tienen sentido: se limpian
    if datos["modo_operacion"] == "AUTO":
        datos["bomba_a_manual"] = False
        datos["bomba_b_manual"] = False

    datos["dispositivo_id"] = dispositivo_id
    datos["actualizado_en"] = datetime.now(timezone.utc)

    col_config.update_one(
        {"dispositivo_id": dispositivo_id},
        {"$set": datos},
        upsert=True,
    )
    return {"status": "configuracion_actualizada", "config": datos}


# --- Configuración para el hardware ---

@app.get("/api/dispositivo/configuracion")
def configuracion_para_dispositivo(
    dispositivo_id: str = "modulo_piloto_01",
    _: str = Depends(verificar_api_key),
):
    return _config_publica(dispositivo_id)