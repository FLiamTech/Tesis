import { SlidersHorizontal } from 'lucide-react'
import { CAL_DISPERSION_MAX, CAL_MIN_MUESTRAS, CALIBRACION_FABRICA, ZONAS } from '../constantes.js'
import useCalibracion from '../hooks/useCalibracion.js'
import { hace, porcentajeConCalibracion, rachaEstable } from '../utils.js'
import { Etiqueta } from './ui.jsx'

const BOTON =
  'cursor-pointer rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-semibold text-slate-100 transition hover:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-50'

function BloqueZona({ zona, ultima, historial, config, ocupado, mensaje, onCapturar, onRestablecer, ahora }) {
  const crudo = ultima?.[`crudo_${zona.id}`]
  const tieneCrudo = crudo != null
  const seco = Number(config[`suelo_seco_${zona.id}`])
  const humedo = Number(config[`suelo_humedo_${zona.id}`])
  const deFabrica =
    seco === CALIBRACION_FABRICA[`suelo_seco_${zona.id}`] && humedo === CALIBRACION_FABRICA[`suelo_humedo_${zona.id}`]

  // Estabilidad: lecturas seguidas dentro del margen (el servidor pide al menos CAL_MIN_MUESTRAS)
  const recientes = historial
    .slice(-8)
    .map((l) => l[`crudo_${zona.id}`])
    .filter((v) => v != null)
  const racha = rachaEstable(recientes, CAL_DISPERSION_MAX)
  const estable = racha.n >= CAL_MIN_MUESTRAS

  const pct = tieneCrudo ? porcentajeConCalibracion(crudo, seco, humedo) : null
  const bloqueado = ocupado != null || !tieneCrudo

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-100">
          {zona.nombre} · {zona.variedad}
        </h3>
        <Etiqueta tono={deFabrica ? 'info' : 'ok'}>{deFabrica ? 'Valores de fábrica' : 'Calibrado'}</Etiqueta>
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-lg bg-slate-900 p-2">
          <dt className="text-slate-400">Lectura cruda</dt>
          <dd className="mt-0.5 text-lg font-bold text-sky-300">{tieneCrudo ? crudo : '--'}</dd>
        </div>
        <div className="rounded-lg bg-slate-900 p-2">
          <dt className="text-slate-400">Seco (aire)</dt>
          <dd className="mt-0.5 text-lg font-bold text-amber-300">{seco}</dd>
        </div>
        <div className="rounded-lg bg-slate-900 p-2">
          <dt className="text-slate-400">Húmedo (agua)</dt>
          <dd className="mt-0.5 text-lg font-bold text-emerald-300">{humedo}</dd>
        </div>
      </dl>

      <p className="mt-2 text-xs text-slate-400">
        {tieneCrudo ? (
          <>
            Con estos valores la lectura equivale a <span className="font-semibold text-slate-200">{pct ?? '--'} %</span>
            {ultima?.t != null && <> ({hace(ultima.t, ahora)})</>}.{' '}
            {recientes.length > 0 &&
              (estable
                ? `Lectura estable (${racha.n} seguidas, ±${racha.dispersion}).`
                : 'Todavía no es estable: deja el sensor quieto unos 3 min (llega una lectura por minuto).')}
          </>
        ) : (
          'La placa aún no envía la lectura cruda: hace falta el firmware con calibración.'
        )}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={BOTON} disabled={bloqueado} onClick={() => onCapturar(zona.id, 'seco')}>
          {ocupado === `${zona.id}-seco` ? 'Fijando...' : 'Fijar SECO (en el aire)'}
        </button>
        <button type="button" className={BOTON} disabled={bloqueado} onClick={() => onCapturar(zona.id, 'humedo')}>
          {ocupado === `${zona.id}-humedo` ? 'Fijando...' : 'Fijar HÚMEDO (en agua)'}
        </button>
        <button
          type="button"
          className="cursor-pointer px-2 py-2 text-xs text-slate-400 underline-offset-2 hover:text-slate-200 hover:underline disabled:opacity-50"
          disabled={ocupado != null || deFabrica}
          onClick={() => onRestablecer(zona.id)}
        >
          Restablecer
        </button>
      </div>

      {mensaje && (
        <p role="status" className={`mt-2 text-xs ${mensaje.tipo === 'ok' ? 'text-emerald-300' : 'text-rose-300'}`}>
          {mensaje.texto}
        </p>
      )}
    </div>
  )
}

// Calibración de los sensores capacitivos de suelo desde la página (sin reprogramar la placa)
export default function CalibracionSuelo({ ultima, historial, config, setConfig, ahora, abierta = false }) {
  const { ocupado, mensajes, capturar, restablecer } = useCalibracion(setConfig)

  return (
    <details open={abierta} className="group rounded-2xl border border-slate-800 bg-slate-900">
      <summary className="flex cursor-pointer list-none items-center gap-2 p-5 text-base font-semibold text-slate-100">
        <SlidersHorizontal className="h-5 w-5 text-slate-400" />
        Calibración de sensores de suelo
        <span className="ml-auto text-xs font-normal text-slate-500 group-open:hidden">Mostrar</span>
      </summary>

      <div className="space-y-4 px-5 pb-5">
        <p className="text-sm text-slate-400">
          El sensor entrega un número (lectura cruda) y la placa lo convierte a porcentaje con dos puntos de referencia:
          el valor con el sensor en el aire (0 %) y con el sensor en agua (100 %). Si cambias o mueves un sensor, ajusta
          estos puntos aquí.
        </p>

        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-300">
          <li>Saca el sensor del sustrato y déjalo en el aire, sin tocar la parte metálica. Espera unos 3 min (la placa envía una lectura por minuto).</li>
          <li>Pulsa <strong>Fijar SECO</strong> cuando la lectura se vea estable.</li>
          <li>
            Sumerge el sensor en un vaso con agua <strong>solo hasta la línea marcada</strong>: la parte electrónica no
            debe mojarse. Espera otros 3 min.
          </li>
          <li>Pulsa <strong>Fijar HÚMEDO</strong>, devuelve el sensor a la planta y la placa usará los valores nuevos en menos de 30 s.</li>
        </ol>

        <div className="grid gap-4 md:grid-cols-2">
          {ZONAS.map((zona) => (
            <BloqueZona
              key={zona.id}
              zona={zona}
              ultima={ultima}
              historial={historial}
              config={config}
              ocupado={ocupado}
              mensaje={mensajes[zona.id]}
              onCapturar={capturar}
              onRestablecer={restablecer}
              ahora={ahora}
            />
          ))}
        </div>

        <p className="text-xs text-slate-500">
          Porcentaje = (lectura − seco) ÷ (húmedo − seco) × 100. Las gráficas anteriores no se recalculan: sus
          porcentajes corresponden a la calibración de ese momento. Tras recalibrar, conviene revisar los umbrales de
          riego.
        </p>
      </div>
    </details>
  )
}
