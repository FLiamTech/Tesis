import { useEffect, useState } from 'react'
import { fetchAutenticado } from '../api.js'

// Minutos de diferencia entre la hora local y UTC (Ecuador = -300). El backend lo usa para cortar los días.
const OFFSET_MIN = -new Date().getTimezoneOffset()

export const aClaveMes = (fecha) => `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`
export const aClaveDia = (fecha) => `${aClaveMes(fecha)}-${String(fecha.getDate()).padStart(2, '0')}`

async function pedir(ruta) {
  try {
    const res = await fetchAutenticado(`${ruta}${ruta.includes('?') ? '&' : '?'}offset_min=${OFFSET_MIN}`)
    return res.ok ? await res.json() : null
  } catch (err) {
    console.error('Error cargando historial:', err)
    return null
  }
}

// Mes visible, día elegido, resumen del mes, detalle del día y guardado del registro manual
export default function useHistorial() {
  const [mes, setMes] = useState(() => aClaveMes(new Date()))
  const [dia, setDia] = useState(() => aClaveDia(new Date()))
  const [version, setVersion] = useState(0) // sube al guardar para volver a pedir los datos
  const [datosMes, setDatosMes] = useState(null) // { mes, version, dias } | { mes, version, error }
  const [datosDia, setDatosDia] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [mensaje, setMensaje] = useState(null)

  useEffect(() => {
    let activo = true
    pedir(`/api/historial/mes?mes=${mes}`).then((data) => {
      if (activo) setDatosMes({ mes, version, dias: data?.dias ?? null })
    })
    return () => {
      activo = false
    }
  }, [mes, version])

  useEffect(() => {
    let activo = true
    pedir(`/api/historial/dia?fecha=${dia}`).then((data) => {
      if (activo) setDatosDia({ dia, version, detalle: data })
    })
    return () => {
      activo = false
    }
  }, [dia, version])

  const cargandoMes = datosMes?.mes !== mes
  const cargandoDia = datosDia?.dia !== dia

  const guardarRegistro = async (fecha, registro) => {
    setGuardando(true)
    try {
      const res = await fetchAutenticado(`/api/historial/dia/${fecha}?offset_min=${OFFSET_MIN}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(registro),
      })
      if (res.ok) {
        setVersion((v) => v + 1)
        setMensaje({ tipo: 'ok', texto: 'Registro guardado.' })
      } else if (res.status !== 401) {
        setMensaje({ tipo: 'error', texto: 'No se pudo guardar el registro.' })
      }
    } catch (err) {
      console.error('Error guardando registro:', err)
      setMensaje({ tipo: 'error', texto: 'No se pudo conectar con el servidor.' })
    } finally {
      setGuardando(false)
      setTimeout(() => setMensaje(null), 3500)
    }
  }

  return {
    mes,
    setMes,
    dia,
    setDia,
    dias: cargandoMes ? null : datosMes.dias,
    errorMes: !cargandoMes && datosMes.dias === null,
    detalle: cargandoDia ? null : datosDia.detalle,
    errorDia: !cargandoDia && datosDia.detalle === null,
    guardando,
    mensaje,
    guardarRegistro,
  }
}
