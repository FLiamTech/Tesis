import { FlaskConical, Gauge, Thermometer } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { DIF_REVISAR, PH_ROSAS, PH_ROSAS_TEXTO, ZONAS } from '../constantes.js'
import { estadoPh, formatearHora, formatoEje, hace, parsearFecha } from '../utils.js'
import { Etiqueta, Pista, Tarjeta } from './ui.jsx'

// Sensor de suelo industrial (RS485 / Modbus): humedad, temperatura y pH, y comparación con los sensores propios
function Medida({ icono: Icono, color, titulo, valor, children }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
      <div className="mb-1 flex items-center gap-2 text-sm text-slate-400">
        <Icono className={`h-4 w-4 ${color}`} />
        {titulo}
      </div>
      <div className={`text-2xl font-bold sm:text-3xl ${color}`}>{valor}</div>
      {children}
    </div>
  )
}

function signo(n) {
  return `${n > 0 ? '+' : ''}${n.toFixed(1)}`
}

// Diferencia de un sensor propio frente al industrial (positivo = el nuestro marca más)
function FilaComparacion({ nombre, propio, unidad, dif, umbral }) {
  const hay = dif != null
  const revisar = hay && Math.abs(dif) > umbral
  return (
    <tr className="border-t border-slate-800">
      <td className="py-1.5 pr-3 text-slate-300">{nombre}</td>
      <td className="py-1.5 pr-3 font-mono text-slate-200">{propio != null ? `${propio.toFixed(1)}${unidad}` : '--'}</td>
      <td className={`py-1.5 font-mono ${revisar ? 'text-amber-300' : 'text-slate-300'}`}>
        {hay ? `${signo(dif)}${unidad}` : '--'}
        {revisar && <span className="ml-2 font-sans text-xs">revisar</span>}
      </td>
    </tr>
  )
}

function TooltipPh({ active, payload }) {
  if (!active || !payload?.length) return null
  const punto = payload[0].payload
  return (
    <div className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs shadow-lg">
      <div className="font-mono text-slate-400">{formatearHora(punto.t)}</div>
      <div className="mt-1 text-sm font-semibold text-fuchsia-300">pH: {punto.ph_suelo.toFixed(1)}</div>
    </div>
  )
}

