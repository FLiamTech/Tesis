import { AlertTriangle, Droplets, Flower2, Hand, Power } from 'lucide-react'
import { TANQUE, ZONAS } from '../constantes.js'
import { formatearDuracion, formatearHoraCorta, umbrales } from '../utils.js'
import { Tarjeta } from './ui.jsx'

function TarjetaBomba({ zona, ultima, config, tanqueVacio, guardando, onAlternar }) {
  const ordenada = Boolean(config[`bomba_${zona.id}_manual`])
  const funcionando = Boolean(ultima?.[`bomba_${zona.id}`]) && ultima?.modo === 'MANUAL'
  const humedad = ultima?.[`humedad_${zona.id}`]
  const { min, max } = umbrales(config, zona.id)
  const colorFlor = zona.variedad === 'Freedom' ? 'text-rose-500' : 'text-stone-100'

  // La orden ya se guardó, pero el módulo la confirma en su siguiente lectura
  let estado = 'Bomba en reposo.'
  if (ordenada) {
    estado = funcionando
      ? `Regando ${zona.variedad} ahora mismo.`
      : tanqueVacio
        ? 'Orden enviada, pero el tanque está vacío: el módulo no arrancará la bomba.'
        : 'Orden enviada. Esperando confirmación del módulo…'
  }

  return (
    <div
      className={`flex flex-col rounded-2xl border p-4 ${
        funcionando ? 'border-sky-400 bg-sky-500/10' : ordenada ? 'border-amber-400 bg-amber-500/10' : 'border-slate-800 bg-slate-950'
      }`}
    >
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-800">
          <Flower2 className={`h-7 w-7 ${colorFlor}`} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-100">
            {zona.nombre} · {zona.variedad}
          </p>
          <p className="text-xs text-slate-400">
            {zona.descripcion} · {zona.plantas} plantas · Bomba {zona.id.toUpperCase()}
          </p>
        </div>
        {funcionando && <Droplets className="h-5 w-5 shrink-0 animate-pulse text-sky-300" />}
      </div>

      <p className="mt-3 text-sm text-slate-300">
        Suelo ahora: <strong className="text-sky-300">{humedad != null ? `${humedad.toFixed(0)}%` : '--'}</strong>
        <span className="text-slate-500">
          {' '}
          (ideal {min}–{max}%)
        </span>
      </p>
      <p className="mt-1 min-h-10 text-sm font-medium text-slate-200" aria-live="polite">
        {estado}
      </p>

      {ordenada ? (
        <button
          type="button"
          onClick={() => onAlternar(zona.id)}
          disabled={guardando}
          className="mt-3 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
        >
          <Power className="h-4 w-4" />
          Detener {zona.nombre}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onAlternar(zona.id)}
          disabled={guardando || tanqueVacio}
          className="mt-3 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
        >
          <Droplets className="h-4 w-4" />
          {tanqueVacio ? 'Tanque vacío' : `Regar ${zona.nombre}`}
        </button>
      )}
    </div>
  )
}

function RiegosRecientes({ tramos, ahora }) {
  const lista = ZONAS.flatMap((zona) =>
    tramos[zona.id].filter((t) => t.modo === 'MANUAL').map((t) => ({ ...t, zona })),
  )
    .sort((x, y) => y.inicio - x.inicio)
    .slice(0, 6)

  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-100">Riegos manuales recientes</h3>
      {lista.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Todavía no hay riegos manuales en los últimos minutos.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {lista.map((riego) => {
            const fin = riego.enCurso ? ahora : riego.fin
            return (
              <li key={`${riego.zona.id}-${riego.inicio}`} className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-100">
                    {riego.zona.nombre} · {riego.zona.variedad}
                  </span>
                  <span className="font-mono text-xs text-slate-400">{formatearHoraCorta(riego.inicio)}</span>
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  {riego.enCurso ? 'En curso · ' : ''}
                  {formatearDuracion(fin - riego.inicio)} · suelo {riego.valorInicio?.toFixed(0)}% →{' '}
                  {riego.valorFin?.toFixed(0)}%
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default function PanelManual({ ultima, tramos, config, ahora, guardando, onAlternar, onDetenerTodas }) {
  const tanqueVacio = ultima?.nivel_tanque != null && ultima.nivel_tanque <= TANQUE.critico
  const hayOrden = ZONAS.some((zona) => config[`bomba_${zona.id}_manual`])

  return (
    <Tarjeta titulo="Riego manual" icono={Hand} colorIcono="text-amber-400">
      <div className="lg:grid lg:grid-cols-5 lg:gap-8">
        <div className="lg:col-span-3">
          <p className="text-sm text-slate-400">
            Cada zona tiene su propia bomba: enciende la que necesites. Pueden funcionar las dos a la vez.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {ZONAS.map((zona) => (
              <TarjetaBomba
                key={zona.id}
                zona={zona}
                ultima={ultima}
                config={config}
                tanqueVacio={tanqueVacio}
                guardando={guardando}
                onAlternar={onAlternar}
              />
            ))}
          </div>

          {hayOrden && (
            <button
              type="button"
              onClick={onDetenerTodas}
              disabled={guardando}
              className="mt-3 w-full cursor-pointer rounded-xl border border-rose-500/40 py-2.5 text-sm font-semibold text-rose-300 transition hover:bg-rose-500/10 disabled:opacity-50"
            >
              Detener todas las bombas
            </button>
          )}

          <div className="mt-4 flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>En modo manual el módulo no riega por su cuenta. Recuerda detener las bombas al terminar.</span>
          </div>
        </div>

        <div className="mt-8 border-t border-slate-800 pt-6 lg:col-span-2 lg:mt-0 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <RiegosRecientes tramos={tramos} ahora={ahora} />
        </div>
      </div>
    </Tarjeta>
  )
}
