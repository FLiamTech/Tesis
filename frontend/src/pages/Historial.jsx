import { History } from 'lucide-react'
import { Tarjeta } from '../components/ui.jsx'

// Pendiente: requiere un endpoint con rango de fechas en el backend
export default function Historial() {
  return (
    <Tarjeta titulo="Historial" icono={History} colorIcono="text-emerald-400">
      <p className="text-sm text-slate-400">
        Aquí irá el registro de lecturas y riegos por día, con filtros por fecha y exportación para la tesis.
      </p>
      <p className="mt-3 inline-block rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-400">
        Próximamente
      </p>
    </Tarjeta>
  )
}
