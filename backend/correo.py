"""
Envío de correos (códigos de verificación y de recuperación).

Configuración en backend/.env (nada de esto va en el código ni en Git):
    SMTP_HOST=smtp.gmail.com
    SMTP_PORT=587                    # 587 = STARTTLS (recomendado), 465 = SSL
    SMTP_USER=tu_cuenta@gmail.com
    SMTP_PASSWORD=contraseña_de_aplicacion   # en Gmail: "contraseña de aplicación", NO la clave normal
    SMTP_FROM=Invernadero Rosas <tu_cuenta@gmail.com>   # opcional; por defecto SMTP_USER

Alternativa por HTTPS (sirve en redes que bloquean SMTP, como la del campus). Usa la API de Brevo:
    BREVO_API_KEY=clave_api_de_brevo
    BREVO_SENDER_EMAIL=correo_verificado_en_brevo@gmail.com
    BREVO_SENDER_NAME=Invernadero de Rosas      # opcional
Si BREVO_API_KEY y BREVO_SENDER_EMAIL están definidos, se usa Brevo y se ignora SMTP.

Otra alternativa por HTTPS, sin cuentas nuevas: un Google Apps Script que envía desde tu propio Gmail.
    APPSCRIPT_URL=https://script.google.com/macros/s/XXXX/exec
    APPSCRIPT_TOKEN=token_largo_que_tambien_va_en_el_script
Prioridad: Apps Script > Brevo > SMTP > modo consola.

Si no hay ni Brevo ni SMTP configurados, el código NO se envía: se imprime en la terminal del backend
("modo consola"). Sirve para probar sin correo; en producción hay que configurarlo.
"""
import json
import os
import smtplib
import ssl
import urllib.error
import urllib.request
from email.message import EmailMessage

TEXTOS = {
    "verificar_correo": ("Verifica tu correo", "Usa este código para verificar tu cuenta del Invernadero de Rosas"),
    "recuperar_password": ("Recupera tu contraseña", "Usa este código para restablecer tu contraseña del Invernadero de Rosas"),
}


URL_BREVO = "https://api.brevo.com/v3/smtp/email"


def _appscript_configurado() -> bool:
    return all(os.getenv(k) for k in ("APPSCRIPT_URL", "APPSCRIPT_TOKEN"))


def _brevo_configurado() -> bool:
    return all(os.getenv(k) for k in ("BREVO_API_KEY", "BREVO_SENDER_EMAIL"))


