import { History, LayoutDashboard, Newspaper, SlidersHorizontal, User } from 'lucide-react'

const PESTANAS = [
  { id: 'panel', etiqueta: 'Panel', icono: LayoutDashboard },
  { id: 'ajustes', etiqueta: 'Ajustes', icono: SlidersHorizontal },
  { id: 'historial', etiqueta: 'Historial', icono: History },
  { id: 'noticias', etiqueta: 'Noticias', icono: Newspaper },
  { id: 'perfil', etiqueta: 'Perfil', icono: User },
]

// Barra inferior: ocupa todo el ancho en el celular y flota centrada en pantallas grandes
export default function BarraNavegacion({ activa, onCambiar }) {
  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800 bg-slate-900/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:inset-x-auto md:bottom-5 md:left-1/2 md:-translate-x-1/2 md:rounded-2xl md:border md:pb-0 md:shadow-xl md:shadow-black/40"
    >
      <ul className="mx-auto flex max-w-lg items-center md:max-w-2xl justify-around gap-1 px-3 py-2 md:gap-3">
        {PESTANAS.map(({ id, etiqueta, icono: Icono }) => {
          const activo = activa === id
          return (
            <li key={id} className="flex-1 md:flex-none">
              <button
                type="button"
                onClick={() => onCambiar(id)}
                aria-current={activo ? 'page' : undefined}
                className="group flex w-full cursor-pointer flex-col items-center gap-1 px-1 py-1 md:px-4"
              >
                <span
                  className={`flex h-8 w-12 items-center md:w-16 justify-center rounded-full transition ${
                    activo ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 group-hover:bg-slate-800'
                  }`}
                >
                  <Icono className="h-5 w-5" />
                </span>
                <span className={`text-xs font-medium ${activo ? 'text-emerald-300' : 'text-slate-400'}`}>
                  {etiqueta}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
