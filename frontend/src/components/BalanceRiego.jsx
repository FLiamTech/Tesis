import { Droplets, Info, Scale } from 'lucide-react'
import { ZONAS } from '../constantes.js'
import { Etiqueta, Tarjeta } from './ui.jsx'

const litros = (valor) => (valor == null ? '--' : `${valor.toFixed(valor < 0.1 ? 3 : 2)} L`)

// Cuánto falta (o sobra) por regar, en palabras
function estadoDeficit(deficit) {
  if (deficit == null) return null
  if (deficit >= 0.2) return { tono: 'alerta', texto: `Falta reponer ${litros(deficit)}` }
  if (deficit >= 0.05) return { tono: 'info', texto: `Pendiente ${litros(deficit)}` }
  if (deficit <= -0.05) return { tono: 'info', texto: `Adelantado ${litros(-deficit)}` }
  return { tono: 'ok', texto: 'Al día' }
}

function FilaZona({ zona, datos }) {
  const necesidad = datos.necesidad_l_dia
  const hoy = datos.litros_hoy ?? 0
  const avance = necesidad > 0 ? Math.min(100, (hoy / necesidad) * 100) : 0
  const estado = estadoDeficit(datos.deficit_l)

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-100">
          {zona.nombre} · {zona.variedad}
        </h3>
        {estado && <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>}
      </div>

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-slate-400">Pide la planta hoy</dt>
          <dd className="text-lg font-semibold text-sky-300">{litros(necesidad)}</dd>
          <dd className="text-xs text-slate-500">ETc {datos.etc_mm_dia?.toFixed(2) ?? '--'} mm/día</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-400">Regado hoy</dt>
          <dd className="text-lg font-semibold text-emerald-300">{litros(hoy)}</dd>
          <dd className="text-xs text-slate-500">Ayer: {litros(datos.litros_ayer)}</dd>
        </div>
      </dl>

      <div className="mt-3">
        <div
          className="h-2.5 overflow-hidden rounded-full bg-slate-800"
          role="img"
          aria-label={`Regado hoy: ${Math.round(avance)} % de lo que pide la planta`}
        >
          <div className="h-full rounded-full bg-emerald-500/70 transition-[width] duration-700" style={{ width: `${avance}%` }} />
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {Math.round(avance)} % de la necesidad diaria. El día completo se alcanza al final de la jornada, no al
          mediodía.
        </p>
      </div>
    </div>
  )
}

// Qué decide la fórmula FAO-56 y qué corrige el sensor: es el centro del riego automático
export default function BalanceRiego({ riego }) {
  return (
    <Tarjeta titulo="Balance hídrico del día" icono={Scale} colorIcono="text-sky-400">
      {!riego?.disponible ? (
        <p className="flex items-start gap-2 text-sm text-slate-400">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          Aún no llegan datos de balance. Aparecen cuando la placa tiene el firmware v3.11 (riego por balance hídrico) y
          envía su primera lectura.
        </p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <Droplets className="h-4 w-4 text-sky-400" />
            <span>
              La fórmula calcula cuánta agua pierde cada zona por día; la bomba la repone en dosis pequeñas y el sensor de
              suelo corrige el cálculo.
            </span>
            {riego.vpd_kpa != null && <Etiqueta tono="info">VPD {riego.vpd_kpa.toFixed(2)} kPa</Etiqueta>}
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {ZONAS.map((zona) => (
              <FilaZona key={zona.id} zona={zona} datos={riego[`zona_${zona.id}`]} />
            ))}
          </div>
        </>
      )}

      <details className="mt-4 text-sm text-slate-400">
        <summary className="cursor-pointer text-xs font-medium text-sky-300">¿Cómo decide cuándo regar?</summary>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed">
          <li>
            <strong className="text-slate-200">La fórmula pide agua.</strong> Con la temperatura de las últimas 24 h se
            calcula la evapotranspiración del cultivo (FAO-56, método de Hargreaves) y se convierte a litros por día según
            el área, la variedad y la eficiencia del goteo. Ese consumo se va acumulando como déficit.
          </li>
          <li>
            <strong className="text-slate-200">La bomba lo repone.</strong> Cuando el déficit llega a una dosis
            (0.05 L, unos 45 s de bomba) la zona riega esa cantidad y el déficit vuelve a cero. En un día tranquilo son
            unos 20 riegos pequeños en vez de uno solo.
          </li>
          <li>
            <strong className="text-slate-200">El sensor corrige.</strong> Si el suelo baja del «Piso» se riega de
            emergencia aunque el cálculo diga que no hace falta. Si llega al «Techo» no se riega y el déficit se borra.
          </li>
          <li>
            <strong className="text-slate-200">Seguridades.</strong> Sin agua en el tanque o con luz muy fuerte no se riega;
            el déficit se sigue acumulando (con tope) y se repone al volver las condiciones.
          </li>
        </ol>
        <p className="mt-2 text-[11px] text-slate-500">
          Si la placa se reinicia, el déficit parte de cero. La necesidad se estima con la temperatura del propio
          invernadero, sin sensor de radiación.
        </p>
      </details>
    </Tarjeta>
  )
}
