import { Fan } from 'lucide-react'
import { HISTERESIS_VENTILADOR, VENTILADOR_MANUAL_HABILITADO } from '../constantes.js'
import { Tarjeta } from './ui.jsx'

const CLASES_INPUT =
  'w-28 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none'

const OPCIONES_MANUAL = [
  { valor: null, texto: 'Automático' },
  { valor: true, texto: 'Encender' },
  { valor: false, texto: 'Apagar' },
]

// Ventilador del invernadero: se enciende solo cuando la temperatura pasa el umbral
export default function PanelVentilador({ ultima, config, setConfig, guardando, onGuardar, onFijar }) {
  const umbral = Number(config.temp_ventilador)
  const encendido = Boolean(ultima?.ventilador)
  const forzado = config.ventilador_manual

  return (
    <Tarjeta titulo="Ventilador" icono={Fan} colorIcono={encendido ? 'text-sky-400' : 'text-slate-400'}>
      <div className="flex items-center gap-3">
        <Fan className={`h-10 w-10 ${encendido ? 'animate-spin text-sky-400' : 'text-slate-600'}`} />
        <div>
          <p className="text-sm font-semibold text-slate-100">
            {!ultima ? 'Sin datos' : encendido ? 'Encendido' : 'Apagado'}
            {forzado != null && <span className="ml-2 text-xs font-normal text-amber-300">(orden manual)</span>}
          </p>
          <p className="text-xs text-slate-400">
            Enciende sobre {umbral} °C y apaga a {umbral - HISTERESIS_VENTILADOR} °C para no prender y apagar sin parar.
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="mb-1 block text-xs text-slate-400">Enciende sobre (°C)</label>
          <input
            type="number"
            min="15"
            max="40"
            step="0.5"
            value={config.temp_ventilador}
            onChange={(e) => setConfig((actual) => ({ ...actual, temp_ventilador: e.target.value }))}
            className={CLASES_INPUT}
          />
        </div>
        <button
          type="button"
          onClick={() => onGuardar()}
          disabled={guardando}
          className="cursor-pointer rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {guardando ? 'Guardando...' : 'Guardar'}
        </button>
      </div>

      {VENTILADOR_MANUAL_HABILITADO && (
        <div className="mt-5">
          <p className="mb-1.5 text-xs text-slate-400">Control del ventilador</p>
          <div className="grid grid-cols-3 gap-2">
            {OPCIONES_MANUAL.map(({ valor, texto }) => (
              <button
                key={texto}
                type="button"
                disabled={guardando}
                onClick={() => onFijar(valor)}
                className={`cursor-pointer rounded-xl border py-2 text-sm font-medium transition disabled:opacity-50 ${
                  forzado === valor
                    ? 'border-sky-500 bg-sky-500/15 text-sky-300'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                }`}
              >
                {texto}
              </button>
            ))}
          </div>
        </div>
      )}
    </Tarjeta>
  )
}
