import { Sliders } from 'lucide-react'

const CLASES_INPUT =
  'w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm focus:outline-none'

// Umbrales de humedad de UNA zona. Los valores recomendados salen de la tesis para cada variedad.
export default function FormularioUmbrales({ zona, config, setConfig, guardando, onGuardar }) {
  const campoMin = `humedad_min_${zona.id}`
  const campoMax = `humedad_max_${zona.id}`
  const cambiar = (campo) => (e) => setConfig((actual) => ({ ...actual, [campo]: e.target.value }))

  const usarRecomendados = () =>
    setConfig((actual) => ({
      ...actual,
      [campoMin]: zona.recomendado.min,
      [campoMax]: zona.recomendado.max,
    }))

  const igualARecomendado =
    Number(config[campoMin]) === zona.recomendado.min && Number(config[campoMax]) === zona.recomendado.max

  return (
    <div className="space-y-3">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
        <Sliders className="h-4 w-4 text-emerald-400" />
        Parámetros de {zona.nombre}
      </h4>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs text-slate-400">Piso: riega de emergencia bajo (%)</label>
          <input
            type="number"
            min="0"
            max="100"
            value={config[campoMin]}
            onChange={cambiar(campoMin)}
            className={`${CLASES_INPUT} focus:border-sky-500`}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">Techo: no riega desde (%)</label>
          <input
            type="number"
            min="0"
            max="100"
            value={config[campoMax]}
            onChange={cambiar(campoMax)}
            className={`${CLASES_INPUT} focus:border-emerald-500`}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          onClick={usarRecomendados}
          className="cursor-pointer text-xs font-medium text-sky-300 underline-offset-2 hover:underline"
        >
          Usar recomendados ({zona.recomendado.min}–{zona.recomendado.max}%)
        </button>
        {!igualARecomendado && (
          <span className="text-xs text-amber-300/90">
            Ahora: {config[campoMin]}–{config[campoMax]} % (distinto del recomendado)
          </span>
        )}
        <button
          type="button"
          onClick={() => onGuardar()}
          disabled={guardando}
          className="ml-auto cursor-pointer rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {guardando ? 'Guardando...' : 'Guardar'}
        </button>
      </div>
    </div>
  )
}
