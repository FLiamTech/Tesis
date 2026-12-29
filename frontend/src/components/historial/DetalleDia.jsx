import { AlertTriangle, CheckCircle2, Cloud, Droplets, Fan, FlaskConical, Sprout, Thermometer, Waves, Wind } from 'lucide-react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CO2, PH_ROSAS, RANGO_TEMP_SUELO, RANGO_TEMPERATURA, UMBRAL_HONGOS } from '../../constantes.js'
import { formatearDuracion, formatearHora, formatoEje } from '../../utils.js'
import { Tarjeta } from '../ui.jsx'

function Dato({ icono: Icono, color, titulo, valor, detalle }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3">
      <div className="flex items-center justify-between text-xs text-slate-400">
        {titulo}
        <Icono className={`h-4 w-4 ${color}`} />
      </div>
      <p className="mt-1 text-lg font-bold text-slate-100">{valor}</p>
      <p className="text-xs text-slate-500">{detalle}</p>
    </div>
  )
}

const minutos = (m) => formatearDuracion(Math.round(m * 60) * 1000)
const numero = (v, sufijo = '') => (v == null ? '--' : `${v}${sufijo}`)

function TooltipSerie({ active, payload, lineas }) {
  if (!active || !payload?.length) return null
  const punto = payload[0].payload
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs shadow-lg">
      <div className="font-mono text-slate-400">{formatearHora(punto.t)}</div>
      {lineas.map((l) => (
        <div key={l.clave} className="mt-0.5 font-semibold" style={{ color: l.color }}>
          {l.nombre}: {punto[l.clave] != null ? punto[l.clave].toFixed(1) : '--'}
          {l.unidad}
        </div>
      ))}
    </div>
  )
}

