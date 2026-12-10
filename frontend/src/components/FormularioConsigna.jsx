import { Sliders } from 'lucide-react'
import { PRESETS_VARIEDAD } from '../constantes.js'

const CLASES_INPUT =
  'w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm focus:outline-none'

// Variedad y umbrales del modo automático
export default function FormularioConsigna({ config, setConfig, guardando, onGuardar }) {
  const elegirVariedad = (variedad) =>
    setConfig((actual) => ({ ...actual, variedad, ...PRESETS_VARIEDAD[variedad] }))

  const cambiarUmbral = (campo) => (e) => setConfig((actual) => ({ ...actual, [campo]: e.target.value }))

  return (
    <div className="space-y-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
        <Sliders className="h-4 w-4 text-emerald-400" />
        Parámetros de riego
      </h3>

      <div>
        <label className="mb-1.5 block text-xs text-slate-400">Variedad de rosa</label>
        <div className="grid grid-cols-2 gap-2">
          {Object.keys(PRESETS_VARIEDAD).map((variedad) => (
            <button
              key={variedad}
              type="button"
              onClick={() => elegirVariedad(variedad)}
              className={`cursor-pointer rounded-xl border py-2 text-sm font-medium transition ${
                config.variedad === variedad
                  ? 'border-rose-500 bg-rose-500/20 text-rose-300'
                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
              }`}
            >
              {variedad}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs text-slate-400">Enciende bajo (%)</label>
          <input
            type="number"
            min="0"
            max="100"
            value={config.humedad_min}
            onChange={cambiarUmbral('humedad_min')}
            className={`${CLASES_INPUT} focus:border-sky-500`}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">Apaga en (%)</label>
          <input
            type="number"
            min="0"
            max="100"
            value={config.humedad_max}
            onChange={cambiarUmbral('humedad_max')}
            className={`${CLASES_INPUT} focus:border-emerald-500`}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => onGuardar()}
        disabled={guardando}
        className="w-full cursor-pointer rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
      >
        {guardando ? 'Guardando...' : 'Guardar parámetros'}
      </button>
    </div>
  )
}
