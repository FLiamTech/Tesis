"""
Noticias sobre rosas para la pestaña "Noticias".

Funcionamiento:
  - Se leen feeds RSS públicos de Google Noticias (uno por categoría), desde el servidor.
    Así el navegador no tiene problemas de CORS y no se expone nada del usuario.
  - Se guardan en MongoDB (colección "noticias"). Si lo guardado tiene más de 12 horas,
    la siguiente visita a la pestaña lo renueva. No hace falta ningún proceso programado.
  - Si Internet o el feed fallan, se muestran las últimas noticias guardadas.
Solo usa la biblioteca estándar de Python (no hay que instalar nada).
"""
import hashlib
import threading
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import quote_plus, urlparse

# id -> (nombre visible, búsqueda). Para cambiar los temas, solo se edita esta lista.
CATEGORIAS = {
    "cultivo": ("Cultivo", "cultivo de rosas"),
    "mercado": ("Mercado", "exportación de rosas Ecuador"),
    "plagas": ("Plagas y hongos", "plagas enfermedades cultivo de rosas"),
    "ecuador": ("Floricultura Ecuador", "floricultura Ecuador rosas"),
}

VIGENCIA = timedelta(hours=12)         # cada cuánto se renuevan las noticias
ESPERA_MANUAL = timedelta(minutes=10)  # mínimo entre renovaciones pedidas con el botón
MAX_POR_CATEGORIA = 12
ANTIGUEDAD_MAX = timedelta(days=90)
TIMEOUT_S = 8
MAX_BYTES = 2_000_000

_candado = threading.Lock()


def _url_feed(consulta: str) -> str:
    q = quote_plus(f"{consulta} when:60d")
    return f"https://news.google.com/rss/search?q={q}&hl=es-419&gl=EC&ceid=EC:es-419"


def _descargar(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (invernadero-iot)"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:
        return resp.read(MAX_BYTES)


def _fecha(texto: str):
    try:
        f = parsedate_to_datetime(texto)
    except (TypeError, ValueError):
        return None
    if f.tzinfo is not None:
        f = f.astimezone(timezone.utc).replace(tzinfo=None)  # UTC sin zona, como el resto de la base
    return f


def parsear_feed(xml_bytes: bytes, categoria: str) -> list:
    """Convierte el XML del feed en una lista de noticias. Ignora lo que venga mal formado."""
    noticias = []
    raiz = ET.fromstring(xml_bytes)
    for item in raiz.iter("item"):
        titulo = (item.findtext("title") or "").strip()
        enlace = (item.findtext("link") or "").strip()
        fuente = (item.findtext("source") or "").strip()
        publicado = _fecha(item.findtext("pubDate") or "")

        # Solo enlaces web normales (evita "javascript:" u otros esquemas)
        if not titulo or urlparse(enlace).scheme not in ("http", "https") or publicado is None:
            continue
        # Google Noticias escribe "Titular - Medio"; el medio se muestra aparte
        if fuente and titulo.endswith(f" - {fuente}"):
            titulo = titulo[: -(len(fuente) + 3)].strip()

        noticias.append({
            "_id": hashlib.sha1(enlace.encode()).hexdigest(),
            "titulo": titulo[:300],
            "enlace": enlace,
            "fuente": fuente[:80] or "Fuente desconocida",
            "publicado": publicado,
            "categoria": categoria,
        })
    return noticias


def _traer_categoria(clave: str) -> list:
    nombre, consulta = CATEGORIAS[clave]
    return parsear_feed(_descargar(_url_feed(consulta)), clave)


def renovar(col_noticias, col_meta) -> bool:
    """Descarga todas las categorías. Devuelve True si al menos una funcionó."""
    ahora = datetime.now(timezone.utc).replace(tzinfo=None)
    corte = ahora - ANTIGUEDAD_MAX
    funcionaron = 0

    with ThreadPoolExecutor(max_workers=len(CATEGORIAS)) as pool:
        futuros = {clave: pool.submit(_traer_categoria, clave) for clave in CATEGORIAS}

    for clave, futuro in futuros.items():
        try:
            lista = [n for n in futuro.result() if n["publicado"] >= corte]
        except Exception as err:  # red caída, XML dañado, etc.: se conserva lo guardado
            print(f"[noticias] No se pudo leer la categoría '{clave}': {err}")
            continue
        funcionaron += 1
        lista.sort(key=lambda n: n["publicado"], reverse=True)
        for n in lista[:MAX_POR_CATEGORIA]:
            datos = {k: v for k, v in n.items() if k not in ("_id", "categoria")}
            # Si una nota sale en varias categorías, se queda con la primera que la guardó
            col_noticias.update_one(
                {"_id": n["_id"]}, {"$set": datos, "$setOnInsert": {"categoria": n["categoria"]}}, upsert=True
            )

    col_noticias.delete_many({"publicado": {"$lt": corte}})
    col_meta.update_one(
        {"_id": "estado"},
        {"$set": {"ultimo_intento": ahora, **({"actualizado_en": ahora} if funcionaron else {})}},
        upsert=True,
    )
    return funcionaron > 0


def obtener(col_noticias, col_meta, forzar: bool = False) -> dict:
    ahora = datetime.now(timezone.utc).replace(tzinfo=None)
    meta = col_meta.find_one({"_id": "estado"}) or {}
    actualizado = meta.get("actualizado_en")
    ultimo_intento = meta.get("ultimo_intento")

    vencido = actualizado is None or ahora - actualizado > VIGENCIA
    # Tras un intento fallido se espera 10 min para no insistir en cada visita
    puede_intentar = ultimo_intento is None or ahora - ultimo_intento > ESPERA_MANUAL
    if (vencido or forzar) and puede_intentar and _candado.acquire(blocking=False):
        try:
            renovar(col_noticias, col_meta)
        finally:
            _candado.release()
        meta = col_meta.find_one({"_id": "estado"}) or {}
        actualizado = meta.get("actualizado_en")

    docs = list(col_noticias.find({}).sort("publicado", -1).limit(MAX_POR_CATEGORIA * len(CATEGORIAS)))
    return {
        "actualizado_en": actualizado,
        "desactualizado": actualizado is None or ahora - actualizado > VIGENCIA * 2,
        "categorias": [{"id": k, "nombre": v[0]} for k, v in CATEGORIAS.items()],
        "noticias": [
            {
                "titulo": d["titulo"],
                "enlace": d["enlace"],
                "fuente": d["fuente"],
                "publicado": d["publicado"],
                "categoria": d["categoria"],
            }
            for d in docs
        ],
    }