import calendar
import csv
import io
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import BackgroundTasks, FastAPI, HTTPException, Depends, Header, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pymongo import DESCENDING

from database import col_lecturas, col_config, col_usuarios
import codigos
import correo
import noticias
from limitador import exigir_margen, ip_cliente, limitador, registrar_fallo
from auth import (
    hashear_password,
    verificar_password,
    crear_token,
    api_key_valida,
    verificar_usuario,
    verificar_api_key,
)

# ENTORNO=produccion oculta la documentación interactiva (/docs) y exige que los orígenes se declaren
PRODUCCION = os.getenv("ENTORNO", "desarrollo").strip().lower() == "produccion"

app = FastAPI(
    title="Api Invernadero IoT - Cultivo de Rosas",
    description="Backend para telemetría de sensores y control de riego automatizado",
    version="3.13.0",
    docs_url=None if PRODUCCION else "/docs",
    redoc_url=None if PRODUCCION else "/redoc",
    openapi_url=None if PRODUCCION else "/openapi.json",
)

# CORS: solo las páginas de estas direcciones pueden llamar al API desde un navegador.
# El ESP32 no es un navegador, así que no depende de esto.
#   ORIGENES_PERMITIDOS=https://mi-app.vercel.app,http://192.168.1.50:5173   (separados por comas)
# Sin la variable: en desarrollo se aceptan localhost y las redes privadas (192.168.x.x, 10.x.x.x, 172.16-31.x.x);
# en producción no se acepta ninguno hasta declararlos. Un "*" explícito reabre todo (no recomendado).
_ORIGENES = [o.strip() for o in os.getenv("ORIGENES_PERMITIDOS", "").split(",") if o.strip()]
_REGEX_RED_LOCAL = (
    r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}"
    r"|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d{1,5})?$"
)

# allow_credentials=False: el token va en el header Authorization, no en cookies.
app.add_middleware(
    CORSMiddleware,
    allow_origins=_ORIGENES,
    allow_origin_regex=None if (PRODUCCION or _ORIGENES) else _REGEX_RED_LOCAL,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-API-Key"],
)


@app.middleware("http")
async def cabeceras_de_seguridad(peticion: Request, siguiente):
    respuesta = await siguiente(peticion)
    respuesta.headers["X-Content-Type-Options"] = "nosniff"
    respuesta.headers["X-Frame-Options"] = "DENY"
    respuesta.headers["Referrer-Policy"] = "no-referrer"
    if peticion.url.path.startswith("/api/auth") or peticion.url.path == "/api/perfil":
        respuesta.headers["Cache-Control"] = "no-store"  # sesiones y datos personales: que nada quede en cachés
    if PRODUCCION:
        respuesta.headers["Strict-Transport-Security"] = "max-age=31536000"
    return respuesta

PROYECCION_SEGURA = {"api_key_hash": 0}  # Nunca exponer el hash al cliente

# Valores que se usan cuando el documento de configuración aún no los tiene.
# Zona A = Freedom (2 plantas, bomba A, sensor A). Zona B = Mondial (2 plantas, bomba B, sensor B).
CONFIG_DEFECTO = {
    "modo_operacion": "AUTO",
    "humedad_min_a": 40.0,
    "humedad_max_a": 75.0,
    "humedad_min_b": 65.0,
    "humedad_max_b": 80.0,
    "temp_ventilador": 26.0,   # El ventilador se enciende sobre este valor
    "bomba_a_manual": False,   # Solo se respetan en modo MANUAL
    "bomba_b_manual": False,
    "ventilador_manual": None,  # None = automático; True/False = forzado
    # Medición TDS bajo demanda: la página sube el contador y la placa mide cuando lo ve cambiar
    "tds_solicitud_id": 0,
    "tds_atendida_id": 0,
    "tds_tipo": "agua",        # "agua" o "fertilizante" (etiqueta de la última solicitud)
    "tanque_fertilizante": False,  # La placa lo lee para clasificar el TDS; sigue la última elección de "Medir ahora"
    # Calibración de los sensores capacitivos de suelo: lectura cruda del ADC (0-4095) en aire seco y en
    # suelo saturado. La placa convierte cada lectura a % con estos dos puntos. Valores de fábrica = los del .ino
    # (firmware v3.14: alineados contra el sensor industrial RS485, ~16.5 % con crudo A=1605 y B=1342).
    "suelo_seco_a": 1752,
    "suelo_humedo_a": 860,
    "suelo_seco_b": 1490,
    "suelo_humedo_b": 595,
    # Fertilizante (v3.11.0). El agricultor elige el tipo de producto y copia la dosis de la etiqueta.
    "tds_factor": 1.0,            # ajuste de la sonda TDS (la placa lo aplica; sin pantalla de calibración por ahora, 1.0 = sin ajuste)
    "tanque_litros": 10.0,        # volumen de la solución del tanque (el prototipo usa ~10 L)
    "fert_tipo": "balanceado",    # ver PRODUCTOS_FERTILIZANTE
    "fert_dosis": 1.0,            # dosis de la etiqueta: gramos (o mL) de producto por litro de agua
    "fert_unidad": "g",           # "g" o "ml"
    "fert_us_por_g_l": 860,       # cuántos uS/cm sube la EC por cada g/L (o mL/L); se afina con "Aprender del producto"
}

# Tipos de fertilizante que ofrece la página. `us_por_dosis` es una referencia para comprobar la mezcla con la sonda:
# 20-20-20 = 0.43 mmhos/cm por cada 100 ppm N (hoja técnica de Peters Professional) y 1 g/L aporta 200 ppm N -> ~860 uS/cm.
# Los demás valores son APROXIMADOS: afinarlos con "Aprender del producto". Los orgánicos no se verifican con la sonda.
PRODUCTOS_FERTILIZANTE = {
    "balanceado": {
        "nombre": "Soluble balanceado",
        "ejemplo": "NPK 20-20-20 o similar, en polvo",
        "dosis": 1.0, "unidad": "g", "us_por_dosis": 860, "verificable": True,
    },
    "floracion": {
        "nombre": "Soluble para floración",
        "ejemplo": "alto en fósforo y potasio (por ejemplo 10-30-20), en polvo",
        "dosis": 1.0, "unidad": "g", "us_por_dosis": 800, "verificable": True,
    },
    "organico": {
        "nombre": "Orgánico líquido",
        "ejemplo": "humus líquido, biol, té de compost",
        "dosis": 5.0, "unidad": "ml", "us_por_dosis": 0, "verificable": False,
    },
    "otro": {
        "nombre": "Otro producto",
        "ejemplo": "uso la dosis que dice su etiqueta",
        "dosis": 1.0, "unidad": "g", "us_por_dosis": 860, "verificable": True,
    },
}
EC_MAX_ROSAS_US = 2000   # 2.0 dS/m: límite superior citado para la solución nutritiva de rosas (Farnham et al., 1985)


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
    # Sensores añadidos en v3.6.0. Todos son opcionales: si un sensor falla la placa omite el campo.
    co2_ppm: Optional[float] = Field(None, ge=300, le=10000)        # MQ-135 (CO2 equivalente, aproximado)
    temp_suelo_a: Optional[float] = Field(None, ge=-10, le=60)      # DS18B20 zona A
    temp_suelo_b: Optional[float] = Field(None, ge=-10, le=60)      # DS18B20 zona B
    tds_ppm: Optional[float] = Field(None, ge=0, le=5000)           # Solo cuando hubo una medición nueva
    ec_us_cm: Optional[float] = Field(None, ge=0, le=10000)
    tds_solicitud_id: Optional[int] = Field(None, ge=0)             # Solo si la medición fue pedida desde la página
    drenaje_a: Optional[float] = Field(None, ge=-20, le=100)        # %/min medido tras el riego (zona A)
    drenaje_b: Optional[float] = Field(None, ge=-20, le=100)
    # Tipo de suelo que calcula la placa por zona (ARIDO, ARENOSO, FRANCO-ARENOSO, FRANCO-ORGANICO, ARCILLOSO).
    # Se guarda como texto libre: si la placa agrega un tipo nuevo, la lectura no se rechaza.
    # Lectura cruda (ADC 0-4095, promedio de 8 muestras) de cada sensor de suelo: sirve para calibrar desde la página
    crudo_a: Optional[int] = Field(None, ge=0, le=4095)
    crudo_b: Optional[int] = Field(None, ge=0, le=4095)
    tipo_suelo_a: Optional[str] = Field(None, max_length=30)
    tipo_suelo_b: Optional[str] = Field(None, max_length=30)
    apto_suelo_a: Optional[bool] = None
    apto_suelo_b: Optional[bool] = None
    # Riego por balance hídrico (firmware v3.11). Todos opcionales: una placa antigua simplemente no los envía.
    vpd_kpa: Optional[float] = Field(None, ge=0, le=10)             # déficit de presión de vapor (kPa)
    etc_a: Optional[float] = Field(None, ge=0, le=20)               # ETc de la zona (mm/día, FAO-56)
    etc_b: Optional[float] = Field(None, ge=0, le=20)
    necesidad_a: Optional[float] = Field(None, ge=0, le=20)         # agua que pide la zona (L/día)
    necesidad_b: Optional[float] = Field(None, ge=0, le=20)
    deficit_a: Optional[float] = Field(None, ge=-5, le=5)           # agua pendiente de reponer (L); negativo = crédito
    deficit_b: Optional[float] = Field(None, ge=-5, le=5)
    litros_a: Optional[float] = Field(None, ge=0, le=5)             # litros regados desde el último envío confirmado
    litros_b: Optional[float] = Field(None, ge=0, le=5)
    ec_crudo_us_cm: Optional[float] = Field(None, ge=0, le=10000)   # EC de la sonda TDS sin el factor de calibración
    # Sensor de suelo industrial RS485 / Modbus (firmware v3.14). Opcionales: la placa los omite si el sensor no responde.
    humedad_rs485: Optional[float] = Field(None, ge=0, le=100)      # humedad volumétrica del suelo (%)
    temp_rs485: Optional[float] = Field(None, ge=-20, le=70)        # temperatura del suelo (°C)
    ph_suelo: Optional[float] = Field(None, ge=0, le=14)            # pH del suelo


