"""
Códigos de un solo uso por correo (verificación de cuenta y recuperación de contraseña).

Reglas:
  - 6 dígitos aleatorios (módulo secrets), vencen a los 10 minutos y sirven una sola vez.
  - En la base solo se guarda un HMAC del código (con la clave secreta del servidor), nunca el código.
  - Máximo 5 intentos fallidos por código; después hay que pedir otro.
  - Pedir un código nuevo invalida el anterior. Mínimo 60 s entre envíos y máximo 5 por hora y por correo.
"""
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

VIGENCIA_MIN = 10
MAX_INTENTOS = 5
ESPERA_ENTRE_ENVIOS_S = 60
MAX_ENVIOS_POR_HORA = 5


class LimiteDeEnvios(Exception):
    """Se pidieron demasiados códigos; 'segundos' indica cuánto esperar."""

    def __init__(self, segundos: int):
        super().__init__(f"Espera {segundos} s antes de pedir otro código")
        self.segundos = segundos


def _ahora() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)  # UTC sin zona, como el resto de la base


def _hash(clave: str, email: str, finalidad: str, codigo: str) -> str:
    mensaje = f"{email}|{finalidad}|{codigo}".encode()
    return hmac.new(clave.encode(), mensaje, hashlib.sha256).hexdigest()


def preparar(col) -> None:
    """Índice que borra solo los códigos vencidos. Si no se puede crear, no pasa nada."""
    try:
        col.create_index("expira_en", expireAfterSeconds=0)
    except Exception as err:
        print(f"[codigos] Aviso: no se creó el índice de vencimiento ({err})")


def generar(col, clave: str, email: str, finalidad: str) -> str:
    ahora = _ahora()
    filtro = {"email": email, "finalidad": finalidad}

    ultimo = col.find_one(filtro, sort=[("creado_en", -1)])
    if ultimo:
        espera = ESPERA_ENTRE_ENVIOS_S - (ahora - ultimo["creado_en"]).total_seconds()
        if espera > 0:
            raise LimiteDeEnvios(int(espera) + 1)
    if col.count_documents({**filtro, "creado_en": {"$gte": ahora - timedelta(hours=1)}}) >= MAX_ENVIOS_POR_HORA:
        raise LimiteDeEnvios(3600)

    col.update_many({**filtro, "usado": False}, {"$set": {"usado": True}})  # el código anterior deja de valer

    codigo = f"{secrets.randbelow(10**6):06d}"
    col.insert_one({
        **filtro,
        "codigo_hash": _hash(clave, email, finalidad, codigo),
        "creado_en": ahora,
        "expira_en": ahora + timedelta(minutes=VIGENCIA_MIN),
        "intentos": 0,
        "usado": False,
    })
    return codigo


def comprobar(col, clave: str, email: str, finalidad: str, codigo: str) -> bool:
    """True solo si el código es el vigente, no venció, no se usó y no agotó los intentos. Lo consume."""
    doc = col.find_one({"email": email, "finalidad": finalidad, "usado": False}, sort=[("creado_en", -1)])
    if not doc or doc["expira_en"] < _ahora():
        return False

    if not hmac.compare_digest(doc["codigo_hash"], _hash(clave, email, finalidad, codigo)):
        intentos = doc["intentos"] + 1
        col.update_one({"_id": doc["_id"]}, {"$set": {"intentos": intentos, "usado": intentos >= MAX_INTENTOS}})
        return False

    col.update_one({"_id": doc["_id"]}, {"$set": {"usado": True}})
    return True
