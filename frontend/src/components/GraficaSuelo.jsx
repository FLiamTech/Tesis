import { Area, AreaChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatearDuracion, formatearHora, formatoEje } from '../utils.js'
import { Leyenda } from './ui.jsx'

function TooltipSuelo({ active, payload, clave, claveBomba }) {
  if (!active || !payload?.length) return null
  const punto = payload[0].payload
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs shadow-lg">
      <div className="font-mono text-slate-400">{formatearHora(punto.t)}</div>
      <div className="mt-1 text-sm font-semibold text-sky-300">Suelo: {punto[clave]?.toFixed(1) ?? '--'}%</div>
      {punto[claveBomba] && <div className="text-sky-400">Regando</div>}
    </div>
  )
}

// Humedad del suelo con la franja ideal en verde y los momentos de riego en azul
export default function GraficaSuelo({ historial, tramos, clave, claveBomba, min, max }) {
  if (historial.length < 2) {
    return <p className="py-10 text-center text-sm text-slate-500">Aún no hay suficientes lecturas para dibujar la gráfica.</p>
  }

  const duracion = historial[historial.length - 1].t - historial[0].t
  const regados = tramos.filter((riego) => riego.fin > riego.inicio)

  return (
    <div>
      <p className="mb-2 text-xs text-slate-500">Últimos {formatearDuracion(duracion)}</p>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={historial} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <defs>
              <linearGradient id={`gradSuelo_${clave}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              tickFormatter={formatoEje(duracion)}
              minTickGap={32}
              stroke="#94a3b8"
              fontSize={11}
            />
            <YAxis domain={[0, 100]} unit="%" stroke="#94a3b8" fontSize={11} />
            <ReferenceArea y1={min} y2={max} fill="#10b981" fillOpacity={0.14} />
            {regados.map((riego) => (
              <ReferenceArea key={riego.inicio} x1={riego.inicio} x2={riego.fin} fill="#38bdf8" fillOpacity={0.2} />
            ))}
            <Tooltip content={<TooltipSuelo clave={clave} claveBomba={claveBomba} />} />
            <Area
              type="monotone"
              dataKey={clave}
              stroke="#38bdf8"
              strokeWidth={2.5}
              fill={`url(#gradSuelo_${clave})`}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-400">
        <Leyenda clase="bg-emerald-500/40">
          Franja ideal ({min}–{max}%)
        </Leyenda>
        <Leyenda clase="bg-sky-400/40">Riego activo</Leyenda>
        <Leyenda clase="bg-sky-400">Humedad del suelo</Leyenda>
      </ul>
    </div>
  )
}
