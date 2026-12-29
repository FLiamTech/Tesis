import { useCallback, useEffect, useState } from 'react'
import { fetchAutenticado } from '../api.js'
import { INTERVALO_REFRESCO_MS } from '../constantes.js'

// Devuelve los datos o null si falla; no toca el estado de React
async function pedirCalidad() {
  try {
    const res = await fetchAutenticado('/api/calidad')
    return res.ok ? await res.json() : null
  } catch (err) {
    console.error('Error cargando calidad del agua y del sustrato:', err)
    return null
  }
}

// TDS (bajo demanda) y diagnóstico del sustrato: valores que la placa envía solo de vez en cuando
export default function useCalidad() {
  const [calidad, setCalidad] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    let activo = true
    const cargar = () =>
      pedirCalidad().then((datos) => {
        if (activo && datos) setCalidad(datos)
      })
    cargar()
    const intervalo = setInterval(cargar, INTERVALO_REFRESCO_MS)
    return () => {
      activo = false
      clearInterval(intervalo)
    }
  }, [])

  // "Medir ahora": el servidor sube un contador y la placa mide cuando lo ve (en unos 5 s)
  const solicitarTds = useCallback(async (tipo) => {
    setEnviando(true)
    setError(null)
    try {
      const res = await fetchAutenticado('/api/tds/solicitar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tipo }),
      })
      if (res.status === 409) setError('Ya hay una medición en curso.')
      else if (!res.ok && res.status !== 401) setError('No se pudo pedir la medición.')
      const datos = await pedirCalidad()
      if (datos) setCalidad(datos)
    } catch (err) {
      console.error('Error pidiendo la medición de TDS:', err)
      setError('No se pudo conectar con el servidor.')
    } finally {
      setEnviando(false)
    }
  }, [])

  // Para refrescar cuando otra parte de la página cambia algo que afecta a la calidad (p. ej. el factor del TDS)
  const recargar = useCallback(() => {
    pedirCalidad().then((datos) => {
      if (datos) setCalidad(datos)
    })
  }, [])

  return { calidad, enviando, error, solicitarTds, recargar }
}
