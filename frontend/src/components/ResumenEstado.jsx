import { AlertTriangle, Bot, Clock, Droplets, Fan, Hand, Leaf, WifiOff } from 'lucide-react'
import { ZONAS } from '../constantes.js'
import { calcularAlertas, hace, parsearFecha } from '../utils.js'

const FONDOS = {
  ok: 'from-emerald-600 to-teal-700',
  alerta: 'from-amber-600 to-orange-700',
  sinDatos: 'from-slate-700 to-slate-800',
}

function Dato({ icono: Icono, children }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1">
      <Icono className="h-3.5 w-3.5" />
      {children}
    </span>
  )
}

function textoBombas(ultima) {
  if (!ultima) return 'Bombas sin datos'
  const activas = ZONAS.filter((zona) => ultima[`bomba_${zona.id}`]).map((zona) => zona.nombre)
  return activas.length ? `Regando ${activas.join(' y ')}` : 'Bombas en reposo'
}

// Tarjeta principal: responde en una frase "¿cómo está el invernadero ahora?"
export default function ResumenEstado({ ultima, config, conectado, ahora }) {
  const alertas = calcularAlertas(ultima, config)
  const tono = !ultima ? 'sinDatos' : alertas.length ? 'alerta' : 'ok'
  const esAuto = config.modo_operacion === 'AUTO'

  let Icono = Leaf
  let titulo = 'Todo en orden'
  let descripcion

  if (!ultima) {
    Icono = WifiOff
    titulo = 'Esperando datos del módulo'
    descripcion = conectado
      ? 'Todavía no hay lecturas. Enciende el módulo o el simulador.'
      : 'No hay conexión con el servidor.'
  } else {
    const suelos = ZONAS.map((zona) => {
      const valor = ultima[`humedad_${zona.id}`]
      return `${zona.variedad} ${valor != null ? valor.toFixed(0) : '--'} %`
    }).join(' · ')
    descripcion = `Suelo: ${suelos}. ${ultima.temperatura.toFixed(1)} °C y ${ultima.humedad_aire.toFixed(0)} % de humedad en el aire.`
    if (alertas.length) {
      Icono = AlertTriangle
      titulo = alertas.length === 1 ? 'Hay 1 punto de atención' : `Hay ${alertas.length} puntos de atención`
    }
  }

  return (
    <section className={`rounded-3xl bg-linear-to-br ${FONDOS[tono]} p-6 text-white shadow-lg`}>
      <div className="flex items-start gap-4">
        <div className="rounded-2xl bg-white/15 p-3">
          <Icono className="h-7 w-7" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold">{titulo}</h2>
          <p className="mt-1 text-sm text-white/85">{descripcion}</p>
          {alertas.length > 0 && (
            <ul className="mt-3 space-y-1.5 text-sm">
              {alertas.map((alerta) => (
                <li key={alerta} className="flex gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{alerta}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2 text-xs">
        <Dato icono={esAuto ? Bot : Hand}>{esAuto ? 'Riego automático' : 'Riego manual'}</Dato>
        <Dato icono={Droplets}>{textoBombas(ultima)}</Dato>
        {ultima && <Dato icono={Fan}>{ultima.ventilador ? 'Ventilador encendido' : 'Ventilador apagado'}</Dato>}
        {ultima && <Dato icono={Clock}>Lectura {hace(parsearFecha(ultima.timestamp).getTime(), ahora)}</Dato>}
      </div>
    </section>
  )
}
