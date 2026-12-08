export const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'

const CLAVE_SESION = 'sesion_invernadero'

export function guardarSesion(sesion) {
  localStorage.setItem(CLAVE_SESION, JSON.stringify(sesion))
}

export function leerSesion() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_SESION))
  } catch {
    return null
  }
}

export function cerrarSesion() {
  localStorage.removeItem(CLAVE_SESION)
}

// Igual que fetch, pero con el token y con cierre automático ante 401
export async function fetchAutenticado(ruta, opciones = {}) {
  const sesion = leerSesion()
  const cabeceras = { ...(opciones.headers || {}) }
  if (sesion?.token) {
    cabeceras.Authorization = `Bearer ${sesion.token}`
  }

  const res = await fetch(`${API_URL}${ruta}`, { ...opciones, headers: cabeceras })

  if (res.status === 401) {
    cerrarSesion()
    window.dispatchEvent(new Event('sesion-expirada'))
  }
  return res
}