class ConfiguracionIn(BaseModel):
    modo_operacion: Literal["AUTO", "MANUAL"] = "AUTO"
    humedad_min_a: float = Field(40.0, ge=0, le=100)
    humedad_max_a: float = Field(75.0, ge=0, le=100)
    humedad_min_b: float = Field(65.0, ge=0, le=100)
    humedad_max_b: float = Field(80.0, ge=0, le=100)
    temp_ventilador: float = Field(26.0, ge=15, le=40)
    bomba_a_manual: bool = False
    bomba_b_manual: bool = False
    ventilador_manual: Optional[bool] = None


class CalibracionIn(BaseModel):
    zona: Literal["a", "b"]
    punto: Literal["seco", "humedo"]


class RestablecerCalibracionIn(BaseModel):
    zona: Literal["a", "b", "todas"] = "todas"


class TdsSolicitudIn(BaseModel):
    tipo: Literal["agua", "fertilizante", "patron"] = "agua"   # "patron": sonda en una solución de referencia (para calibrar)


class FertilizanteIn(BaseModel):
    tanque_litros: float = Field(..., ge=1, le=1000)
    fert_tipo: Literal["balanceado", "floracion", "organico", "otro"]
    fert_dosis: float = Field(..., gt=0, le=50)          # gramos o mL por litro, como dice la etiqueta
    fert_unidad: Literal["g", "ml"] = "g"


class TdsCalibrarIn(BaseModel):
    referencia_us: float = Field(..., ge=100, le=20000)   # valor real de la solución patrón o del medidor de referencia
    origen: Literal["patron", "medidor"] = "patron"


class AprenderProductoIn(BaseModel):
    gramos: float = Field(..., gt=0, le=1000)             # gramos de producto que se disolvieron en el tanque


class RegistroIn(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=60)
    email: str = Field(..., min_length=5, max_length=120)
    password: str = Field(..., min_length=8, max_length=72)  # bcrypt admite máx. 72 bytes
    dispositivo_id: str = "modulo_piloto_01"
    api_key: str  # Clave de la placa: sirve como código de vinculación


class LoginIn(BaseModel):
    email: str
    password: str


class EmailIn(BaseModel):
    email: str = Field(..., min_length=5, max_length=120)


class CodigoIn(BaseModel):
    email: str = Field(..., min_length=5, max_length=120)
    codigo: str = Field(..., pattern=r"^\d{6}$")


class RestablecerIn(CodigoIn):
    nueva: str = Field(..., min_length=8, max_length=72)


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

col_codigos = col_config.database["codigos_correo"]
codigos.preparar(col_codigos)

MENSAJE_GENERICO = "Si la cuenta existe, te enviamos un código al correo."

# Intentos fallidos permitidos en 15 min (ver limitador.py)
VENTANA_S = 15 * 60
LIMITE_LOGIN_CUENTA = 5     # por IP y cuenta
LIMITE_LOGIN_IP = 30        # por IP, entre todas las cuentas
LIMITE_REGISTRO = 10
LIMITE_CODIGOS_IP = 20


def _reglas_login(peticion: Request, email: str):
    ip = ip_cliente(peticion)
    return (f"login:{ip}:{email}", LIMITE_LOGIN_CUENTA, VENTANA_S), (f"login-ip:{ip}", LIMITE_LOGIN_IP, VENTANA_S)


def _clave_codigos() -> str:
    return os.environ["JWT_SECRET_KEY"]  # la misma clave secreta que firma los tokens


def _enviar_codigo(tareas: BackgroundTasks, email: str, finalidad: str) -> None:
    """Genera el código y programa el envío en segundo plano. Si hay límite de envíos, no hace nada."""
    try:
        codigo = codigos.generar(col_codigos, _clave_codigos(), email, finalidad)
    except codigos.LimiteDeEnvios:
        return
    tareas.add_task(correo.enviar_codigo, email, codigo, finalidad, codigos.VIGENCIA_MIN)


def _sesion(usuario: dict) -> dict:
    return {
        "token": crear_token(str(usuario["_id"]), usuario["email"]),
        "nombre": usuario["nombre"],
        "dispositivos": usuario["dispositivos"],
    }


@app.post("/api/auth/registro", status_code=201)
def registrar_usuario(datos: RegistroIn, tareas: BackgroundTasks, peticion: Request):
    # El código de la placa demuestra que el usuario tiene acceso físico al dispositivo.
    # Se limitan los fallos por IP para que no se pueda adivinar esa clave probando sin parar.
    regla = (f"registro:{ip_cliente(peticion)}", LIMITE_REGISTRO, VENTANA_S)
    exigir_margen(regla)
    if not api_key_valida(datos.dispositivo_id, datos.api_key):
        registrar_fallo(regla)
        raise HTTPException(status_code=403, detail="API Key del dispositivo inválida")

    email = datos.email.strip().lower()
    if col_usuarios.find_one({"email": email}):
        raise HTTPException(status_code=409, detail="Ya existe una cuenta con ese email")

    col_usuarios.insert_one({
        "nombre": datos.nombre.strip(),
        "email": email,
        "password_hash": hashear_password(datos.password),
        "dispositivos": [datos.dispositivo_id],
        "correo_verificado": False,  # las cuentas anteriores a esta función no tienen el campo y se tratan como verificadas
        "creado_en": datetime.now(timezone.utc),
    })
    _enviar_codigo(tareas, email, "verificar_correo")

    # Ya no se entrega el token: primero hay que verificar el correo
    return {"status": "verificacion_pendiente", "email": email}


@app.post("/api/auth/login")
def iniciar_sesion(datos: LoginIn, peticion: Request):
    email = datos.email.strip().lower()
    reglas = _reglas_login(peticion, email)
    exigir_margen(*reglas)
    usuario = col_usuarios.find_one({"email": email})

    # Mismo mensaje para email inexistente y contraseña incorrecta (evita enumeración de usuarios)
    if not usuario or not verificar_password(datos.password, usuario["password_hash"]):
        registrar_fallo(*reglas)
        raise HTTPException(status_code=401, detail="Credenciales incorrectas")
    limitador.olvidar(reglas[0][0])

    # 403 y no 401: un 401 haría que la página cierre la sesión como si el token hubiera vencido
    if not usuario.get("correo_verificado", True):
        raise HTTPException(status_code=403, detail="correo_no_verificado")

    return _sesion(usuario)


@app.post("/api/auth/verificar-correo")
def verificar_correo(datos: CodigoIn, peticion: Request):
    email = datos.email.strip().lower()
    regla = (f"codigo-ip:{ip_cliente(peticion)}", LIMITE_CODIGOS_IP, VENTANA_S)
    exigir_margen(regla)
    usuario = col_usuarios.find_one({"email": email})
    if not usuario or not codigos.comprobar(col_codigos, _clave_codigos(), email, "verificar_correo", datos.codigo):
        registrar_fallo(regla)
        raise HTTPException(status_code=400, detail="Código incorrecto o vencido")

    col_usuarios.update_one({"_id": usuario["_id"]}, {"$set": {"correo_verificado": True}})
    return _sesion(usuario)


