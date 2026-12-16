import os
import hashlib
import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, Header, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from database import col_config, col_usuarios

JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", "480"))

if not JWT_SECRET_KEY:
    raise RuntimeError("Falta JWT_SECRET_KEY en el archivo .env")
if len(JWT_SECRET_KEY) < 32:
    raise RuntimeError(
        "JWT_SECRET_KEY es demasiado corta (minimo 32 caracteres). "
        'Genera una con: python -c "import secrets; print(secrets.token_urlsafe(48))"'
    )

bearer_scheme = HTTPBearer(auto_error=False)


def hashear_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verificar_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))


def hashear_api_key(api_key: str) -> str:
    return hashlib.sha256(api_key.encode("utf-8")).hexdigest()


def api_key_valida(dispositivo_id: str, api_key: str) -> bool:
    config = col_config.find_one({"dispositivo_id": dispositivo_id})
    if not config or "api_key_hash" not in config:
        return False
    return secrets.compare_digest(config["api_key_hash"], hashear_api_key(api_key))


def crear_token(usuario_id: str, email: str) -> str:
    ahora = datetime.now(timezone.utc)
    payload = {"sub": usuario_id, "email": email, "iat": ahora, "exp": ahora + timedelta(minutes=JWT_EXPIRE_MINUTES)}
    return jwt.encode(payload, JWT_SECRET_KEY, algorithm=JWT_ALGORITHM)


def decodificar_token(token: str) -> dict:
    try:
        return jwt.decode(token, JWT_SECRET_KEY, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expirado")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Token inválido")


def verificar_usuario(
    dispositivo_id: str = "modulo_piloto_01",
    credenciales: HTTPAuthorizationCredentials = Depends(bearer_scheme),
) -> dict:
    if credenciales is None:
        raise HTTPException(status_code=401, detail="Falta el token de autorización")
    datos = decodificar_token(credenciales.credentials)
    usuario = col_usuarios.find_one({"email": datos["email"]})
    if not usuario:
        raise HTTPException(status_code=401, detail="Usuario no encontrado")
    # Al cambiar o restablecer la contraseña se anotan los tokens anteriores como inválidos
    valido_desde = usuario.get("token_valido_desde")
    if valido_desde is not None:
        if valido_desde.tzinfo is None:
            valido_desde = valido_desde.replace(tzinfo=timezone.utc)
        if datos.get("iat", 0) < int(valido_desde.timestamp()):
            raise HTTPException(status_code=401, detail="Sesión cerrada: vuelve a iniciar sesión")
    if dispositivo_id not in usuario.get("dispositivos", []):
        raise HTTPException(status_code=403, detail="No tienes acceso a este dispositivo")
    return usuario


def verificar_api_key(
    dispositivo_id: str = "modulo_piloto_01",
    x_api_key: str = Header(default=None),
) -> str:
    if not x_api_key or not api_key_valida(dispositivo_id, x_api_key):
        raise HTTPException(status_code=401, detail="API Key inválida")
    return dispositivo_id
