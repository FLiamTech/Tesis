import { useEffect, useState } from 'react'
import { fetchAutenticado } from '../api.js'
import { INTERVALO_REFRESCO_MS } from '../constantes.js'

const OFFSET_MIN = -new Date().getTimezoneOffset()

// Balance hídrico del día: lo que pide la fórmula, lo regado hoy y ayer, y el déficit pendiente.
// Se pide con la hora local de quien mira la página para que "hoy" empiece a la medianoche de su zona.
async function pedirResumen() {
  try {
    const res = await fetchAutenticado(`/api/riego/resumen?offset_min=${OFFSET_MIN}`)
    return res.ok ? await res.json() : null
  } catch (err) {
    console.error('Error cargando el balance de riego:', err)
    return null
  }
}

export default function useRiego() {
  const [riego, setRiego] = useState(null)

  useEffect(() => {
    let activo = true
    const cargar = () =>
      pedirResumen().then((datos) => {
        if (activo && datos) setRiego(datos)
      })
    cargar()
    // El balance cambia despacio (los litros llegan cuando riega): basta con refrescar cada pocos segundos
    const intervalo = setInterval(cargar, INTERVALO_REFRESCO_MS * 3)
    return () => {
      activo = false
      clearInterval(intervalo)
    }
  }, [])

  return riego
}