@app.post("/api/auth/reenviar-codigo")
def reenviar_codigo(datos: EmailIn, tareas: BackgroundTasks):
    email = datos.email.strip().lower()
    usuario = col_usuarios.find_one({"email": email})
    if usuario and not usuario.get("correo_verificado", True):
        _enviar_codigo(tareas, email, "verificar_correo")
    return {"mensaje": MENSAJE_GENERICO}  # igual exista o no la cuenta


@app.post("/api/auth/olvide-password")
def olvide_password(datos: EmailIn, tareas: BackgroundTasks):
    email = datos.email.strip().lower()
    if col_usuarios.find_one({"email": email}):
        _enviar_codigo(tareas, email, "recuperar_password")
    return {"mensaje": MENSAJE_GENERICO}  # igual exista o no la cuenta


@app.post("/api/auth/restablecer-password")
def restablecer_password(datos: RestablecerIn, peticion: Request):
    email = datos.email.strip().lower()
    regla = (f"codigo-ip:{ip_cliente(peticion)}", LIMITE_CODIGOS_IP, VENTANA_S)
    exigir_margen(regla)
    usuario = col_usuarios.find_one({"email": email})
    if not usuario or not codigos.comprobar(col_codigos, _clave_codigos(), email, "recuperar_password", datos.codigo):
        registrar_fallo(regla)
        raise HTTPException(status_code=400, detail="Código incorrecto o vencido")

    # Recibir el código en el correo también demuestra que la persona es dueña de la dirección.
    # Además se cierran todas las sesiones abiertas: si alguien tenía acceso, deja de tenerlo.
    col_usuarios.update_one(
        {"_id": usuario["_id"]},
        {"$set": {
            "password_hash": hashear_password(datos.nueva),
            "correo_verificado": True,
            "token_valido_desde": datetime.now(timezone.utc),
        }},
    )
    return {"status": "password_actualizada"}


# --- Telemetría (hardware) ---

@app.post("/api/lecturas", status_code=201)
def guardar_lectura(
    lectura: LecturaIn,
    x_api_key: str = Header(default=""),
):
    # Se valida contra el dispositivo indicado en el JSON, no contra la URL
    if not api_key_valida(lectura.dispositivo_id, x_api_key):
        raise HTTPException(status_code=401, detail="API Key inválida")

    documento = lectura.model_dump(exclude_none=True)
    documento["timestamp"] = datetime.now(timezone.utc)  # Time-Series exige datetime real

    # Una medición de TDS pedida desde la página queda etiquetada ("agua" o "fertilizante");
    # las que la placa hace sola cada hora son "automatica".
    if lectura.tds_ppm is not None:
        config = _config_publica(lectura.dispositivo_id)
        # Las automáticas siguen lo último que se eligió en "Medir ahora": si el tanque tiene fertilizante se rotulan así
        documento["tds_tipo"] = "fertilizante" if config["tanque_fertilizante"] else "automatica"
        if lectura.tds_solicitud_id:
            if config["tds_atendida_id"] < lectura.tds_solicitud_id <= config["tds_solicitud_id"]:
                documento["tds_tipo"] = config["tds_tipo"]
                col_config.update_one(
                    {"dispositivo_id": lectura.dispositivo_id},
                    {"$set": {"tds_atendida_id": lectura.tds_solicitud_id}},
                )

    resultado = col_lecturas.insert_one(documento)
    return {
        "status": "ok",
        "id": str(resultado.inserted_id),
        "timestamp": documento["timestamp"],
    }


# --- Telemetría (usuario, protegida) ---

@app.get("/api/riego/resumen")
def resumen_riego(
    offset_min: int = Query(0, ge=-840, le=840),
    usuario: dict = Depends(verificar_usuario),
):
    """
    Balance hídrico por zona: lo que pide la fórmula (FAO-56), lo que ya se regó hoy y ayer (día local)
    y el déficit pendiente. Con una placa sin firmware v3.11 devuelve `disponible: false`.
    """
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    hoy_local = (datetime.now(timezone.utc) + timedelta(minutes=offset_min)).date()
    hoy_ini, hoy_fin = _rango_utc(hoy_local.isoformat(), 1, offset_min)
    ayer_ini = hoy_ini - timedelta(days=1)

    litros = {"hoy": {"a": 0.0, "b": 0.0}, "ayer": {"a": 0.0, "b": 0.0}}
    cursor = col_lecturas.find(
        {
            "dispositivo_id": dispositivo_id,
            "timestamp": {"$gte": ayer_ini, "$lt": hoy_fin},
            "$or": [{"litros_a": {"$gt": 0}}, {"litros_b": {"$gt": 0}}],
        },
        {"_id": 0, "timestamp": 1, "litros_a": 1, "litros_b": 1},
    )
    for d in cursor:
        dia = "hoy" if d["timestamp"] >= hoy_ini else "ayer"
        litros[dia]["a"] += d.get("litros_a") or 0
        litros[dia]["b"] += d.get("litros_b") or 0

    ultima = col_lecturas.find_one(
        {"dispositivo_id": dispositivo_id, "necesidad_a": {"$exists": True}},
        sort=[("timestamp", DESCENDING)],
    )
    if not ultima:
        return {"disponible": False, "fecha": hoy_local.isoformat()}

    def zona(z: str) -> dict:
        return {
            "necesidad_l_dia": ultima.get(f"necesidad_{z}"),
            "etc_mm_dia": ultima.get(f"etc_{z}"),
            "deficit_l": ultima.get(f"deficit_{z}"),
            "litros_hoy": round(litros["hoy"][z], 4),
            "litros_ayer": round(litros["ayer"][z], 4),
        }

    return {
        "disponible": True,
        "fecha": hoy_local.isoformat(),
        "actualizado": ultima["timestamp"].replace(tzinfo=timezone.utc),
        "vpd_kpa": ultima.get("vpd_kpa"),
        "zona_a": zona("a"),
        "zona_b": zona("b"),
    }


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
    desde: Optional[datetime] = None,
    usuario: dict = Depends(verificar_usuario),
):
    """Últimas lecturas, de la más antigua a la más reciente. Con `desde` solo las posteriores a esa fecha
    (la página lo usa para pedir únicamente lo nuevo y gastar menos datos)."""
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    filtro = {"dispositivo_id": dispositivo_id}
    if desde is not None:
        filtro["timestamp"] = {"$gt": _a_utc(desde)}
    cursor = (
        col_lecturas.find(filtro)
        .sort("timestamp", DESCENDING)
        .limit(limite)
    )

    historial = []
    for doc in cursor:
        doc["_id"] = str(doc["_id"])
        historial.append(doc)

    historial.reverse()  # De más antiguo a más reciente, para Recharts
    return historial


# --- Calidad del agua, CO2 y sustrato (sensores de v3.6.0) ---

# Cortes PROVISIONALES de la tasa de drenaje (%/min de humedad perdida en los 15 min posteriores al riego).
# No vienen de una norma: hay que contrastarlos con ensayos del propio sustrato antes de citarlos en la tesis.
DRENAJE_RAPIDO = 0.75
DRENAJE_LENTO = 0.12
HUMEDAD_SECA_POST_RIEGO = 35.0  # si tras regar queda por debajo, el sustrato retiene poco

TDS_PENDIENTE_MAX_S = 150  # la placa consulta cada 30 s, mide y envía al terminar; evita que se repita el botón mientras la placa todavía está midiendo


def clasificar_sustrato(tasa: float, humedad: Optional[float]) -> str:
    """'rapido' (drena de más), 'equilibrado' o 'lento' (retiene de más). Solo mide drenaje, no textura."""
    if tasa > DRENAJE_RAPIDO or (humedad is not None and humedad < HUMEDAD_SECA_POST_RIEGO):
        return "rapido"
    if tasa < DRENAJE_LENTO:
        return "lento"
    return "equilibrado"


def _ultima_con(dispositivo_id: str, campo: str) -> Optional[dict]:
    return col_lecturas.find_one(
        {"dispositivo_id": dispositivo_id, campo: {"$ne": None}},
        sort=[("timestamp", DESCENDING)],
    )


