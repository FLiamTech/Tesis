import { useCallback, useState } from 'react'
import { fetchAutenticado } from '../api.js'

// Texto de error del backend (detail) o uno genérico
async function leerError(res, porDefecto) {
  const datos = await res.json().catch(() => ({}))
  if (typeof datos?.detail === 'string') return datos.detail
  if (Array.isArray(datos?.detail)) return datos.detail[0]?.msg || porDefecto
  return porDefecto
}

// Calibración de los sensores de suelo: el servidor toma la lectura cruda reciente de la placa y la guarda
// como punto seco o húmedo; la placa lo recoge en su siguiente consulta de configuración (~5 s).
export default function useCalibracion(setConfig) {
  const [ocupado, setOcupado] = useState(null) // p. ej. "a-seco"
  const [mensajes, setMensajes] = useState({}) // por zona: { tipo: 'ok' | 'error', texto }

  const publicar = (zona, tipo, texto) => setMensajes((actual) => ({ ...actual, [zona]: { tipo, texto } }))

  const llamar = useCallback(
    async (zona, clave, ruta, cuerpo, textoOk, textoError) => {
      setOcupado(clave)
      setMensajes((actual) => ({ ...actual, [zona]: null }))
      try {
        const res = await fetchAutenticado(ruta, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cuerpo),
        })
        if (!res.ok) {
          if (res.status !== 401) publicar(zona, 'error', await leerError(res, textoError))
          return
        }
        const datos = await res.json()
        setConfig((actual) => ({ ...actual, ...datos.calibracion }))
        publicar(zona, 'ok', textoOk(datos))
      } catch (err) {
        console.error('Error en la calibración:', err)
        publicar(zona, 'error', 'No se pudo conectar con el servidor.')
      } finally {
        setOcupado(null)
      }
    },
    [setConfig],
  )

  const capturar = useCallback(
    (zona, punto) =>
      llamar(
        zona,
        `${zona}-${punto}`,
        '/api/calibracion/capturar',
        { zona, punto },
        (d) => `Punto ${punto === 'seco' ? 'seco' : 'húmedo'} fijado en ${d.valor} (promedio de ${d.muestras} lecturas).`,
        'No se pudo fijar el punto.',
      ),
    [llamar],
  )

  const restablecer = useCallback(
    (zona) =>
      llamar(zona, `${zona}-fabrica`, '/api/calibracion/restablecer', { zona }, () => 'Valores de fábrica restablecidos.', 'No se pudo restablecer.'),
    [llamar],
  )

  return { ocupado, mensajes, capturar, restablecer }
}
