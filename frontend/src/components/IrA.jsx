import { useEffect, useState } from 'react'
import { ChevronUp, Droplets, Fan, Gauge, LineChart, ListTree, Sprout, Waves, X } from 'lucide-react'

// Atajos del panel: cada uno lleva a una seccion (el id esta en Panel.jsx).
const ATAJOS = [
  { id: 'estado', etiqueta: 'Estado de las plantas', icono: Sprout },
  { id: 'agua', etiqueta: 'Agua y suelo', icono: Droplets },
  { id: 'riego', etiqueta: 'Bombas y riego', icono: Waves },
  { id: 'ventilador', etiqueta: 'Ventilador', icono: Fan },
  { id: 'calibracion', etiqueta: 'Calibración', icono: Gauge },
  { id: 'graficas', etiqueta: 'Gráficas', icono: LineChart },
]

function irA(id) {
  const el = document.getElementById(id)
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

// Celular: boton flotante que abre una lista. Pantalla grande: columna fija en el costado derecho.
export default function IrA() {
  const [abierto, setAbierto] = useState(false)
  const [activa, setActiva] = useState('estado')

  useEffect(() => {
    const secciones = ATAJOS.map((a) => document.getElementById(a.id)).filter(Boolean)
    if (!secciones.length || typeof IntersectionObserver === 'undefined') return undefined
    const obs = new IntersectionObserver(
      (entradas) => {
        const visible = entradas.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (visible) setActiva(visible.target.id)
      },
      { rootMargin: '-10% 0px -70% 0px' },
    )
    secciones.forEach((s) => obs.observe(s))
    return () => obs.disconnect()
  }, [])

  const elegir = (id) => {
    irA(id)
    setAbierto(false)
  }

  return (
    <>
      {/* Celular */}
      <div className="fixed bottom-24 right-3 z-30 flex flex-col items-end gap-2 lg:hidden">
        {abierto && (
          <ul className="w-56 rounded-2xl border border-slate-700 bg-slate-900/95 p-2 shadow-xl shadow-black/40 backdrop-blur">
            {ATAJOS.map(({ id, etiqueta, icono: Icono }) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => elegir(id)}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left text-sm ${
                    activa === id ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <Icono className="h-4 w-4 shrink-0" />
                  {etiqueta}
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={() => elegir('inicio-panel')}
                className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-slate-400 hover:bg-slate-800"
              >
                <ChevronUp className="h-4 w-4 shrink-0" />
                Volver arriba
              </button>
            </li>
          </ul>
        )}
        <button
          type="button"
          aria-label={abierto ? 'Cerrar atajos' : 'Ir a una sección'}
          aria-expanded={abierto}
          onClick={() => setAbierto((v) => !v)}
          className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg shadow-black/40 transition hover:bg-emerald-500"
        >
          {abierto ? <X className="h-5 w-5" /> : <ListTree className="h-5 w-5" />}
        </button>
      </div>

      {/* Pantalla grande */}
      <nav
        aria-label="Atajos del panel"
        className="fixed right-4 top-1/2 z-30 hidden -translate-y-1/2 flex-col gap-1 rounded-2xl border border-slate-800 bg-slate-900/90 p-1.5 shadow-xl shadow-black/40 backdrop-blur lg:flex"
      >
        {ATAJOS.map(({ id, etiqueta, icono: Icono }) => (
          <button
            key={id}
            type="button"
            onClick={() => irA(id)}
            title={etiqueta}
            aria-label={etiqueta}
            className={`group relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl transition ${
              activa === id ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
            }`}
          >
            <Icono className="h-5 w-5" />
            <span className="pointer-events-none absolute right-12 whitespace-nowrap rounded-lg bg-slate-800 px-2 py-1 text-xs text-slate-100 opacity-0 shadow transition group-hover:opacity-100">
              {etiqueta}
            </span>
          </button>
        ))}
      </nav>
    </>
  )
}