def _ultima_tds(dispositivo_id: str, solo_patron: bool = False, tipo: Optional[str] = None) -> Optional[dict]:
    """Última medición de TDS. Por defecto ignora las hechas en solución patrón (no son del tanque)."""
    filtro: dict = {"dispositivo_id": dispositivo_id, "tds_ppm": {"$ne": None}}
    if solo_patron:
        filtro["tds_tipo"] = "patron"
    elif tipo:
        filtro["tds_tipo"] = tipo
    else:
        filtro["tds_tipo"] = {"$ne": "patron"}
    return col_lecturas.find_one(filtro, sort=[("timestamp", DESCENDING)])


# Rango de pH que el proyecto adopta para el sustrato de rosas (el mismo del firmware). Es una referencia del
# proyecto: debe contrastarse con la bibliografía del cultivo y con el sustrato real antes de citarlo.
PH_ROSAS_MIN, PH_ROSAS_MAX = 6.0, 6.5
RS485_VIGENTE_S = 300   # una lectura RS485 más vieja que esto se avisa como desactualizada


def clasificar_ph(ph: float) -> str:
    if ph < PH_ROSAS_MIN:
        return "acido"
    if ph > PH_ROSAS_MAX:
        return "alcalino"
    return "optimo"


@app.get("/api/calidad")
def obtener_calidad(usuario: dict = Depends(verificar_usuario)):
    """Últimos valores de las magnitudes que la placa envía solo de vez en cuando (TDS y drenaje)."""
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    config = _config_publica(dispositivo_id)

    tds = None
    doc = _ultima_tds(dispositivo_id)
    if doc:
        tds = {
            "ppm": doc["tds_ppm"],
            "ec_us_cm": doc.get("ec_us_cm"),
            "ec_crudo_us_cm": doc.get("ec_crudo_us_cm"),
            "tipo": doc.get("tds_tipo", "automatica"),
            "timestamp": doc["timestamp"],
        }
    patron = _ultima_tds(dispositivo_id, solo_patron=True)

    sustrato = {}
    for zona in ("a", "b"):
        doc = _ultima_con(dispositivo_id, f"drenaje_{zona}")
        if doc:
            tasa = doc[f"drenaje_{zona}"]
            humedad = doc.get(f"humedad_suelo_{zona}")
            sustrato[zona] = {
                "tasa": tasa,
                "humedad": humedad,
                "clase": clasificar_sustrato(tasa, humedad),
                "timestamp": doc["timestamp"],
            }
        else:
            sustrato[zona] = None

    # Sensor industrial RS485: última lectura con pH, comparada con los capacitivos y las DS18B20 del mismo envío
    suelo_rs485 = None
    doc = _ultima_con(dispositivo_id, "ph_suelo")
    if doc:
        ahora = datetime.now(timezone.utc)
        edad = max(0.0, (ahora - _a_utc(doc["timestamp"])).total_seconds())
        desde = ahora - timedelta(hours=24)
        phs = [
            d["ph_suelo"]
            for d in col_lecturas.find(
                {"dispositivo_id": dispositivo_id, "ph_suelo": {"$ne": None}, "timestamp": {"$gte": desde}},
                {"ph_suelo": 1, "_id": 0},
            )
        ]

        def _dif(a, b):
            return round(a - b, 1) if a is not None and b is not None else None

        hum, tmp = doc.get("humedad_rs485"), doc.get("temp_rs485")
        suelo_rs485 = {
            "ph": doc["ph_suelo"],
            "humedad": hum,
            "temperatura": tmp,
            "estado_ph": clasificar_ph(doc["ph_suelo"]),
            "ph_rango": [PH_ROSAS_MIN, PH_ROSAS_MAX],
            "timestamp": doc["timestamp"],
            "edad_s": round(edad),
            "desactualizada": edad > RS485_VIGENTE_S,
            "ph_24h": {
                "min": round(min(phs), 1), "max": round(max(phs), 1), "prom": round(sum(phs) / len(phs), 2), "n": len(phs),
            } if phs else None,
            # diferencia de cada sensor propio frente al industrial (positivo = el nuestro marca más)
            "comparacion": {
                "humedad_a": _dif(doc.get("humedad_suelo_a"), hum),
                "humedad_b": _dif(doc.get("humedad_suelo_b"), hum),
                "temp_a": _dif(doc.get("temp_suelo_a"), tmp),
                "temp_b": _dif(doc.get("temp_suelo_b"), tmp),
            },
        }

    solicitud = int(config["tds_solicitud_id"])
    atendida = int(config["tds_atendida_id"])
    return {
        "suelo_rs485": suelo_rs485,
        "tds": tds,
        "tds_patron": (
            {"ec_crudo_us_cm": patron.get("ec_crudo_us_cm"), "ec_us_cm": patron.get("ec_us_cm"), "timestamp": patron["timestamp"]}
            if patron else None
        ),
        "tds_factor": float(config["tds_factor"]),
        "tds_solicitud": {
            "id": solicitud,
            "atendida_id": atendida,
            "pendiente": solicitud > atendida,
            "tipo": config["tds_tipo"],
            "solicitada_en": config.get("tds_solicitada_en"),
        },
        "sustrato": sustrato,
    }


@app.post("/api/tds/solicitar")
def solicitar_medicion_tds(datos: TdsSolicitudIn, usuario: dict = Depends(verificar_usuario)):
    """'Medir ahora': sube un contador que la placa ve en su siguiente consulta de configuración."""
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    config = _config_publica(dispositivo_id)

    if config["tds_solicitud_id"] > config["tds_atendida_id"]:
        pedida = config.get("tds_solicitada_en")
        if pedida is not None:
            pedida = pedida.replace(tzinfo=timezone.utc) if pedida.tzinfo is None else pedida
            if (datetime.now(timezone.utc) - pedida).total_seconds() < TDS_PENDIENTE_MAX_S:
                raise HTTPException(status_code=409, detail="Ya hay una medición en curso")

    ahora = datetime.now(timezone.utc)
    col_config.update_one(
        {"dispositivo_id": dispositivo_id},
        {
            "$inc": {"tds_solicitud_id": 1},
            "$set": {
                "tds_tipo": datos.tipo,
                "tds_solicitada_en": ahora,
                "tanque_fertilizante": datos.tipo == "fertilizante",
            },
        },
    )
    nueva = _config_publica(dispositivo_id)
    return {"status": "solicitada", "solicitud_id": nueva["tds_solicitud_id"], "tipo": datos.tipo}


# --- Calibración de los sensores de suelo ---

CALIBRACION_DEFECTO = {k: v for k, v in CONFIG_DEFECTO.items() if k.startswith("suelo_")}
CAL_MUESTRAS = 8            # últimas lecturas que se promedian
CAL_VENTANA_S = 420         # solo cuentan lecturas de los últimos 7 min (la placa envía cada ~60 s desde el firmware v3.13)
CAL_MIN_MUESTRAS = 3
CAL_DISPERSION_MAX = 100    # cuentas de ADC: lecturas dentro de este margen cuentan como estables
CAL_SEPARACION_MIN = 200    # diferencia mínima seco - húmedo; menos que eso no sirve para medir
CAL_VALOR_MIN, CAL_VALOR_MAX = 100, 4000  # fuera de esto el sensor está desconectado o en cortocircuito


def _calibracion_de(config: dict) -> dict:
    return {k: int(config[k]) for k in CALIBRACION_DEFECTO}



# --- Fertilizante: calibración del TDS y guía de dosificación ---

TDS_CAL_VENTANA_S = 600      # la medición usada para calibrar debe ser de los últimos 10 min
TDS_FACTOR_MIN, TDS_FACTOR_MAX = 0.3, 3.0
TDS_EC_CRUDA_MIN = 50        # por debajo la sonda casi no lee: no sirve para calcular un factor
GUIA_VENTANA_S = 6 * 3600    # una medición más vieja que esto se avisa como desactualizada


def _a_utc(ts: datetime) -> datetime:
    return ts.replace(tzinfo=timezone.utc) if ts.tzinfo is None else ts


