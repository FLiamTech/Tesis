import { ChevronLeft, ChevronRight, Droplets, NotebookPen, Star } from 'lucide-react'
import { aClaveDia, aClaveMes } from '../../hooks/useHistorial.js'
import { Tarjeta } from '../ui.jsx'

const SEMANA = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB']

const COLORES = {
  verde: 'bg-emerald-500/20 text-emerald-300',
  amarillo: 'bg-amber-500/20 text-amber-300',
  rojo: 'bg-rose-500/25 text-rose-300',
  sin_datos: 'bg-slate-800/60 text-slate-500',
}

const LEYENDA = [
  ['verde', 'Todo en orden'],
  ['amarillo', 'Puntos de atención'],
  ['rojo', 'Alerta fuerte'],
  ['sin_datos', 'Sin datos'],
]

function desplazar(clave, delta) {
  const [anio, mes] = clave.split('-').map(Number)
  return aClaveMes(new Date(anio, mes - 1 + delta, 1))
}

export default function CalendarioMes({ mes, onCambiarMes, dias, error, seleccionado, onElegir }) {
  const [anio, numMes] = mes.split('-').map(Number)
  const primero = new Date(anio, numMes - 1, 1)
  const texto = primero.toLocaleDateString('es-EC', { month: 'long', year: 'numeric' })
  const titulo = texto.charAt(0).toUpperCase() + texto.slice(1)
  const hoy = aClaveDia(new Date())
  const esMesActual = mes === aClaveMes(new Date())
  const huecos = primero.getDay() // 0 = domingo

  const porFecha = new Map((dias ?? []).map((d) => [d.fecha, d]))
  const totalDias = new Date(anio, numMes, 0).getDate()

  return (
    <Tarjeta>
      <div className="mb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onCambiarMes(desplazar(mes, -1))}
          aria-label="Mes anterior"
          className="cursor-pointer rounded-xl border border-slate-800 p-2 text-slate-300 transition hover:bg-slate-800"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <h2 className="text-base font-semibold text-slate-100">{titulo}</h2>
        <button
          type="button"
          onClick={() => onCambiarMes(desplazar(mes, 1))}
          disabled={esMesActual}
          aria-label="Mes siguiente"
          className="cursor-pointer rounded-xl border border-slate-800 p-2 text-slate-300 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-slate-500">
        {SEMANA.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>

      <div className="mt-2 grid grid-cols-7 gap-1.5">
        {Array.from({ length: huecos }, (_, i) => (
          <span key={`h${i}`} />
        ))}
        {Array.from({ length: totalDias }, (_, i) => {
          const numero = i + 1
          const fecha = `${mes}-${String(numero).padStart(2, '0')}`
          const info = porFecha.get(fecha)
          const futuro = fecha > hoy
          const estado = info?.estado ?? 'sin_datos'
          const marcado = fecha === seleccionado

          return (
            <button
              key={fecha}
              type="button"
              disabled={futuro}
              onClick={() => onElegir(fecha)}
              aria-label={`Día ${numero}`}
              aria-pressed={marcado}
              className={`relative flex aspect-square cursor-pointer flex-col items-center justify-center rounded-xl text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-25 ${
                futuro ? 'bg-slate-900 text-slate-600' : COLORES[estado]
              } ${marcado ? 'ring-2 ring-white' : fecha === hoy ? 'ring-1 ring-sky-400' : ''}`}
            >
              {numero}
              {info && (
                <span className="absolute bottom-0.5 flex gap-0.5 opacity-90">
                  {info.riego_min > 0 && <Droplets className="h-2.5 w-2.5 text-sky-300" />}
                  {(info.valoracion_a || info.valoracion_b) && <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />}
                  {info.tiene_nota && <NotebookPen className="h-2.5 w-2.5 text-slate-200" />}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {dias === null && !error && <p className="mt-3 text-center text-xs text-slate-500">Cargando mes…</p>}
      {error && <p className="mt-3 text-center text-xs text-rose-300">No se pudo cargar el mes.</p>}

      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-400">
        {LEYENDA.map(([estado, texto]) => (
          <li key={estado} className="flex items-center gap-1.5">
            <span className={`h-3 w-3 rounded ${COLORES[estado].split(' ')[0]}`} />
            {texto}
          </li>
        ))}
      </ul>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
        <span className="flex items-center gap-1">
          <Droplets className="h-3 w-3 text-sky-300" /> hubo riego
        </span>
        <span className="flex items-center gap-1">
          <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> valorado
        </span>
        <span className="flex items-center gap-1">
          <NotebookPen className="h-3 w-3" /> con observaciones
        </span>
      </p>
    </Tarjeta>
  )
}
