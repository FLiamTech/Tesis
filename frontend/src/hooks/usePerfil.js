import { useEffect, useState } from 'react'
import { fetchAutenticado, guardarSesion, leerSesion } from '../api.js'

const OFFSET_MIN = -new Date().getTimezoneOffset()

async function pedirPerfil() {
  try {
    const res = await fetchAutenticado('/api/perfil')
    return res.ok ? await res.json() : null
  } catch (err) {
    console.error('Error cargando el perfil:', err)
    return null
  }
}

function claveHoy() {
  const f = new Date()
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}

async function pedirResumenHoy() {
  try {
    const res = await fetchAutenticado(`/api/historial/dia?fecha=${claveHoy()}&offset_min=${OFFSET_MIN}`)
    return res.ok ? (await res.json()).resumen : null
  } catch (err) {
    console.error('Error cargando el resumen de hoy:', err)
    return null
  }
}

// Texto de error que manda FastAPI ("detail" puede ser texto o una lista de validaciones)
async function leerError(res, porDefecto) {
  try {
    const cuerpo = await res.json()
    return typeof cuerpo.detail === 'string' ? cuerpo.detail : porDefecto
  } catch {
    return porDefecto
  }
}

// Datos de la cuenta, cambio de nombre y contraseña, y resumen del día
export default function usePerfil(onNombreCambiado) {
  const [perfil, setPerfil] = useState(null)
  const [resumenHoy, setResumenHoy] = useState(undefined) // undefined = cargando, null = error
  const [errorCarga, setErrorCarga] = useState(false)

  useEffect(() => {
    let activo = true
    pedirPerfil().then((data) => {
      if (!activo) return
      setPerfil(data)
      setErrorCarga(data === null)
    })
    pedirResumenHoy().then((resumen) => {
      if (activo) setResumenHoy(resumen)
    })
    return () => {
      activo = false
    }
  }, [])

  // Cada acción devuelve { ok, texto } para que el formulario muestre el resultado
  const guardarNombre = async (nombre) => {
    try {
      const res = await fetchAutenticado('/api/perfil', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre }),
      })
      if (!res.ok) return { ok: false, texto: await leerError(res, 'No se pudo guardar el nombre.') }
      const { nombre: guardado } = await res.json()
      setPerfil((actual) => (actual ? { ...actual, nombre: guardado } : actual))
      onNombreCambiado(guardado)
      return { ok: true, texto: 'Nombre actualizado.' }
    } catch {
      return { ok: false, texto: 'No se pudo conectar con el servidor.' }
    }
  }

  const cambiarPassword = async (actual, nueva) => {
    try {
      const res = await fetchAutenticado('/api/auth/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actual, nueva }),
      })
      if (!res.ok) return { ok: false, texto: await leerError(res, 'No se pudo cambiar la contraseña.') }
      // El servidor cierra las demás sesiones y entrega un token nuevo para esta
      const { token } = await res.json().catch(() => ({}))
      const sesion = leerSesion()
      if (token && sesion) guardarSesion({ ...sesion, token })
      return { ok: true, texto: 'Contraseña actualizada. Se cerraron tus otras sesiones.' }
    } catch {
      return { ok: false, texto: 'No se pudo conectar con el servidor.' }
    }
  }

  return { perfil, resumenHoy, errorCarga, guardarNombre, cambiarPassword }
}