@app.post("/api/tds/calibrar")
def calibrar_tds(datos: TdsCalibrarIn, usuario: dict = Depends(verificar_usuario)):
    """
    Fija el factor del TDS: factor = valor real / lectura cruda de la sonda (un punto, multiplicativo).
    origen "patron": se usa la última medición pedida como "patron" (sonda en la solución de referencia).
    origen "medidor": se usa la última medición de los últimos 10 min, comparada con un medidor de referencia.
    """
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    doc = _ultima_tds(dispositivo_id, solo_patron=True) if datos.origen == "patron" else _ultima_tds(dispositivo_id)
    limite = datetime.now(timezone.utc) - timedelta(seconds=TDS_CAL_VENTANA_S)
    if not doc or _a_utc(doc["timestamp"]) < limite:
        raise HTTPException(
            status_code=409,
            detail=(
                "No hay una medición reciente (últimos 10 min). "
                + ("Pon la sonda en la solución patrón y pulsa «Medir solución patrón»." if datos.origen == "patron"
                   else "Pulsa «Medir ahora» y compara con tu medidor.")
            ),
        )
    cruda = doc.get("ec_crudo_us_cm")
    if cruda is None:
        raise HTTPException(status_code=409, detail="La placa no envía la lectura sin ajuste. Actualiza al firmware v3.12.")
    if cruda < TDS_EC_CRUDA_MIN:
        raise HTTPException(status_code=422, detail=f"La sonda casi no lee ({cruda:.0f} µS/cm). Revisa que esté dentro de la solución.")
    factor = round(datos.referencia_us / cruda, 4)
    if not TDS_FACTOR_MIN <= factor <= TDS_FACTOR_MAX:
        raise HTTPException(
            status_code=422,
            detail=(
                f"El factor calculado ({factor}) está fuera de {TDS_FACTOR_MIN}–{TDS_FACTOR_MAX}: la sonda lee {cruda:.0f} µS/cm "
                f"y la referencia es {datos.referencia_us:.0f}. Revisa la sonda, la solución o el valor ingresado."
            ),
        )
    col_config.update_one(
        {"dispositivo_id": dispositivo_id},
        {"$set": {"tds_factor": factor, "tds_calibrado_en": datetime.now(timezone.utc)}},
    )
    return {"status": "tds_calibrado", "factor": factor, "lectura_cruda_us": cruda, "referencia_us": datos.referencia_us}


@app.post("/api/tds/restablecer")
def restablecer_tds(usuario: dict = Depends(verificar_usuario)):
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    _config_publica(dispositivo_id)
    col_config.update_one({"dispositivo_id": dispositivo_id}, {"$set": {"tds_factor": 1.0, "tds_calibrado_en": datetime.now(timezone.utc)}})
    return {"status": "tds_restablecido", "factor": 1.0}


@app.put("/api/fertilizante")
def guardar_fertilizante(datos: FertilizanteIn, usuario: dict = Depends(verificar_usuario)):
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    anterior = _config_publica(dispositivo_id)
    cambios = datos.model_dump()
    if datos.fert_tipo == "organico":
        cambios["fert_unidad"] = "ml" if datos.fert_unidad not in ("g", "ml") else datos.fert_unidad
    # Al cambiar de tipo se vuelve al valor de referencia de ese producto; si no cambia, se conserva lo aprendido
    if datos.fert_tipo != anterior["fert_tipo"]:
        cambios["fert_us_por_g_l"] = PRODUCTOS_FERTILIZANTE[datos.fert_tipo]["us_por_dosis"]
    col_config.update_one({"dispositivo_id": dispositivo_id}, {"$set": cambios})
    return {"status": "fertilizante_guardado", **cambios}


@app.post("/api/fertilizante/aprender")
def aprender_producto(datos: AprenderProductoIn, usuario: dict = Depends(verificar_usuario)):
    """
    Afina cuántos µS/cm sube la EC por cada g/L del producto real: compara la última medición de «Agua sola»
    con la última de «Con fertilizante» (posterior) y los gramos que se disolvieron en el tanque.
    """
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    config = _config_publica(dispositivo_id)
    if not PRODUCTOS_FERTILIZANTE.get(config["fert_tipo"], {}).get("verificable", True):
        raise HTTPException(status_code=409, detail="Este tipo de fertilizante no se puede comprobar con la sonda (no es una sal que conduzca de forma confiable).")
    antes = _ultima_tds(dispositivo_id, tipo="agua")
    despues = _ultima_tds(dispositivo_id, tipo="fertilizante")
    limite = datetime.now(timezone.utc) - timedelta(seconds=GUIA_VENTANA_S)
    if not antes or not despues or _a_utc(despues["timestamp"]) <= _a_utc(antes["timestamp"]):
        raise HTTPException(
            status_code=409,
            detail="Haz primero «Medir · Agua sola», disuelve el producto y mide «Con fertilizante» (en ese orden).",
        )
    if _a_utc(antes["timestamp"]) < limite:
        raise HTTPException(status_code=409, detail="La medición de agua sola es de hace más de 6 h. Repite el procedimiento.")
    ec_antes, ec_despues = antes.get("ec_us_cm"), despues.get("ec_us_cm")
    if ec_antes is None or ec_despues is None:
        raise HTTPException(status_code=409, detail="Faltan valores de EC en las mediciones.")
    delta = ec_despues - ec_antes
    if delta < 50:
        raise HTTPException(
            status_code=422,
            detail=f"La EC casi no subió ({delta:.0f} µS/cm). Revisa que el producto esté bien disuelto y que la sonda esté dentro del agua.",
        )
    g_por_l = datos.gramos / float(config["tanque_litros"])
    valor = round(delta / g_por_l)
    if not 50 <= valor <= 5000:
        raise HTTPException(
            status_code=422,
            detail=f"Resultado fuera de lo razonable ({valor} µS/cm por g/L). Revisa los gramos y el volumen del tanque.",
        )
    col_config.update_one({"dispositivo_id": dispositivo_id}, {"$set": {"fert_us_por_g_l": valor}})
    return {"status": "producto_aprendido", "fert_us_por_g_l": valor, "delta_ec_us": round(delta), "gramos": datos.gramos}


def calcular_guia(ec_actual: float, ec_agua: Optional[float], meta: float, litros: float, us_por_g_l: float, banda: float = 0.20) -> dict:
    """
    Compara la EC medida con la esperada para la dosis de la etiqueta.
    Débil:  gramos extra = (esperada - EC) / (uS por g/L) * litros
    Fuerte: se retira r litros de solución y se repone con agua sola:
            esperada = (EC (V - r) + EC_agua r) / V   ->   r = V (EC - esperada) / (EC - EC_agua)
    """
    if ec_actual < meta * (1 - banda):
        extra = (meta - ec_actual) / us_por_g_l * litros
        return {"accion": "agregar", "extra_cantidad": round(extra, 2)}
    if ec_actual > meta * (1 + banda):
        base = ec_agua if (ec_agua is not None and ec_agua < meta) else 0.0
        litros_reemplazar = litros * (ec_actual - meta) / (ec_actual - base)
        return {"accion": "diluir", "litros_reemplazar": round(min(litros, litros_reemplazar), 2)}
    return {"accion": "ok"}


@app.get("/api/fertilizante/guia")
def guia_fertilizante(usuario: dict = Depends(verificar_usuario)):
    """
    Cuánto producto poner en el tanque (dosis de la etiqueta x litros) y, si hay una medición con fertilizante,
    si la mezcla quedó como se esperaba.
    """
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    config = _config_publica(dispositivo_id)
    tipo = config["fert_tipo"] if config["fert_tipo"] in PRODUCTOS_FERTILIZANTE else "balanceado"
    producto = PRODUCTOS_FERTILIZANTE[tipo]
    litros = float(config["tanque_litros"])
    dosis = float(config["fert_dosis"])
    unidad = config["fert_unidad"]
    us = float(config["fert_us_por_g_l"])
    parametros = {"tanque_litros": litros, "fert_tipo": tipo, "fert_dosis": dosis, "fert_unidad": unidad, "fert_us_por_g_l": us}
    productos = [{"id": k, **v} for k, v in PRODUCTOS_FERTILIZANTE.items()]

    agua = _ultima_tds(dispositivo_id, tipo="agua")
    ec_agua = float(agua["ec_us_cm"]) if agua and agua.get("ec_us_cm") is not None else None
    esperada = (ec_agua or 0.0) + dosis * us if producto["verificable"] else None
    respuesta = {
        "parametros": parametros,
        "productos": productos,
        "cantidad_total": round(dosis * litros, 2),
        "unidad": unidad,
        "verificable": producto["verificable"],
        "ec_esperada_us": round(esperada) if esperada is not None else None,
        "ec_agua_us": ec_agua,
        "aviso_sales": bool(esperada is not None and esperada > EC_MAX_ROSAS_US),
        "ec_max_rosas_us": EC_MAX_ROSAS_US,
        "verificacion": None,
    }
    if not producto["verificable"]:
        return respuesta

    doc = _ultima_tds(dispositivo_id, tipo="fertilizante")
    if not doc or doc.get("ec_us_cm") is None:
        return respuesta
    if agua and _a_utc(doc["timestamp"]) <= _a_utc(agua["timestamp"]):
        return respuesta   # la última medición del tanque es de agua sola: todavía no hay mezcla que verificar
    edad_min = (datetime.now(timezone.utc) - _a_utc(doc["timestamp"])).total_seconds() / 60
    ec = float(doc["ec_us_cm"])
    guia = calcular_guia(ec, ec_agua, esperada, litros, us)
    respuesta["verificacion"] = {
        "estado": {"ok": "ok", "agregar": "debil", "diluir": "fuerte"}[guia["accion"]],
        "ec_actual_us": ec,
        "edad_min": round(edad_min),
        "desactualizada": edad_min * 60 > GUIA_VENTANA_S,
        "sobre_limite_rosas": ec > EC_MAX_ROSAS_US,
        **{k: v for k, v in guia.items() if k != "accion"},
    }
    return respuesta

