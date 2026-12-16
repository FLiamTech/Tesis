import { useEffect, useMemo, useState } from 'react'
import { fetchAutenticado } from '../api.js'
import { INTERVALO_REFRESCO_MS, LECTURAS_HISTORIAL, ZONAS } from '../constantes.js'
import { calcularTramos, normalizarLectura } from '../utils.js'

const CONFIG_INICIAL = {
  modo_operacion: 'AUTO',
  humedad_min_a: 40,
  humedad_max_a: 75,
  humedad_min_b: 65,
  humedad_max_b: 80,
  temp_ventilador: 26,
  bomba_a_manual: false,
  bomba_b_manual: false,
  ventilador_manual: null,
  suelo_seco_a: 2350,
  suelo_humedo_a: 1280,
  suelo_seco_b: 2100,
  suelo_humedo_b: 1220,
}

// Peticiones de lectura: devuelven datos (o null si falla) y no tocan el estado de React
async function pedirConfiguracion() {
  try {
    const res = await fetchAutenticado('/api/configuracion')
    if (!res.ok) return null
    const data = await res.json()
    const config = {}
    for (const clave of Object.keys(CONFIG_INICIAL)) config[clave] = data[clave] ?? CONFIG_INICIAL[clave]
    return config
  } catch (err) {
    console.error('Error cargando configuración:', err)
    return null
  }
}

// null = no hubo conexión; "ultima" o "historial" quedan undefined si el servidor no los entregó
async function pedirTelemetria() {
  try {
    const [resUltima, resHistorial] = await Promise.all([
      fetchAutenticado('/api/lecturas/ultima'),
      fetchAutenticado(`/api/lecturas/historial?limite=${LECTURAS_HISTORIAL}`),
    ])

    const ultima = resUltima.ok ? normalizarLectura(await resUltima.json()) : undefined
    const historial = resHistorial.ok ? (await resHistorial.json()).map(normalizarLectura) : undefined

    return { ultima, historial }
  } catch (err) {
    console.error('Error de conexión con la API:', err)
    return null
  }
}

// Todo lo que habla con el backend vive aquí; los componentes solo reciben datos y acciones.
export default function useInvernadero() {
  const [ultima, setUltima] = useState(null)
  const [historial, setHistorial] = useState([])
  const [conectado, setConectado] = useState(false)
  const [config, setConfig] = useState(CONFIG_INICIAL)
  const [guardando, setGuardando] = useState(false)
  const [mensaje, setMensaje] = useState(null) // { tipo: 'ok' | 'error', texto }
  const [ahora, setAhora] = useState(() => Date.now())

  useEffect(() => {
    let activo = true

    const refrescarTelemetria = () =>
      pedirTelemetria().then((telemetria) => {
        if (!activo) return
        if (!telemetria) {
          setConectado(false)
          return
        }
        if (telemetria.ultima) {
          setUltima(telemetria.ultima)
          setConectado(true)
        }
        if (telemetria.historial) setHistorial(telemetria.historial)
        setAhora(Date.now())
      })

    pedirConfiguracion().then((cargada) => {
      if (activo && cargada) setConfig(cargada)
    })
    refrescarTelemetria()
    const intervalo = setInterval(refrescarTelemetria, INTERVALO_REFRESCO_MS)

    return () => {
      activo = false
      clearInterval(intervalo)
    }
  }, [])

  // Tramos en que cada actuador estuvo encendido (para sombrear gráficas y listar riegos)
  const tramos = useMemo(
    () => ({
      a: calcularTramos(historial, 'bomba_a', 'humedad_a'),
      b: calcularTramos(historial, 'bomba_b', 'humedad_b'),
      ventilador: calcularTramos(historial, 'ventilador', 'temperatura'),
    }),
    [historial],
  )

  const mostrarMensaje = (tipo, texto) => {
    setMensaje({ tipo, texto })
    setTimeout(() => setMensaje(null), 3500)
  }

  const guardarConfiguracion = async (nueva = config) => {
    for (const zona of ZONAS) {
      if (Number(nueva[`humedad_min_${zona.id}`]) >= Number(nueva[`humedad_max_${zona.id}`])) {
        mostrarMensaje('error', `${zona.nombre}: la humedad mínima debe ser menor que la máxima.`)
        return
      }
    }

    setGuardando(true)
    try {
      const cuerpo = {
        modo_operacion: nueva.modo_operacion,
        temp_ventilador: Number(nueva.temp_ventilador),
        bomba_a_manual: Boolean(nueva.bomba_a_manual),
        bomba_b_manual: Boolean(nueva.bomba_b_manual),
        ventilador_manual: nueva.ventilador_manual ?? null,
      }
      for (const zona of ZONAS) {
        cuerpo[`humedad_min_${zona.id}`] = Number(nueva[`humedad_min_${zona.id}`])
        cuerpo[`humedad_max_${zona.id}`] = Number(nueva[`humedad_max_${zona.id}`])
      }

      const res = await fetchAutenticado('/api/configuracion', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      })

      if (res.ok) {
        setConfig(nueva)
        mostrarMensaje('ok', 'Configuración enviada al módulo.')
      } else if (res.status === 403) {
        mostrarMensaje('error', 'No tienes permiso sobre este dispositivo.')
      } else if (res.status !== 401) {
        // En 401 api.js cierra la sesión y App vuelve al login
        mostrarMensaje('error', 'El servidor rechazó la configuración.')
      }
    } catch (err) {
      console.error('Error guardando configuración:', err)
      mostrarMensaje('error', 'No se pudo conectar con el servidor.')
    } finally {
      setGuardando(false)
    }
  }

  // Cambiar de modo siempre deja las bombas apagadas: nada se enciende sin una orden explícita
  const cambiarModo = (modo) => {
    if (modo === config.modo_operacion) return
    guardarConfiguracion({ ...config, modo_operacion: modo, bomba_a_manual: false, bomba_b_manual: false })
  }

  // Enciende o apaga la bomba de una zona (cada una es independiente)
  const alternarBomba = (zonaId) => {
    const campo = `bomba_${zonaId}_manual`
    guardarConfiguracion({ ...config, modo_operacion: 'MANUAL', [campo]: !config[campo] })
  }

  const detenerBombas = () =>
    guardarConfiguracion({ ...config, bomba_a_manual: false, bomba_b_manual: false })

  // null = automático, true = forzar encendido, false = forzar apagado
  const fijarVentilador = (valor) => guardarConfiguracion({ ...config, ventilador_manual: valor })

  return {
    ultima,
    historial,
    tramos,
    conectado,
    config,
    setConfig,
    guardando,
    mensaje,
    ahora,
    guardarConfiguracion,
    cambiarModo,
    alternarBomba,
    detenerBombas,
    fijarVentilador,
  }
}
