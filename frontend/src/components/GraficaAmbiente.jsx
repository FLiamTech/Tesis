import { Sun, Thermometer, Wind } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { RANGO_TEMPERATURA, UMBRAL_HONGOS } from '../constantes.js'
import { formatearHora, formatoEje } from '../utils.js'
import { Tarjeta } from './ui.jsx'

function TooltipMedida({ active, payload, clave, nombre, unidad, color }) {
  if (!active || !payload?.length) return null
  const punto = payload[0].payload
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs shadow-lg">
      <div className="font-mono text-slate-400">{formatearHora(punto.t)}</div>
      <div className="mt-1 text-sm font-semibold" style={{ color }}>
        {nombre}: {punto[clave].toFixed(1)}
        {unidad}
      </div>
    </div>
  )
}

function MiniGrafica({ titulo, icono, colorIcono, datos, clave, nombre, unidad, color, dominio, zona, leyendaZona, bandas = [], leyendaBandas }) {
  const formato = formatoEje(datos[datos.length - 1].t - datos[0].t)

  return (
    <Tarjeta titulo={titulo} icono={icono} colorIcono={colorIcono}>
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={datos} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <defs>
              <linearGradient id={`grad_${clave}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={color} stopOpacity={0.3} />
                <stop offset="95%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              tickFormatter={formato}
              minTickGap={32}
              stroke="#94a3b8"
              fontSize={11}
            />
            <YAxis domain={dominio} unit={unidad.trim()} stroke="#94a3b8" fontSize={11} allowDecimals={false} />
            {zona && <ReferenceArea y1={zona.desde} y2={zona.hasta} fill={zona.color} fillOpacity={0.15} />}
            {bandas.map((b) => (
              <ReferenceArea key={b.inicio} x1={b.inicio} x2={b.fin} fill="#38bdf8" fillOpacity={0.18} />
            ))}
            <Tooltip content={<TooltipMedida clave={clave} nombre={nombre} unidad={unidad} color={color} />} />
            <Area
              type="monotone"
              dataKey={clave}
              stroke={color}
              strokeWidth={2.5}
              fill={`url(#grad_${clave})`}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-400">
        {zona && (
          <li className="flex items-center gap-2">
            <span className="h-2.5 w-4 rounded-sm" style={{ backgroundColor: zona.color, opacity: 0.5 }} />
            {leyendaZona}
          </li>
        )}
        {leyendaBandas && (
          <li className="flex items-center gap-2">
            <span className="h-2.5 w-4 rounded-sm bg-sky-400/40" />
            {leyendaBandas}
          </li>
        )}
      </ul>
    </Tarjeta>
  )
}

// Tres gráficas pequeñas con su zona sombreada: verde = ideal, roja = riesgo
export default function GraficaAmbiente({ historial, tramosVentilador = [] }) {
  if (historial.length < 2) return null

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
      <MiniGrafica
        titulo="Temperatura del invernadero"
        icono={Thermometer}
        colorIcono="text-orange-400"
        datos={historial}
        clave="temperatura"
        nombre="Temperatura"
        unidad=" °C"
        color="#fb923c"
        dominio={[
          (min) => Math.floor(Math.min(min, RANGO_TEMPERATURA.min - 2)),
          (max) => Math.ceil(Math.max(max, RANGO_TEMPERATURA.max + 2)),
        ]}
        zona={{ desde: RANGO_TEMPERATURA.min, hasta: RANGO_TEMPERATURA.max, color: '#10b981' }}
        leyendaZona={`Rango ideal (${RANGO_TEMPERATURA.min}–${RANGO_TEMPERATURA.max} °C)`}
        bandas={tramosVentilador.filter((t) => t.fin > t.inicio)}
        leyendaBandas="Ventilador encendido"
      />
      <MiniGrafica
        titulo="Humedad del aire"
        icono={Wind}
        colorIcono="text-teal-400"
        datos={historial}
        clave="humedad_aire"
        nombre="Humedad del aire"
        unidad="%"
        color="#2dd4bf"
        dominio={[(min) => Math.max(0, Math.floor((Math.min(min, 70) - 5) / 10) * 10), 100]}
        zona={{ desde: UMBRAL_HONGOS, hasta: 100, color: '#f43f5e' }}
        leyendaZona={`Zona de riesgo de hongos (más de ${UMBRAL_HONGOS}%)`}
      />
      {historial.some((p) => p.luz != null) && (
        <MiniGrafica
          titulo="Luz del invernadero"
          icono={Sun}
          colorIcono="text-amber-400"
          datos={historial.filter((p) => p.luz != null)}
          clave="luz"
          nombre="Luz"
          unidad="%"
          color="#fbbf24"
          dominio={[0, 100]}
          leyendaBandas={null}
        />
      )}
    </div>
  )
}