@app.post("/api/calibracion/capturar")
def capturar_calibracion(datos: CalibracionIn, usuario: dict = Depends(verificar_usuario)):
    """Fija el punto seco o húmedo de un sensor con lo que la placa está leyendo ahora (promedio de las últimas lecturas)."""
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    campo = f"crudo_{datos.zona}"
    desde = datetime.now(timezone.utc) - timedelta(seconds=CAL_VENTANA_S)
    recientes = list(
        col_lecturas.find({"dispositivo_id": dispositivo_id, campo: {"$ne": None}, "timestamp": {"$gte": desde}})
        .sort("timestamp", DESCENDING)
        .limit(CAL_MUESTRAS)
    )
    if len(recientes) < CAL_MIN_MUESTRAS:
        raise HTTPException(
            status_code=409,
            detail="La placa no está enviando la lectura cruda. Revisa que esté conectada y que tenga el firmware con calibración.",
        )
    # Se toma solo la racha estable más reciente: si acabas de mover el sensor, las lecturas de antes del
    # cambio (en la tierra, por ejemplo) se descartan solas y bastan unas 3 lecturas nuevas (~3 min con envíos cada 60 s).
    valores = []
    for d in recientes:  # de la más nueva a la más vieja
        candidato = valores + [d[campo]]
        if max(candidato) - min(candidato) > CAL_DISPERSION_MAX:
            break
        valores = candidato
    dispersion = max(valores) - min(valores)
    if len(valores) < CAL_MIN_MUESTRAS:
        variacion = max(d[campo] for d in recientes[:CAL_MIN_MUESTRAS]) - min(d[campo] for d in recientes[:CAL_MIN_MUESTRAS])
        raise HTTPException(
            status_code=409,
            detail=(
                f"La lectura todavía no es estable (varía {variacion} cuentas en las últimas lecturas). "
                "Deja el sensor quieto unos 3 min (la placa envía una lectura por minuto) y vuelve a intentarlo."
            ),
        )
    valor = round(sum(valores) / len(valores))
    if not CAL_VALOR_MIN <= valor <= CAL_VALOR_MAX:
        raise HTTPException(
            status_code=422,
            detail=f"Lectura fuera de rango ({valor}). Revisa que el sensor esté conectado al pin correcto.",
        )

    config = _config_publica(dispositivo_id)
    seco = valor if datos.punto == "seco" else int(config[f"suelo_seco_{datos.zona}"])
    humedo = valor if datos.punto == "humedo" else int(config[f"suelo_humedo_{datos.zona}"])
    if seco - humedo < CAL_SEPARACION_MIN:
        otro = "húmedo" if datos.punto == "seco" else "seco"
        raise HTTPException(
            status_code=422,
            detail=(
                f"El valor en seco debe ser mayor que el valor en húmedo por al menos {CAL_SEPARACION_MIN} cuentas "
                f"(ahora: seco {seco}, húmedo {humedo}). Revisa que midiste el punto correcto o vuelve a fijar el punto {otro}."
            ),
        )

    col_config.update_one(
        {"dispositivo_id": dispositivo_id},
        {"$set": {
            f"suelo_{datos.punto}_{datos.zona}": valor,
            "calibracion_actualizada_en": datetime.now(timezone.utc),
        }},
    )
    nueva = _calibracion_de(_config_publica(dispositivo_id))
    return {
        "status": "calibracion_guardada",
        "zona": datos.zona,
        "punto": datos.punto,
        "valor": valor,
        "muestras": len(valores),
        "dispersion": dispersion,
        "calibracion": nueva,
    }


@app.post("/api/calibracion/restablecer")
def restablecer_calibracion(datos: RestablecerCalibracionIn, usuario: dict = Depends(verificar_usuario)):
    """Vuelve a los valores de fábrica (los del .ino) de una zona o de las dos."""
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    _config_publica(dispositivo_id)  # asegura que el documento exista
    zonas = ("a", "b") if datos.zona == "todas" else (datos.zona,)
    cambios = {f"suelo_{p}_{z}": CALIBRACION_DEFECTO[f"suelo_{p}_{z}"] for z in zonas for p in ("seco", "humedo")}
    cambios["calibracion_actualizada_en"] = datetime.now(timezone.utc)
    col_config.update_one({"dispositivo_id": dispositivo_id}, {"$set": cambios})
    return {"status": "calibracion_restablecida", "calibracion": _calibracion_de(_config_publica(dispositivo_id))}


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


# =====================================================================
# Historial: resumen por día + registro manual (valoración y observaciones)
# =====================================================================

# Estas reglas deben coincidir con frontend/src/constantes.js
UMBRAL_HONGOS = 80.0
RANGO_TEMP = (18.0, 25.0)
TANQUE_BAJO = 20.0
TANQUE_CRITICO = 10.0
CO2_ELEVADO = 900.0   # ppm equivalentes (aprox.): por encima conviene ventilar
CO2_ALTO = 1250.0
MAX_HUECO_S = 300  # un hueco mayor entre lecturas no se cuenta como "tiempo encendido"

ETIQUETAS_VALIDAS = {
    "hojas_amarillas", "manchas", "hongos", "plaga", "botones_nuevos",
    "floracion", "buen_crecimiento", "marchitez",
}

# La colección se crea sola en el primer guardado; no hace falta tocar database.py
col_registros = col_config.database["registros_dia"]

_RE_FECHA = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class RegistroDiaIn(BaseModel):
    valoracion_a: Optional[int] = Field(None, ge=1, le=5)
    valoracion_b: Optional[int] = Field(None, ge=1, le=5)
    etiquetas_a: list[str] = []
    etiquetas_b: list[str] = []
    observacion: str = Field("", max_length=1000)


def _rango_utc(fecha: str, dias: int, offset_min: int):
    """Inicio y fin (UTC, sin zona) de `dias` días locales desde `fecha`. offset_min = hora local - UTC."""
    if not _RE_FECHA.match(fecha):
        raise HTTPException(status_code=422, detail="La fecha debe tener formato AAAA-MM-DD")
    try:
        inicio_local = datetime.strptime(fecha, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=422, detail="Fecha inválida")
    inicio = inicio_local - timedelta(minutes=offset_min)
    return inicio, inicio + timedelta(days=dias)


def _num(doc, *claves):
    for c in claves:
        if doc.get(c) is not None:
            return float(doc[c])
    return None


