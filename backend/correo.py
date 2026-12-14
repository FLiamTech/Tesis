"""
Envío de correos (códigos de verificación y de recuperación).

Configuración en backend/.env (nada de esto va en el código ni en Git):
    SMTP_HOST=smtp.gmail.com
    SMTP_PORT=587                    # 587 = STARTTLS (recomendado), 465 = SSL
    SMTP_USER=tu_cuenta@gmail.com
    SMTP_PASSWORD=contraseña_de_aplicacion   # en Gmail: "contraseña de aplicación", NO la clave normal
    SMTP_FROM=Invernadero Rosas <tu_cuenta@gmail.com>   # opcional; por defecto SMTP_USER

Si SMTP_HOST, SMTP_USER y SMTP_PASSWORD no están definidos, el código NO se envía: se imprime en la
terminal del backend ("modo consola"). Sirve para probar sin correo; en producción hay que configurarlo.
"""
import os
import smtplib
import ssl
from email.message import EmailMessage

TEXTOS = {
    "verificar_correo": ("Verifica tu correo", "Usa este código para verificar tu cuenta del Invernadero de Rosas"),
    "recuperar_password": ("Recupera tu contraseña", "Usa este código para restablecer tu contraseña del Invernadero de Rosas"),
}


def configurado() -> bool:
    return all(os.getenv(k) for k in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"))


def enviar_codigo(destino: str, codigo: str, finalidad: str, minutos: int) -> None:
    """Pensado para ejecutarse en segundo plano: nunca lanza excepciones, solo registra el fallo."""
    asunto, frase = TEXTOS[finalidad]

    if not configurado():
        print(f"[correo] MODO CONSOLA (SMTP sin configurar). Código para {destino} ({finalidad}): {codigo}")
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