def _smtp_configurado() -> bool:
    return all(os.getenv(k) for k in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"))


def configurado() -> bool:
    return _appscript_configurado() or _brevo_configurado() or _smtp_configurado()


def _enviar_appscript(destino: str, asunto: str, html: str) -> None:
    """Pide a un Google Apps Script (desplegado como aplicación web) que envíe el correo desde tu Gmail."""
    cuerpo = json.dumps({
        "token": os.getenv("APPSCRIPT_TOKEN"),
        "to": destino,
        "subject": asunto,
        "html": html,
        "name": os.getenv("APPSCRIPT_NOMBRE") or "Invernadero de Rosas",
    }).encode("utf-8")
    peticion = urllib.request.Request(
        os.getenv("APPSCRIPT_URL"), data=cuerpo, method="POST",
        headers={"content-type": "application/json"},
    )
    # Apps Script responde con una redirección: urllib la sigue sola
    with urllib.request.urlopen(peticion, timeout=20) as respuesta:
        texto = respuesta.read().decode("utf-8", "replace")
    try:
        datos = json.loads(texto)
    except ValueError:
        raise RuntimeError("Respuesta inesperada de Google (revisa que la implementación permita acceso a 'Cualquier persona')") from None
    if not datos.get("ok"):
        raise RuntimeError(f"El script rechazó el envío: {datos.get('error', 'sin detalle')}")


def _enviar_brevo(destino: str, asunto: str, html: str) -> None:
    """Envío por HTTPS (puerto 443). Lanza excepción si Brevo no responde 2xx."""
    cuerpo = json.dumps({
        "sender": {"name": os.getenv("BREVO_SENDER_NAME") or "Invernadero de Rosas",
                   "email": os.getenv("BREVO_SENDER_EMAIL")},
        "to": [{"email": destino}],
        "subject": asunto,
        "htmlContent": html,
    }).encode("utf-8")
    peticion = urllib.request.Request(
        os.getenv("BREVO_API_URL") or URL_BREVO,   # BREVO_API_URL solo existe para pruebas
        data=cuerpo,
        method="POST",
        headers={"api-key": os.getenv("BREVO_API_KEY"), "content-type": "application/json", "accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(peticion, timeout=15) as respuesta:
            if respuesta.status not in (200, 201, 202):
                raise RuntimeError(f"Brevo respondió {respuesta.status}")
    except urllib.error.HTTPError as err:
        detalle = err.read().decode("utf-8", "replace")[:300]
        raise RuntimeError(f"Brevo respondió {err.code}: {detalle}") from None


def enviar_codigo(destino: str, codigo: str, finalidad: str, minutos: int) -> None:
    """Pensado para ejecutarse en segundo plano: nunca lanza excepciones, solo registra el fallo."""
    asunto, frase = TEXTOS[finalidad]

    if not configurado():
        print(f"[correo] MODO CONSOLA (sin Apps Script, Brevo ni SMTP configurado). Código para {destino} ({finalidad}): {codigo}")
        return

    texto = (
        f"{frase}:\n\n    {codigo}\n\n"
        f"El código vence en {minutos} minutos y solo sirve una vez.\n"
        "Si no lo pediste tú, ignora este mensaje: nadie puede entrar a tu cuenta sin este código."
    )
    html = (
        f"<p>{frase}:</p>"
        f"<p style=\"font-size:28px;font-weight:bold;letter-spacing:6px\">{codigo}</p>"
        f"<p>El código vence en {minutos} minutos y solo sirve una vez.</p>"
        "<p style=\"color:#666\">Si no lo pediste tú, ignora este mensaje: nadie puede entrar a tu cuenta sin este código.</p>"
    )

    if _appscript_configurado():
        try:
            _enviar_appscript(destino, f"{asunto} - Invernadero de Rosas", html)
            print(f"[correo] Código enviado a {destino} ({finalidad}) por Apps Script")
        except Exception as err:
            print(f"[correo] ERROR (Apps Script) al enviar a {destino}: {err.__class__.__name__}: {err}")
        return

    if _brevo_configurado():
        try:
            _enviar_brevo(destino, f"{asunto} - Invernadero de Rosas", html)
            print(f"[correo] Código enviado a {destino} ({finalidad}) por Brevo")
        except Exception as err:
            print(f"[correo] ERROR (Brevo) al enviar a {destino}: {err.__class__.__name__}: {err}")
        return

    msg = EmailMessage()
    msg["Subject"] = f"{asunto} - Invernadero de Rosas"
    msg["From"] = os.getenv("SMTP_FROM") or os.getenv("SMTP_USER")
    msg["To"] = destino
    msg.set_content(texto)
    msg.add_alternative(html, subtype="html")

    host = os.getenv("SMTP_HOST")
    puerto = int(os.getenv("SMTP_PORT", "587"))
    try:
        contexto = ssl.create_default_context()
        if puerto == 465:
            with smtplib.SMTP_SSL(host, puerto, timeout=15, context=contexto) as servidor:
                servidor.login(os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD"))
                servidor.send_message(msg)
        else:
            with smtplib.SMTP(host, puerto, timeout=15) as servidor:
                servidor.starttls(context=contexto)
                servidor.login(os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD"))
                servidor.send_message(msg)
        print(f"[correo] Código enviado a {destino} ({finalidad})")
    except Exception as err:  # contraseña errónea, red caída, etc.
        print(f"[correo] ERROR al enviar a {destino}: {err.__class__.__name__}: {err}")