function GraficaDia({ titulo, serie, lineas, dominio, unidad, franja, riesgo }) {
  const duracion = serie[serie.length - 1].t - serie[0].t
  return (
    <div>
      <h4 className="mb-1 text-sm font-semibold text-slate-100">{titulo}</h4>
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={serie} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              tickFormatter={formatoEje(duracion)}
              minTickGap={40}
              stroke="#94a3b8"
              fontSize={11}
            />
            <YAxis domain={dominio} unit={unidad} stroke="#94a3b8" fontSize={11} allowDecimals={false} />
            {franja && <ReferenceArea y1={franja[0]} y2={franja[1]} fill="#10b981" fillOpacity={0.14} ifOverflow="hidden" />}
            {riesgo && <ReferenceArea y1={riesgo[0]} y2={riesgo[1]} fill="#f43f5e" fillOpacity={0.15} ifOverflow="hidden" />}
            <Tooltip content={<TooltipSerie lineas={lineas} />} />
            {lineas.map((l) => (
              <Line
                key={l.clave}
                type="monotone"
                dataKey={l.clave}
                stroke={l.color}
                strokeWidth={2.2}
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-1 flex flex-wrap gap-x-4 text-xs text-slate-400">
        {lineas.map((l) => (
          <li key={l.clave} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded" style={{ backgroundColor: l.color }} />
            {l.nombre}
          </li>
        ))}
      </ul>
    </div>
  )
}

// Resumen automático del día: lo que midieron los sensores
export default function DetalleDia({ fecha, detalle }) {
  const [anio, mes, dia] = fecha.split('-').map(Number)
  const texto = new Date(anio, mes - 1, dia).toLocaleDateString('es-EC', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  const titulo = texto.charAt(0).toUpperCase() + texto.slice(1)
  const { resumen, serie } = detalle
  const hayDatos = resumen.lecturas > 0
  const hayCo2 = serie.some((p) => p.co2 != null)
  const haySuelo = serie.some((p) => p.tsuelo_a != null || p.tsuelo_b != null)

  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold text-slate-100">{titulo}</h2>

      {!hayDatos ? (
        <p className="mt-3 text-sm text-slate-400">
          El módulo no envió lecturas este día. Aun así puedes dejar tus observaciones abajo.
        </p>
      ) : (
        <>
          <div
            className={`mt-3 flex gap-2 rounded-xl border p-3 text-sm ${
              resumen.atenciones.length
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {resumen.atenciones.length ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{resumen.atenciones.length ? resumen.atenciones.join(' · ') : 'Todo estuvo dentro de lo normal.'}</span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Dato
              icono={Thermometer}
              color="text-orange-400"
              titulo="Temperatura"
              valor={`${numero(resumen.temp_min)}–${numero(resumen.temp_max, ' °C')}`}
              detalle={`Promedio ${numero(resumen.temp_prom, ' °C')}`}
            />
            <Dato
              icono={Wind}
              color="text-teal-400"
              titulo="Humedad del aire"
              valor={numero(resumen.hr_prom, ' %')}
              detalle={`Máx. ${numero(resumen.hr_max, ' %')} · ${minutos(resumen.hr_alta_min)} sobre 80 %`}
            />
            <Dato
              icono={Waves}
              color="text-cyan-400"
              titulo="Tanque (mínimo)"
              valor={numero(resumen.tanque_min != null ? Math.round(resumen.tanque_min) : null, ' %')}
              detalle="Nivel más bajo del día"
            />
            <Dato
              icono={Droplets}
              color="text-sky-400"
              titulo="Riego Zona A · Freedom"
              valor={minutos(resumen.riego_a_min)}
              detalle={resumen.riego_litros_a != null ? `${resumen.riego_litros_a.toFixed(2)} L regados` : 'Bomba A encendida'}
            />
            <Dato
              icono={Droplets}
              color="text-sky-400"
              titulo="Riego Zona B · Mondial"
              valor={minutos(resumen.riego_b_min)}
              detalle={resumen.riego_litros_b != null ? `${resumen.riego_litros_b.toFixed(2)} L regados` : 'Bomba B encendida'}
            />
            <Dato
              icono={Fan}
              color="text-sky-400"
              titulo="Ventilador"
              valor={minutos(resumen.ventilador_min)}
              detalle="Tiempo encendido"
            />
            {resumen.co2_prom != null && (
              <Dato
                icono={Cloud}
                color="text-violet-400"
                titulo="CO₂ equivalente (aprox.)"
                valor={numero(resumen.co2_prom, ' ppm')}
                detalle={`Máx. ${numero(resumen.co2_max, ' ppm')} · ${minutos(resumen.co2_alto_min)} sobre ${CO2.alto}`}
              />
            )}
            {resumen.ph_prom != null && (
              <Dato
                icono={FlaskConical}
                color="text-fuchsia-300"
                titulo="pH del suelo"
                valor={`Prom. ${resumen.ph_prom.toFixed(1)}`}
                detalle={`Mín. ${resumen.ph_min.toFixed(1)} · Máx. ${resumen.ph_max.toFixed(1)} · ${minutos(resumen.ph_fuera_min)} fuera de ${PH_ROSAS.min}–${PH_ROSAS.max}`}
              />
            )}
            {(resumen.temp_suelo_a_prom != null || resumen.temp_suelo_b_prom != null) && (
              <Dato
                icono={Sprout}
                color="text-lime-400"
                titulo="Temperatura de raíz"
                valor={`A ${numero(resumen.temp_suelo_a_prom, ' °C')} · B ${numero(resumen.temp_suelo_b_prom, ' °C')}`}
                detalle="Promedio del día por zona"
              />
            )}
          </div>

          {serie.length > 1 && (
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
              <GraficaDia
                titulo="Temperatura"
                serie={serie}
                unidad=" °C"
                dominio={[
                  (min) => Math.floor(Math.min(min, RANGO_TEMPERATURA.min) - 1),
                  (max) => Math.ceil(Math.max(max, RANGO_TEMPERATURA.max) + 1),
                ]}
                franja={[RANGO_TEMPERATURA.min, RANGO_TEMPERATURA.max]}
                lineas={[{ clave: 'temperatura', nombre: 'Temperatura (rango ideal sombreado)', unidad: ' °C', color: '#fb923c' }]}
              />
              <GraficaDia
                titulo="Humedad del aire"
                serie={serie}
                unidad="%"
                dominio={[(min) => Math.max(0, Math.floor((Math.min(min, 70) - 5) / 10) * 10), 100]}
                franja={null}
                riesgo={[UMBRAL_HONGOS, 100]}
                lineas={[{ clave: 'humedad_aire', nombre: 'Humedad del aire (riesgo de hongos sombreado)', unidad: ' %', color: '#2dd4bf' }]}
              />
              <GraficaDia
                titulo="Humedad del suelo por zona"
                serie={serie}
                unidad="%"
                dominio={[0, 100]}
                lineas={[
                  { clave: 'humedad_a', nombre: 'Zona A · Freedom', unidad: ' %', color: '#fb7185' },
                  { clave: 'humedad_b', nombre: 'Zona B · Mondial', unidad: ' %', color: '#e7e5e4' },
                ]}
              />
              {haySuelo && (
                <GraficaDia
                  titulo="Temperatura de raíz por zona"
                  serie={serie}
                  unidad=" °C"
                  dominio={[
                    (min) => Math.floor(Math.min(min, RANGO_TEMP_SUELO.min) - 1),
                    (max) => Math.ceil(Math.max(max, RANGO_TEMP_SUELO.max) + 1),
                  ]}
                  franja={[RANGO_TEMP_SUELO.min, RANGO_TEMP_SUELO.max]}
                  lineas={[
                    { clave: 'tsuelo_a', nombre: 'Zona A · Freedom (rango de referencia sombreado)', unidad: ' °C', color: '#fb7185' },
                    { clave: 'tsuelo_b', nombre: 'Zona B · Mondial', unidad: ' °C', color: '#e7e5e4' },
                  ]}
                />
              )}
              {hayCo2 && (
                <GraficaDia
                  titulo="CO₂ equivalente (aproximado)"
                  serie={serie}
                  unidad=""
                  dominio={[300, (max) => Math.ceil(Math.max(max, CO2.alto + 100) / 100) * 100]}
                  franja={[300, CO2.optimo]}
                  riesgo={[CO2.alto, 5000]}
                  lineas={[{ clave: 'co2', nombre: 'CO₂ en ppm (alto sombreado en rojo)', unidad: ' ppm', color: '#a78bfa' }]}
                />
              )}
            </div>
          )}
        </>
      )}
    </Tarjeta>
  )
}
