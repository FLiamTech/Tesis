import { LogOut, Sprout } from 'lucide-react'
import { formatearHora } from '../utils.js'

export default function Encabezado({ sesion, dispositivoId, ultima, conectado, onCerrarSesion }) {
  return (
    <header className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 md:flex-row md:items-center md:justify-between">
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-emerald-500/15 p-3 text-emerald-400">
          <Sprout className="h-7 w-7" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight md:text-2xl">Invernadero IoT — Cultivo de Rosas</h1>
          <p className="text-sm text-slate-400">
            Nodo: <span className="font-mono text-slate-200">{dispositivoId}</span> • Zonas:{' '}
            <span className="font-semibold text-rose-400">Freedom</span> y{' '}
            <span className="font-semibold text-stone-100">Mondial</span>
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="text-right text-xs text-slate-400">
          <div>Última lectura</div>
          <div className="font-mono text-sm text-slate-200">
            {ultima ? formatearHora(ultima.timestamp) : 'Esperando datos...'}
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${
            conectado
              ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400'
              : 'border-rose-500/30 bg-rose-500/15 text-rose-400'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${conectado ? 'animate-pulse bg-emerald-400' : 'bg-rose-400'}`} />
          {conectado ? 'En línea' : 'Sin conexión'}
        </span>

        <div className="flex items-center gap-3 border-l border-slate-800 pl-4">
          <div className="text-right text-xs text-slate-400">
            <div>Sesión</div>
            <div className="text-sm font-medium text-slate-200">{sesion.nombre}</div>
          </div>
          <button
            onClick={onCerrarSesion}
            title="Cerrar sesión"
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            <LogOut className="h-4 w-4" />
            Cerrar sesión
          </button>
        </div>
      </div>
    </header>
  )
}
