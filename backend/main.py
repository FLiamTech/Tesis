import calendar
import csv
import io
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import BackgroundTasks, FastAPI, HTTPException, Depends, Header, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pymongo import DESCENDING

from database import col_lecturas, col_config, col_usuarios
import codigos
import correo
import noticias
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
    version="3.6.0",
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
    tipo_suelo_a: Optional[str] = Field(None, max_length=30)
    tipo_suelo_b: Optional[str] = Field(None, max_length=30)
    apto_suelo_a: Optional[bool] = None
    apto_suelo_b: Optional[bool] = None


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


class TdsSolicitudIn(BaseModel):
    tipo: Literal["agua", "fertilizante"] = "agua"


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
def registrar_usuario(datos: RegistroIn, tareas: BackgroundTasks):
    # El código de la placa demuestra que el usuario tiene acceso físico al dispositivo
    if not api_key_valida(datos.dispositivo_id, datos.api_key):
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
def iniciar_sesion(datos: LoginIn):
    email = datos.email.strip().lower()
    usuario = col_usuarios.find_one({"email": email})

    # Mismo mensaje para email inexistente y contraseña incorrecta (evita enumeración de usuarios)
    if not usuario or not verificar_password(datos.password, usuario["password_hash"]):
        raise HTTPException(status_code=401, detail="Credenciales incorrectas")

    # 403 y no 401: un 401 haría que la página cierre la sesión como si el token hubiera vencido
    if not usuario.get("correo_verificado", True):
        raise HTTPException(status_code=403, detail="correo_no_verificado")

    return _sesion(usuario)


@app.post("/api/auth/verificar-correo")
def verificar_correo(datos: CodigoIn):
    email = datos.email.strip().lower()
    usuario = col_usuarios.find_one({"email": email})
    if not usuario or not codigos.comprobar(col_codigos, _clave_codigos(), email, "verificar_correo", datos.codigo):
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
def restablecer_password(datos: RestablecerIn):
    email = datos.email.strip().lower()
    usuario = col_usuarios.find_one({"email": email})
    if not usuario or not codigos.comprobar(col_codigos, _clave_codigos(), email, "recuperar_password", datos.codigo):
        raise HTTPException(status_code=400, detail="Código incorrecto o vencido")

    # Recibir el código en el correo también demuestra que la persona es dueña de la dirección
    col_usuarios.update_one(
        {"_id": usuario["_id"]},
        {"$set": {"password_hash": hashear_password(datos.nueva), "correo_verificado": True}},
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


# --- Calidad del agua, CO2 y sustrato (sensores de v3.6.0) ---

# Cortes PROVISIONALES de la tasa de drenaje (%/min de humedad perdida en los 15 min posteriores al riego).
# No vienen de una norma: hay que contrastarlos con ensayos del propio sustrato antes de citarlos en la tesis.
DRENAJE_RAPIDO = 0.75
DRENAJE_LENTO = 0.12
HUMEDAD_SECA_POST_RIEGO = 35.0  # si tras regar queda por debajo, el sustrato retiene poco

TDS_PENDIENTE_MAX_S = 60  # evita que se repita el botón mientras la placa todavía está midiendo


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


@app.get("/api/calidad")
def obtener_calidad(usuario: dict = Depends(verificar_usuario)):
    """Últimos valores de las magnitudes que la placa envía solo de vez en cuando (TDS y drenaje)."""
    dispositivo_id = _dispositivo_de_la_peticion(usuario)
    config = _config_publica(dispositivo_id)

    tds = None
    doc = _ultima_con(dispositivo_id, "tds_ppm")
    if doc:
        tds = {
            "ppm": doc["tds_ppm"],
            "ec_us_cm": doc.get("ec_us_cm"),
            "tipo": doc.get("tds_tipo", "automatica"),
            "timestamp": doc["timestamp"],
        }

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

    solicitud = int(config["tds_solicitud_id"])
    atendida = int(config["tds_atendida_id"])
    return {
        "tds": tds,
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

    minutos = {"riego_a": 0.0, "riego_b": 0.0, "ventilador": 0.0, "hr_alta": 0.0, "temp_fuera": 0.0, "co2_alto": 0.0}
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
            "co2_ppm": 1,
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
    col_usuarios.update_one(
        {"_id": usuario["_id"]},
        {"$set": {"password_hash": hashear_password(datos.nueva)}},
    )
    return {"status": "password_actualizada"}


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
        ("tds_ppm", ("tds_ppm",)),
        ("ec_us_cm", ("ec_us_cm",)),
    ]
    booleanos = [("bomba_a", ("bomba_a", "valvula_activa")), ("bomba_b", ("bomba_b",)), ("ventilador", ("ventilador",))]

    def fmt(valor):
        if valor is None:
            return ""
        texto = f"{valor:.2f}".rstrip("0").rstrip(".")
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
