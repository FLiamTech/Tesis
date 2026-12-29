import { useState } from 'react'
import { Droplets, FlaskConical, Gauge, Info } from 'lucide-react'
import CalibracionSuelo from '../components/CalibracionSuelo.jsx'
import Fertilizante from '../components/Fertilizante.jsx'
import { TarjetaTds } from '../components/TarjetasCalidad.jsx'
import { Tarjeta } from '../components/ui.jsx'
import useCalidad from '../hooks/useCalidad.js'

const SECCIONES = [
  { id: 'agua', etiqueta: 'Agua del tanque', corta: 'Agua', icono: Droplets, ayuda: 'Mide las sales disueltas (TDS) del tanque de riego.' },
  { id: 'fertilizante', etiqueta: 'Fertilizante', corta: 'Abono', icono: FlaskConical, ayuda: 'Calcula cuánto abono poner y comprueba la mezcla.' },
  { id: 'calibracion', etiqueta: 'Calibración del suelo', corta: 'Suelo', icono: Gauge, ayuda: 'Ajusta los sensores de humedad de cada zona.' },
]

// Pestaña "Ajustes": lo que se configura o se mide de vez en cuando (no hace falta vigilarlo a cada minuto)
export default function Ajustes({ datos }) {
  const [seccion, setSeccion] = useState('agua')
  const { ultima, historial, config, setConfig, ahora } = datos
  const { calidad, enviando, error, solicitarTds, recargar } = useCalidad()
  const actual = SECCIONES.find((s) => s.id === seccion)

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-semibold text-slate-100">Ajustes del cultivo</h1>
        <p className="mt-1 text-sm text-slate-400">
          Mediciones y calibraciones que haces de vez en cuando: el agua del tanque, el fertilizante y los sensores de suelo.
        </p>
      </header>

      <div
        role="tablist"
        aria-label="Secciones de ajustes"
        className="grid grid-cols-3 gap-1.5 rounded-2xl border border-slate-800 bg-slate-900 p-1.5"
      >
        {SECCIONES.map(({ id, etiqueta, corta, icono: Icono }) => {
          const activa = seccion === id
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activa}
              onClick={() => setSeccion(id)}
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl px-2 py-2.5 text-sm font-medium transition ${
                activa ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Icono className="h-4 w-4 shrink-0" />
              <span className="sm:hidden">{corta}</span>
              <span className="hidden sm:inline">{etiqueta}</span>
            </button>
          )
        })}
      </div>

      <p className="flex items-start gap-2 text-xs text-slate-400">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
        {actual.ayuda}
      </p>

      <div role="tabpanel">
        {seccion === 'agua' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="max-w-md">
              <TarjetaTds calidad={calidad} ahora={ahora} enviando={enviando} error={error} onMedir={solicitarTds} />
            </div>
            <Tarjeta titulo="Cómo medir el tanque" icono={Droplets} colorIcono="text-cyan-400">
              <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-300">
                <li>Pon la sonda TDS dentro del tanque, sumergida y sin tocar las paredes.</li>
                <li>
                  Elige <strong className="text-slate-100">Agua sola</strong> si el tanque solo tiene agua, o{' '}
                  <strong className="text-slate-100">Con fertilizante</strong> si ya disolviste el abono.
                </li>
                <li>Pulsa «Medir ahora». La placa mide en cuanto ve la solicitud (hasta 1–2 minutos).</li>
                <li>Con fertilizante, espera a que se disuelva bien antes de medir (de 5 a 60 minutos según el producto).</li>
              </ol>
              <p className="mt-3 text-xs text-slate-500">
                La placa también mide sola cada hora. La conductividad indica la cantidad total de sales, no qué nutrientes hay.
              </p>
            </Tarjeta>
          </div>
        )}

        {seccion === 'fertilizante' && (
          <Fertilizante enviando={enviando} errorMedicion={error} onMedir={solicitarTds} alCambiar={recargar} />
        )}

        {seccion === 'calibracion' && (
          <CalibracionSuelo ultima={ultima} historial={historial} config={config} setConfig={setConfig} ahora={ahora} abierta />
        )}
      </div>
    </div>
  )
}