def _resumir(docs: list) -> dict:
    """Métricas de un día a partir de sus lecturas ordenadas por tiempo."""
    n = len(docs)
    if n == 0:
        return {"lecturas": 0, "estado": "sin_datos", "atenciones": []}

    temps = [d["temperatura"] for d in docs if d.get("temperatura") is not None]
    hrs = [d["humedad_aire"] for d in docs if d.get("humedad_aire") is not None]
    tanques = [d["nivel_tanque"] for d in docs if d.get("nivel_tanque") is not None]
    co2s = [d["co2_ppm"] for d in docs if d.get("co2_ppm") is not None]
    ts_a = [d["temp_suelo_a"] for d in docs if d.get("temp_suelo_a") is not None]
    ts_b = [d["temp_suelo_b"] for d in docs if d.get("temp_suelo_b") is not None]
    phs = [d["ph_suelo"] for d in docs if d.get("ph_suelo") is not None]
    hum_rs = [d["humedad_rs485"] for d in docs if d.get("humedad_rs485") is not None]
    tmp_rs = [d["temp_rs485"] for d in docs if d.get("temp_rs485") is not None]
    # Litros: la placa informa lo regado desde el último envío confirmado, así que la suma del día es exacta.
    hay_litros = any(d.get("litros_a") is not None or d.get("litros_b") is not None for d in docs)
    litros_a = sum(d.get("litros_a") or 0 for d in docs)
    litros_b = sum(d.get("litros_b") or 0 for d in docs)

    minutos = {"riego_a": 0.0, "riego_b": 0.0, "ventilador": 0.0, "hr_alta": 0.0, "temp_fuera": 0.0, "co2_alto": 0.0, "ph_fuera": 0.0}
    for i, d in enumerate(docs[:-1]):
        seg = min((docs[i + 1]["timestamp"] - d["timestamp"]).total_seconds(), MAX_HUECO_S)
        if seg <= 0:
            continue
        m = seg / 60
        if d.get("bomba_a") or d.get("valvula_activa"):  # valvula_activa = formato antiguo
            minutos["riego_a"] += m
        if d.get("bomba_b"):
            minutos["riego_b"] += m
        if d.get("ventilador"):
            minutos["ventilador"] += m
        if d.get("humedad_aire", 0) > UMBRAL_HONGOS:
            minutos["hr_alta"] += m
        t = d.get("temperatura")
        if t is not None and not (RANGO_TEMP[0] <= t <= RANGO_TEMP[1]):
            minutos["temp_fuera"] += m
        if (d.get("co2_ppm") or 0) > CO2_ALTO:
            minutos["co2_alto"] += m
        if d.get("ph_suelo") is not None and clasificar_ph(d["ph_suelo"]) != "optimo":
            minutos["ph_fuera"] += m

    resumen = {
        "lecturas": n,
        "temp_min": round(min(temps), 1) if temps else None,
        "temp_max": round(max(temps), 1) if temps else None,
        "temp_prom": round(sum(temps) / len(temps), 1) if temps else None,
        "hr_prom": round(sum(hrs) / len(hrs), 1) if hrs else None,
        "hr_max": round(max(hrs), 1) if hrs else None,
        "tanque_min": round(min(tanques), 1) if tanques else None,
        "riego_a_min": round(minutos["riego_a"], 1),
        "riego_b_min": round(minutos["riego_b"], 1),
        "ventilador_min": round(minutos["ventilador"], 1),
        "hr_alta_min": round(minutos["hr_alta"], 1),
        "temp_fuera_min": round(minutos["temp_fuera"], 1),
        "co2_prom": round(sum(co2s) / len(co2s)) if co2s else None,
        "co2_max": round(max(co2s)) if co2s else None,
        "co2_alto_min": round(minutos["co2_alto"], 1),
        "temp_suelo_a_prom": round(sum(ts_a) / len(ts_a), 1) if ts_a else None,
        "temp_suelo_b_prom": round(sum(ts_b) / len(ts_b), 1) if ts_b else None,
        "riego_litros_a": round(litros_a, 4) if hay_litros else None,
        "riego_litros_b": round(litros_b, 4) if hay_litros else None,
        "ph_prom": round(sum(phs) / len(phs), 2) if phs else None,
        "ph_min": round(min(phs), 1) if phs else None,
        "ph_max": round(max(phs), 1) if phs else None,
        "ph_fuera_min": round(minutos["ph_fuera"], 1),
        "humedad_rs485_prom": round(sum(hum_rs) / len(hum_rs), 1) if hum_rs else None,
        "temp_rs485_prom": round(sum(tmp_rs) / len(tmp_rs), 1) if tmp_rs else None,
    }

    atenciones, grave = [], False
    if resumen["tanque_min"] is not None and resumen["tanque_min"] <= TANQUE_CRITICO:
        atenciones.append("Tanque de agua vacío")
        grave = True
    elif resumen["tanque_min"] is not None and resumen["tanque_min"] <= TANQUE_BAJO:
        atenciones.append("Tanque de agua bajo")
    if minutos["hr_alta"] >= 30:
        atenciones.append("Humedad del aire alta (riesgo de hongos)")
        grave = grave or minutos["hr_alta"] >= 120
    if minutos["temp_fuera"] >= 60:
        atenciones.append("Temperatura fuera del rango ideal")
    if minutos["co2_alto"] >= 30:
        atenciones.append("CO₂ alto (conviene ventilar)")
    if minutos["ph_fuera"] >= 120:
        atenciones.append(f"pH del suelo fuera de {PH_ROSAS_MIN}–{PH_ROSAS_MAX}")

    resumen["atenciones"] = atenciones
    resumen["estado"] = "rojo" if grave else ("amarillo" if atenciones else "verde")
    return resumen


def _lecturas_rango(dispositivo_id: str, inicio: datetime, fin: datetime) -> list:
    return list(
        col_lecturas.find(
            {"dispositivo_id": dispositivo_id, "timestamp": {"$gte": inicio, "$lt": fin}},
            {"_id": 0},
        ).sort("timestamp", 1)
    )


def _registro_publico(doc: Optional[dict]) -> dict:
    base = {"valoracion_a": None, "valoracion_b": None, "etiquetas_a": [], "etiquetas_b": [], "observacion": ""}
    if doc:
        for k in base:
            base[k] = doc.get(k, base[k])
    return base


@app.get("/api/historial/mes")
def historial_mes(
    mes: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
    offset_min: int = Query(0, ge=-840, le=840),
    usuario: dict = Depends(verificar_usuario),
):
    """Un resumen por día del mes (con color de estado) y la valoración del usuario si existe."""
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    anio, num_mes = int(mes[:4]), int(mes[5:])
    if not 1 <= num_mes <= 12:
        raise HTTPException(status_code=422, detail="Mes inválido")
    dias_mes = calendar.monthrange(anio, num_mes)[1]

    inicio, fin = _rango_utc(f"{mes}-01", dias_mes, offset_min)
    por_dia: dict = {}
    cursor = col_lecturas.find(
        {"dispositivo_id": dispositivo_id, "timestamp": {"$gte": inicio, "$lt": fin}},
        {
            "_id": 0, "timestamp": 1, "temperatura": 1, "humedad_aire": 1, "nivel_tanque": 1,
            "bomba_a": 1, "bomba_b": 1, "valvula_activa": 1, "ventilador": 1,
            "co2_ppm": 1, "litros_a": 1, "litros_b": 1, "ph_suelo": 1,
        },
    ).sort("timestamp", 1)
    for d in cursor:
        local = d["timestamp"] + timedelta(minutes=offset_min)
        por_dia.setdefault(local.day, []).append(d)

    registros = {
        r["fecha"]: r
        for r in col_registros.find(
            {"dispositivo_id": dispositivo_id, "fecha": {"$regex": f"^{mes}-"}}, {"_id": 0}
        )
    }

    dias = []
    for dia in range(1, dias_mes + 1):
        fecha = f"{mes}-{dia:02d}"
        resumen = _resumir(por_dia.get(dia, []))
        reg = _registro_publico(registros.get(fecha))
        dias.append({
            "fecha": fecha,
            "estado": resumen["estado"],
            "lecturas": resumen["lecturas"],
            "riego_min": round(resumen.get("riego_a_min", 0) + resumen.get("riego_b_min", 0), 1),
            "riego_litros": (
                round((resumen.get("riego_litros_a") or 0) + (resumen.get("riego_litros_b") or 0), 2)
                if resumen.get("riego_litros_a") is not None else None
            ),
            "valoracion_a": reg["valoracion_a"],
            "valoracion_b": reg["valoracion_b"],
            "tiene_nota": bool(reg["observacion"] or reg["etiquetas_a"] or reg["etiquetas_b"]),
        })
    return {"mes": mes, "dias": dias}


