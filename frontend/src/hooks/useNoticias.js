import { useEffect, useState } from 'react'
import { fetchAutenticado } from '../api.js'

async function pedir(forzar) {
  try {
    const res = await fetchAutenticado(`/api/noticias${forzar ? '?forzar=true' : ''}`)
    return res.ok ? await res.json() : null
  } catch (err) {
    console.error('Error cargando noticias:', err)
    return null
  }
}

// Noticias de rosas: se piden al abrir la pestaña; el backend las renueva solo cuando tienen más de 12 h
export default function useNoticias() {
  const [datos, setDatos] = useState(null) // null = cargando
  const [error, setError] = useState(false)
  const [renovando, setRenovando] = useState(false)
  const [ahora, setAhora] = useState(() => Date.now())

  useEffect(() => {
    let activo = true
    pedir(false).then((data) => {
      if (!activo) return
      setDatos(data)
      setError(data === null)
      setAhora(Date.now())
    })
    return () => {
      activo = false
    }
  }, [])

  const renovar = async () => {
    setRenovando(true)
    const data = await pedir(true)
    if (data) {
      setDatos(data)
      setError(false)
      setAhora(Date.now())
    }
    setRenovando(false)
  }

  return { datos, error, renovando, renovar, ahora }
}