export default function SensorSueloRS485({ ultima, calidad, historial, ahora }) {
  const s = calidad?.suelo_rs485
  const puntos = (historial ?? []).filter((p) => p.ph_suelo != null)

  if (!s) {
    return (
      <Tarjeta titulo="Sensor de suelo industrial (RS485)" icono={FlaskConical} colorIcono="text-fuchsia-400">
        <p className="text-sm text-slate-400">
          Todavía no hay lecturas del sensor de pH. Cuando la placa con el firmware v3.14 las envíe aparecerán aquí. Si ya
          está conectado, revisa los cables A y B del RS485, la tierra común y la alimentación del sensor.
        </p>
      </Tarjeta>
    )
  }

  const estado = estadoPh(s.ph)
  const marca = parsearFecha(s.timestamp).getTime()
  const c = s.comparacion ?? {}

  return (
    <Tarjeta titulo="Sensor de suelo industrial (RS485)" icono={FlaskConical} colorIcono="text-fuchsia-400">
      {s.desactualizada && (
        <p role="alert" className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
          El sensor no envía datos nuevos desde {hace(marca, ahora)}. Revisa el cable A/B, la tierra común y la
          alimentación del sensor.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Medida icono={FlaskConical} color="text-fuchsia-300" titulo="pH del suelo" valor={s.ph.toFixed(1)}>
          <div className="mt-1">
            <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>
          </div>
          <div className="mt-3">
            <Pista
              valor={s.ph}
              desde={4}
              hasta={9}
              ideal={[PH_ROSAS.min, PH_ROSAS.max]}
              tono={estado.tono}
              extremos={['Ácido', 'Alcalino']}
              descripcion={`pH del suelo ${s.ph.toFixed(1)}; rango de referencia ${PH_ROSAS.min.toFixed(1)} a ${PH_ROSAS.max.toFixed(1)}`}
            />
          </div>
          <p className="mt-2 text-xs text-slate-400">Referencia para rosas: {PH_ROSAS_TEXTO}</p>
        </Medida>

        <Medida icono={Gauge} color="text-sky-300" titulo="Humedad del suelo" valor={s.humedad != null ? `${s.humedad.toFixed(1)} %` : '--'}>
          <p className="mt-2 text-xs text-slate-400">Humedad medida por el sensor industrial (no riega por sí sola).</p>
        </Medida>

        <Medida icono={Thermometer} color="text-orange-300" titulo="Temperatura del suelo" valor={s.temperatura != null ? `${s.temperatura.toFixed(1)} °C` : '--'}>
          <p className="mt-2 text-xs text-slate-400">Lectura {hace(marca, ahora)}</p>
        </Medida>
      </div>

      {s.ph_24h && (
        <p className="mt-3 text-xs text-slate-400">
          Últimas 24 h: pH mínimo {s.ph_24h.min.toFixed(1)}, máximo {s.ph_24h.max.toFixed(1)}, promedio{' '}
          {s.ph_24h.prom.toFixed(1)} ({s.ph_24h.n} lecturas).
        </p>
      )}

      {puntos.length > 1 && (
        <div className="mt-4">
          <h3 className="mb-1 text-sm font-semibold text-slate-200">pH en la última hora</h3>
          <div className="h-40 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={puntos} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="t"
                  type="number"
                  scale="time"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={formatoEje(puntos[puntos.length - 1].t - puntos[0].t)}
                  minTickGap={32}
                  stroke="#94a3b8"
                  fontSize={11}
                />
                <YAxis domain={[4, 9]} ticks={[4, 5, 6, 7, 8, 9]} stroke="#94a3b8" fontSize={11} />
                <ReferenceArea y1={PH_ROSAS.min} y2={PH_ROSAS.max} fill="#34d399" fillOpacity={0.15} />
                <Tooltip content={<TooltipPh />} />
                <Line type="monotone" dataKey="ph_suelo" stroke="#e879f9" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-1 flex items-center gap-2 text-xs text-slate-400">
            <span className="h-2.5 w-4 rounded-sm bg-emerald-400/40" />
            Rango de referencia para rosas ({PH_ROSAS_TEXTO})
          </p>
        </div>
      )}

      <div className="mt-5">
        <h3 className="mb-1 text-sm font-semibold text-slate-200">Nuestros sensores frente al industrial</h3>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-xs uppercase tracking-wide text-slate-500">
              <th className="pb-1 font-medium">Sensor</th>
              <th className="pb-1 font-medium">Lectura</th>
              <th className="pb-1 font-medium">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {ZONAS.map((z) => (
              <FilaComparacion
                key={`h${z.id}`}
                nombre={`Humedad ${z.nombre} (capacitivo)`}
                propio={ultima?.[`humedad_${z.id}`]}
                unidad=" %"
                dif={c[`humedad_${z.id}`]}
                umbral={DIF_REVISAR.humedad}
              />
            ))}
            {ZONAS.map((z) => (
              <FilaComparacion
                key={`t${z.id}`}
                nombre={`Temperatura raíz ${z.nombre} (DS18B20)`}
                propio={ultima?.[`temp_suelo_${z.id}`]}
                unidad=" °C"
                dif={c[`temp_${z.id}`]}
                umbral={DIF_REVISAR.temperatura}
              />
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-slate-500">
          Diferencia = sensor propio menos sensor industrial. El industrial está en un solo punto del sustrato, así que una
          diferencia grande puede deberse también a la posición. El aviso «revisar» sale con más de {DIF_REVISAR.humedad} puntos de
          humedad o {DIF_REVISAR.temperatura} °C; es un criterio visual del proyecto, no una norma.
        </p>
      </div>
    </Tarjeta>
  )
}
