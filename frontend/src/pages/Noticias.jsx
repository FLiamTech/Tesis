import { useState } from 'react'
import { Bug, ExternalLink, Flower2, Newspaper, RefreshCw, Sprout, TrendingUp } from 'lucide-react'
import { Tarjeta } from '../components/ui.jsx'
import useNoticias from '../hooks/useNoticias.js'
import { hace, parsearFecha } from '../utils.js'

// Cuántas viñetas se muestran como máximo (cámbialo a 4, 6, 8…)
const LIMITE_NOTICIAS = 6

// Aspecto de cada categoría (los ids vienen del backend, en noticias.py)
const ESTILO = {
  cultivo: { icono: Sprout, fondo: 'from-emerald-500 to-teal-700', sombra: 'hover:shadow-emerald-500/20' },
  mercado: { icono: TrendingUp, fondo: 'from-sky-500 to-indigo-700', sombra: 'hover:shadow-sky-500/20' },
  plagas: { icono: Bug, fondo: 'from-amber-500 to-orange-700', sombra: 'hover:shadow-amber-500/20' },
  ecuador: { icono: Flower2, fondo: 'from-rose-500 to-fuchsia-700', sombra: 'hover:shadow-rose-500/20' },
}
const ESTILO_BASE = ESTILO.cultivo

function Vineta({ noticia, nombreCategoria, ahora }) {
  const estilo = ESTILO[noticia.categoria] ?? ESTILO_BASE
  const Icono = estilo.icono

  return (
    <a
      href={noticia.enlace}
      target="_blank"
      rel="noopener noreferrer"
      className={`group relative flex min-h-56 flex-col justify-between overflow-hidden rounded-3xl bg-linear-to-br ${estilo.fondo} p-6 text-white shadow-lg shadow-black/30 transition duration-300 hover:-translate-y-1 hover:shadow-2xl ${estilo.sombra}`}
    >
      {/* Ícono gigante de adorno */}
      <Icono
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-6 -right-6 h-40 w-40 rotate-12 text-white/15 transition duration-300 group-hover:rotate-6 group-hover:scale-110"
      />

      <div className="relative flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold backdrop-blur">
          <Icono className="h-4 w-4" />
          {nombreCategoria}
        </span>
        <ExternalLink className="h-4 w-4 shrink-0 text-white/70 transition group-hover:text-white" />
      </div>

      <h3 className="relative mt-5 line-clamp-4 text-xl font-bold leading-snug drop-shadow-sm">{noticia.titulo}</h3>

      <p className="relative mt-5 text-sm text-white/85">
        <span className="font-semibold text-white">{noticia.fuente}</span> ·{' '}
        {hace(parsearFecha(noticia.publicado).getTime(), ahora)}
      </p>
    </a>
  )
}

export default function Noticias() {
  const { datos, error, renovando, renovar, ahora } = useNoticias()
  const [filtro, setFiltro] = useState('todas')

  if (error) {
    return (
      <Tarjeta titulo="Noticias" icono={Newspaper} colorIcono="text-emerald-400">
        <p className="text-sm text-rose-300">No se pudieron cargar las noticias. Intenta de nuevo en unos minutos.</p>
      </Tarjeta>
    )
  }
  if (!datos) {
    return <p className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-sm text-slate-400">Cargando noticias…</p>
  }

  const nombres = Object.fromEntries(datos.categorias.map((c) => [c.id, c.nombre]))
  const filtradas = filtro === 'todas' ? datos.noticias : datos.noticias.filter((n) => n.categoria === filtro)
  const visibles = filtradas.slice(0, LIMITE_NOTICIAS)
  const opciones = [{ id: 'todas', nombre: 'Todas' }, ...datos.categorias]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <Newspaper className="h-5 w-5 text-emerald-400" />
            Noticias sobre rosas
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            {datos.actualizado_en
              ? `Actualizado ${hace(parsearFecha(datos.actualizado_en).getTime(), ahora)} · se renuevan solas cada día`
              : 'Aún no se han podido descargar noticias'}
          </p>
        </div>
        <button
          type="button"
          onClick={renovar}
          disabled={renovando}
          className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${renovando ? 'animate-spin' : ''}`} />
          {renovando ? 'Buscando…' : 'Buscar novedades'}
        </button>
      </div>

      {datos.desactualizado && datos.noticias.length > 0 && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
          No se pudo renovar la información; se muestran las últimas noticias guardadas.
        </p>
      )}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Categorías de noticias">
        {opciones.map(({ id, nombre }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filtro === id}
            onClick={() => setFiltro(id)}
            className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
              filtro === id
                ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 text-slate-400 hover:border-slate-700'
            }`}
          >
            {nombre}
          </button>
        ))}
      </div>

      {visibles.length === 0 ? (
        <p className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-sm text-slate-400">
          No hay noticias en esta categoría por ahora.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {visibles.map((n) => (
            <Vineta key={n.enlace} noticia={n} nombreCategoria={nombres[n.categoria] ?? 'Noticias'} ahora={ahora} />
          ))}
        </div>
      )}

      <p className="text-center text-xs text-slate-500">
        Titulares recopilados de Google Noticias. Cada tarjeta abre la nota original en su sitio.
      </p>
    </div>
  )
}
