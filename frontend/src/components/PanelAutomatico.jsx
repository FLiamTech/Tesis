import { Bot, Flower2 } from 'lucide-react'
import { ZONAS } from '../constantes.js'
import { umbrales } from '../utils.js'
import FormularioUmbrales from './FormularioUmbrales.jsx'
import GraficaSuelo from './GraficaSuelo.jsx'
import MedidorHisteresis from './MedidorHisteresis.jsx'
import { Tarjeta } from './ui.jsx'

function TarjetaZonaAuto({ zona, ultima, historial, tramos, config, setConfig, guardando, onGuardar }) {
  const { min, max } = umbrales(config, zona.id)
  const colorFlor = zona.variedad === 'Freedom' ? 'text-rose-500' : 'text-stone-100'

  return (
    <Tarjeta className="h-full">
      <div className="mb-3 flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-800">
          <Flower2 className={`h-6 w-6 ${colorFlor}`} />
        </span>
        <div>
          <h3 className="font-semibold text-slate-100">
            {zona.nombre} · {zona.variedad}
          </h3>
          <p className="text-xs text-slate-400">
            {zona.descripcion} · {zona.plantas} plantas · Bomba {zona.id.toUpperCase()}
          </p>
        </div>
      </div>

      <p className="text-sm text-slate-400">
        La fórmula decide cuánta agua recibe la zona. El sensor la corrige: si el suelo baja de{' '}
        <strong className="text-sky-300">{min}%</strong> riega de emergencia, y desde{' '}
        <strong className="text-emerald-300">{max}%</strong> no riega aunque el cálculo lo pida.
      </p>
      <MedidorHisteresis
        valor={ultima?.[`humedad_${zona.id}`]}
        min={min}
        max={max}
        regando={Boolean(ultima?.[`bomba_${zona.id}`])}
      />

      <h4 className="mb-1 mt-6 text-sm font-semibold text-slate-100">¿Cómo ha cambiado la humedad?</h4>
      <GraficaSuelo
        historial={historial}
        tramos={tramos[zona.id]}
        clave={`humedad_${zona.id}`}
        claveBomba={`bomba_${zona.id}`}
        min={min}
        max={max}
      />

      <div className="mt-6 border-t border-slate-800 pt-5">
        <FormularioUmbrales zona={zona} config={config} setConfig={setConfig} guardando={guardando} onGuardar={onGuardar} />
      </div>
    </Tarjeta>
  )
}

export default function PanelAutomatico({ ultima, historial, tramos, config, setConfig, guardando, onGuardar }) {
  return (
    <div className="space-y-4">
      <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
        <Bot className="h-5 w-5 text-emerald-400" />
        Riego automático por zona
      </h2>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {ZONAS.map((zona) => (
          <TarjetaZonaAuto
            key={zona.id}
            zona={zona}
            ultima={ultima}
            historial={historial}
            tramos={tramos}
            config={config}
            setConfig={setConfig}
            guardando={guardando}
            onGuardar={onGuardar}
          />
        ))}
      </div>
    </div>
  )
}
