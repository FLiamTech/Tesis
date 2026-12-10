import { limitar } from '../utils.js'

// Piezas pequeñas que se repiten en todo el panel

export function Tarjeta({ titulo, icono: Icono, colorIcono = 'text-slate-400', className = '', children }) {
  return (
    <section className={`rounded-2xl border border-slate-800 bg-slate-900 p-5 ${className}`}>
      {titulo && (
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-slate-100">
          {Icono && <Icono className={`h-5 w-5 ${colorIcono}`} />}
          {titulo}
        </h2>
      )}
      {children}
    </section>
  )
}

const TONOS_ETIQUETA = {
  ok: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  alerta: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  peligro: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
  info: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
}

export function Etiqueta({ tono = 'ok', children }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONOS_ETIQUETA[tono]}`}
    >
      {children}
    </span>
  )
}

const TONOS_MARCADOR = {
  ok: 'bg-emerald-400',
  alerta: 'bg-amber-400',
  peligro: 'bg-rose-400',
  info: 'bg-sky-400',
}

// Barra con una franja ideal (verde), una franja de riesgo (roja) y un marcador con el valor actual
export function Pista({ valor, desde = 0, hasta = 100, ideal, riesgo, tono = 'ok', extremos, descripcion }) {
  const pct = (v) => limitar(((v - desde) / (hasta - desde)) * 100, 0, 100)
  const franja = (rango, clase) => (
    <div
      className={`absolute inset-y-0 rounded-full ${clase}`}
      style={{ left: `${pct(rango[0])}%`, width: `${pct(rango[1]) - pct(rango[0])}%` }}
    />
  )

  return (
    <div>
      <div className="relative h-2.5 rounded-full bg-slate-800" role="img" aria-label={descripcion}>
        {ideal && franja(ideal, 'bg-emerald-500/40')}
        {riesgo && franja(riesgo, 'bg-rose-500/40')}
        {valor != null && (
          <div
            className={`absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-slate-900 transition-[left] duration-700 ${TONOS_MARCADOR[tono]}`}
            style={{ left: `${pct(valor)}%` }}
          />
        )}
      </div>
      {extremos && (
        <div className="mt-1.5 flex justify-between text-[10px] uppercase tracking-wide text-slate-500">
          <span>{extremos[0]}</span>
          <span>{extremos[1]}</span>
        </div>
      )}
    </div>
  )
}

export function Leyenda({ clase, children }) {
  return (
    <li className="flex items-center gap-2">
      <span className={`h-2.5 w-4 rounded-sm ${clase}`} />
      {children}
    </li>
  )
}
