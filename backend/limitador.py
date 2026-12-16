"""
Limitador de intentos fallidos en memoria (ventana deslizante).

Sirve para frenar la adivinación de contraseñas, de códigos y de la API key del registro.
Limitaciones, a propósito:
  - Vive en la memoria del proceso: se reinicia con el servidor y no se comparte entre varios procesos.
    Para un prototipo con un solo proceso de uvicorn es suficiente; con varios workers habría que usar Redis.
  - Detrás de un proxy (Render, Railway, Nginx) la IP real llega en X-Forwarded-For. Solo se usa si se define
    CONFIAR_PROXY=1; si se activara sin proxy, cualquiera podría falsear su IP desde el cliente.
"""

import os
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

MAX_CLAVES = 10_000  # tope de memoria: si se supera, se descartan las claves sin fallos vigentes


class Limitador:
    def __init__(self) -> None:
        self._fallos: dict[str, deque] = defaultdict(deque)
        self._cerrojo = threading.Lock()

    def _podar(self, clave: str, ventana_s: int, ahora: float) -> deque:
        cola = self._fallos[clave]
        while cola and ahora - cola[0] >= ventana_s:
            cola.popleft()
        if not cola:
            self._fallos.pop(clave, None)
            return deque()
        return cola

    def espera(self, clave: str, maximo: int, ventana_s: int) -> int:
        """Segundos que faltan para poder reintentar; 0 si todavía hay margen."""
        ahora = time.monotonic()
        with self._cerrojo:
            cola = self._podar(clave, ventana_s, ahora)
            if len(cola) < maximo:
                return 0
            return max(1, int(ventana_s - (ahora - cola[0])) + 1)

    def fallo(self, clave: str, ventana_s: int) -> None:
        ahora = time.monotonic()
        with self._cerrojo:
            if len(self._fallos) >= MAX_CLAVES:
                for k in list(self._fallos):
                    self._podar(k, ventana_s, ahora)
                if len(self._fallos) >= MAX_CLAVES:
                    self._fallos.clear()
            self._podar(clave, ventana_s, ahora)
            self._fallos[clave].append(ahora)

    def olvidar(self, clave: str) -> None:
        with self._cerrojo:
            self._fallos.pop(clave, None)


limitador = Limitador()


def ip_cliente(peticion: Request) -> str:
    if os.getenv("CONFIAR_PROXY", "").lower() in ("1", "true", "si", "sí"):
        reenviada = peticion.headers.get("x-forwarded-for", "")
        if reenviada:
            return reenviada.split(",")[0].strip()
    return peticion.client.host if peticion.client else "desconocida"


def exigir_margen(*reglas: tuple[str, int, int]) -> None:
    """Cada regla es (clave, máximo de fallos, ventana en segundos). Lanza 429 si alguna está agotada."""
    esperar = max((limitador.espera(c, m, v) for c, m, v in reglas), default=0)
    if esperar:
        minutos = max(1, round(esperar / 60))
        raise HTTPException(
            status_code=429,
            detail=f"Demasiados intentos fallidos. Espera unos {minutos} min y vuelve a intentarlo.",
            headers={"Retry-After": str(esperar)},
        )


def registrar_fallo(*reglas: tuple[str, int, int]) -> None:
    for clave, _, ventana in reglas:
        limitador.fallo(clave, ventana)