@app.get("/api/historial/dia")
def historial_dia(
    fecha: str,
    offset_min: int = Query(0, ge=-840, le=840),
    usuario: dict = Depends(verificar_usuario),
):
    """Detalle de un día: métricas, serie reducida para graficar y registro manual."""
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    inicio, fin = _rango_utc(fecha, 1, offset_min)
    docs = _lecturas_rango(dispositivo_id, inicio, fin)

    paso = max(1, len(docs) // 120)  # máximo ~120 puntos para la gráfica
    serie = [
        {
            "t": int((d["timestamp"].replace(tzinfo=timezone.utc)).timestamp() * 1000),
            "temperatura": d.get("temperatura"),
            "humedad_aire": d.get("humedad_aire"),
            "humedad_a": _num(d, "humedad_suelo_a", "humedad_suelo"),
            "humedad_b": _num(d, "humedad_suelo_b"),
            "co2": _num(d, "co2_ppm"),
            "tsuelo_a": _num(d, "temp_suelo_a"),
            "tsuelo_b": _num(d, "temp_suelo_b"),
            "ph": _num(d, "ph_suelo"),
            "hum_rs485": _num(d, "humedad_rs485"),
            "temp_rs485": _num(d, "temp_rs485"),
        }
        for d in docs[::paso]
    ]

    registro = col_registros.find_one({"dispositivo_id": dispositivo_id, "fecha": fecha}, {"_id": 0})
    return {
        "fecha": fecha,
        "resumen": _resumir(docs),
        "serie": serie,
        "registro": _registro_publico(registro),
    }


@app.put("/api/historial/dia/{fecha}")
def guardar_registro_dia(
    fecha: str,
    datos: RegistroDiaIn,
    offset_min: int = Query(0, ge=-840, le=840),
    usuario: dict = Depends(verificar_usuario),
):
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    _rango_utc(fecha, 1, offset_min)  # valida el formato

    hoy_local = (datetime.now(timezone.utc) + timedelta(minutes=offset_min)).strftime("%Y-%m-%d")
    if fecha > hoy_local:
        raise HTTPException(status_code=422, detail="No se puede valorar un día que aún no llega")

    for lista in (datos.etiquetas_a, datos.etiquetas_b):
        if not set(lista) <= ETIQUETAS_VALIDAS:
            raise HTTPException(status_code=422, detail="Etiqueta no válida")

    documento = {
        "dispositivo_id": dispositivo_id,
        "fecha": fecha,
        "valoracion_a": datos.valoracion_a,
        "valoracion_b": datos.valoracion_b,
        "etiquetas_a": sorted(set(datos.etiquetas_a)),
        "etiquetas_b": sorted(set(datos.etiquetas_b)),
        "observacion": datos.observacion.strip(),
        "actualizado_en": datetime.now(timezone.utc),
        "autor": usuario["email"],
    }
    col_registros.update_one(
        {"dispositivo_id": dispositivo_id, "fecha": fecha}, {"$set": documento}, upsert=True
    )
    return {"status": "registro_guardado", "registro": _registro_publico(documento)}


# --- Noticias sobre rosas (se renuevan solas cada 12 h al abrir la pestaña) ---

col_noticias = col_config.database["noticias"]
col_noticias_meta = col_config.database["noticias_meta"]


@app.get("/api/noticias")
def listar_noticias(forzar: bool = False, usuario: dict = Depends(verificar_usuario)):
    return noticias.obtener(col_noticias, col_noticias_meta, forzar)


# =====================================================================
# Perfil: datos de la cuenta, contraseña y exportación de datos
# =====================================================================

class NombreIn(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=60)


class CambioPasswordIn(BaseModel):
    actual: str = Field(..., max_length=72)
    nueva: str = Field(..., min_length=8, max_length=72)


@app.get("/api/perfil")
def obtener_perfil(usuario: dict = Depends(verificar_usuario)):
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    filtro = {"dispositivo_id": dispositivo_id}
    primera = col_lecturas.find_one(filtro, {"timestamp": 1, "_id": 0}, sort=[("timestamp", 1)])
    ultima = col_lecturas.find_one(filtro, {"timestamp": 1, "_id": 0}, sort=[("timestamp", DESCENDING)])
    return {
        "nombre": usuario["nombre"],
        "email": usuario["email"],
        "creado_en": usuario.get("creado_en"),
        "dispositivos": usuario["dispositivos"],
        "estadisticas": {
            "total_lecturas": col_lecturas.count_documents(filtro),
            "primera_lectura": primera["timestamp"] if primera else None,
            "ultima_lectura": ultima["timestamp"] if ultima else None,
        },
    }


@app.put("/api/perfil")
def actualizar_nombre(datos: NombreIn, usuario: dict = Depends(verificar_usuario)):
    nombre = datos.nombre.strip()
    if len(nombre) < 2:
        raise HTTPException(status_code=422, detail="El nombre es demasiado corto")
    col_usuarios.update_one({"_id": usuario["_id"]}, {"$set": {"nombre": nombre}})
    return {"status": "perfil_actualizado", "nombre": nombre}


@app.put("/api/auth/password")
def cambiar_password(datos: CambioPasswordIn, usuario: dict = Depends(verificar_usuario)):
    if not verificar_password(datos.actual, usuario["password_hash"]):
        # 400 y no 401: un 401 cerraría la sesión en la página
        raise HTTPException(status_code=400, detail="La contraseña actual no es correcta")
    if datos.actual == datos.nueva:
        raise HTTPException(status_code=422, detail="La nueva contraseña debe ser distinta de la actual")
    # Las demás sesiones (otros navegadores o un token robado) dejan de valer; esta recibe un token nuevo
    col_usuarios.update_one(
        {"_id": usuario["_id"]},
        {"$set": {
            "password_hash": hashear_password(datos.nueva),
            "token_valido_desde": datetime.now(timezone.utc),
        }},
    )
    return {"status": "password_actualizada", "token": crear_token(str(usuario["_id"]), usuario["email"])}


MAX_FILAS_EXPORTACION = 200_000


@app.get("/api/exportar/lecturas")
def exportar_lecturas(
    desde: str,
    hasta: str,
    formato: Literal["excel", "estandar"] = "excel",
    offset_min: int = Query(0, ge=-840, le=840),
    usuario: dict = Depends(verificar_usuario),
):
    """
    CSV de las lecturas entre dos fechas locales (ambas incluidas).
    formato "excel": separador ";" y decimales con coma (Excel en español lo abre directo).
    formato "estandar": separador "," y decimales con punto.
    """
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    inicio, _ = _rango_utc(desde, 1, offset_min)
    fin_dia, fin = _rango_utc(hasta, 1, offset_min)
    if fin <= inicio:
        raise HTTPException(status_code=422, detail="La fecha final debe ser igual o posterior a la inicial")
    if (fin - inicio).days > 92:
        raise HTTPException(status_code=422, detail="El rango máximo es de 92 días")

    excel = formato == "excel"
    columnas = [
        ("humedad_suelo_a", ("humedad_suelo_a", "humedad_suelo")),
        ("humedad_suelo_b", ("humedad_suelo_b",)),
        ("temperatura", ("temperatura",)),
        ("humedad_aire", ("humedad_aire",)),
        ("luz", ("luz",)),
        ("nivel_tanque", ("nivel_tanque",)),
        ("co2_ppm", ("co2_ppm",)),
        ("temp_suelo_a", ("temp_suelo_a",)),
        ("temp_suelo_b", ("temp_suelo_b",)),
        ("humedad_rs485", ("humedad_rs485",)),
        ("temp_rs485", ("temp_rs485",)),
        ("ph_suelo", ("ph_suelo",)),
        ("tds_ppm", ("tds_ppm",)),
        ("ec_us_cm", ("ec_us_cm",)),
        ("ec_crudo_us_cm", ("ec_crudo_us_cm",)),
        ("vpd_kpa", ("vpd_kpa",)),
        ("etc_a_mm_dia", ("etc_a",)),
        ("etc_b_mm_dia", ("etc_b",)),
        ("necesidad_a_l_dia", ("necesidad_a",)),
        ("necesidad_b_l_dia", ("necesidad_b",)),
        ("deficit_a_l", ("deficit_a",)),
        ("deficit_b_l", ("deficit_b",)),
        ("litros_a", ("litros_a",)),
        ("litros_b", ("litros_b",)),
    ]
    booleanos = [("bomba_a", ("bomba_a", "valvula_activa")), ("bomba_b", ("bomba_b",)), ("ventilador", ("ventilador",))]

    def fmt(valor):
        if valor is None:
            return ""
        texto = f"{valor:.3f}".rstrip("0").rstrip(".")
        return texto.replace(".", ",") if excel else texto

    salida = io.StringIO()
    salida.write("\ufeff")  # BOM: Excel reconoce los acentos
    escritor = csv.writer(salida, delimiter=";" if excel else ",", lineterminator="\r\n")
    escritor.writerow(["fecha_hora_local"] + [c[0] for c in columnas] + [b[0] for b in booleanos] + ["modo"])

    cursor = (
        col_lecturas.find({"dispositivo_id": dispositivo_id, "timestamp": {"$gte": inicio, "$lt": fin}}, {"_id": 0})
        .sort("timestamp", 1)
        .limit(MAX_FILAS_EXPORTACION)
    )
    for d in cursor:
        local = d["timestamp"] + timedelta(minutes=offset_min)
        fila = [local.strftime("%Y-%m-%d %H:%M:%S")]
        fila += [fmt(_num(d, *claves)) for _, claves in columnas]
        fila += [1 if any(d.get(k) for k in claves) else 0 for _, claves in booleanos]
        fila.append(d.get("modo", ""))
        escritor.writerow(fila)

    nombre = f"lecturas_{desde}_a_{hasta}.csv"
    return Response(
        content=salida.getvalue().encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )
