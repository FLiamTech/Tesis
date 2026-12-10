import { Bot, Hand } from 'lucide-react'

const OPCIONES = [
  {
    id: 'AUTO',
    titulo: 'Automático',
    detalle: 'El módulo decide cuándo regar',
    icono: Bot,
    activo: 'border-emerald-500 bg-emerald-500/10 text-emerald-300',
  },
  {
    id: 'MANUAL',
    titulo: 'Manual',
    detalle: 'Tú enciendes cada bomba',
    icono: Hand,
    activo: 'border-amber-500 bg-amber-500/10 text-amber-300',
  },
]

export default function SelectorModo({ modo, deshabilitado, onCambiar }) {
  return (
    <div role="tablist" aria-label="Modo de riego" className="grid grid-cols-2 gap-3">
      {OPCIONES.map(({ id, titulo, detalle, icono: Icono, activo }) => {
        const seleccionado = modo === id
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={seleccionado}
            disabled={deshabilitado}
            onClick={() => onCambiar(id)}
            className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-4 text-left transition disabled:cursor-wait disabled:opacity-60 ${
              seleccionado ? activo : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700'
            }`}
          >
            <Icono className="h-6 w-6 shrink-0" />
            <span>
              <span className="block text-sm font-semibold">{titulo}</span>
              <span className="block text-xs opacity-80">{detalle}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
