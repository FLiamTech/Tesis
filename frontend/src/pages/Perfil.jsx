import { User } from 'lucide-react'
import { Tarjeta } from '../components/ui.jsx'

export default function Perfil({ sesion, dispositivoId }) {
  return (
    <Tarjeta titulo="Perfil" icono={User} colorIcono="text-emerald-400">
      <div className="flex items-center gap-4">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/20 text-xl font-bold text-emerald-300">
          {sesion.nombre?.[0]?.toUpperCase() ?? '?'}
        </span>
        <div>
          <p className="font-semibold text-slate-100">{sesion.nombre}</p>
          <p className="text-sm text-slate-400">
            Dispositivo: <span className="font-mono text-slate-200">{dispositivoId}</span>
          </p>
        </div>
      </div>
      <p className="mt-5 inline-block rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-400">
        Próximamente: datos de la cuenta, cambio de contraseña y dispositivos vinculados
      </p>
    </Tarjeta>
  )
}
