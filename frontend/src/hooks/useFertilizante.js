import { useCallback, useEffect, useState } from 'react'
import { fetchAutenticado } from '../api.js'
import { INTERVALO_REFRESCO_MS } from '../constantes.js'

async function leerError(res, porDefecto) {
  const datos = await res.json().catch(() => ({}))
  if (typeof datos?.detail === 'string') return datos.detail
  if (Array.isArray(datos?.detail)) return datos.detail[0]?.msg || porDefecto
  return porDefecto
}

async function pedirGuia() {
  try {
    const res = await fetchAutenticado('/api/fertilizante/guia')
    return res.ok ? await res.json() : null
  } catch (err) {
    console.error('Error cargando la guía de fertilizante:', err)
    return null
  }
}

// Cuánto fertilizante poner en el tanque (dosis de la etiqueta x litros) y comprobación de la mezcla con la sonda.
// `alCambiar` avisa a quien muestra la calidad del agua para que recargue.
export default function useFertilizante(alCambiar) {
  const [guia, setGuia] = useState(null)
  const [ocupado, setOcupado] = useState(null)
  const [mensaje, setMensaje] = useState(null) // { tipo: 'ok' | 'error', texto }

  useEffect(() => {
    let activo = true
    const cargar = () =>
      pedirGuia().then((datos) => {
        if (activo && datos) setGuia(datos)
      })
    cargar()
    const intervalo = setInterval(cargar, INTERVALO_REFRESCO_MS * 2)
    return () => {
      activo = false
      clearInterval(intervalo)
    }
  }, [])

  const enviar = useCallback(
    async (clave, ruta, metodo, cuerpo, textoOk, textoError) => {
      setOcupado(clave)
      setMensaje(null)
      try {
        const res = await fetchAutenticado(ruta, {
          method: metodo,
          headers: { 'Content-Type': 'application/json' },
          body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        })
        if (!res.ok) {
          if (res.status !== 401) setMensaje({ tipo: 'error', texto: await leerError(res, textoError) })
          return false
        }
        const datos = await res.json()
        setMensaje({ tipo: 'ok', texto: textoOk(datos) })
        const nueva = await pedirGuia()
        if (nueva) setGuia(nueva)
        if (alCambiar) alCambiar()
        return true
      } catch (err) {
        console.error('Error en fertilizante:', err)
        setMensaje({ tipo: 'error', texto: 'No se pudo conectar con el servidor.' })
        return false
      } finally {
        setOcupado(null)
      }
    },
    [alCambiar],
  )

  const guardarParametros = useCallback(
    (p) =>
      enviar('parametros', '/api/fertilizante', 'PUT', p, () => 'Parámetros guardados.', 'No se pudieron guardar los parámetros.'),
    [enviar],
  )
  const aprenderProducto = useCallback(
    (gramos) =>
      enviar(
        'aprender',
        '/api/fertilizante/aprender',
        'POST',
        { gramos },
        (d) => `Producto aprendido: la EC sube ${d.fert_us_por_g_l} µS/cm por cada g/L.`,
        'No se pudo calcular el producto.',
      ),
    [enviar],
  )

  return { guia, ocupado, mensaje, guardarParametros, aprenderProducto }
}
