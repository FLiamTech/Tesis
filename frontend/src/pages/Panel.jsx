import CalibracionSuelo from '../components/CalibracionSuelo.jsx'
import GraficaAmbiente from '../components/GraficaAmbiente.jsx'
import PanelAutomatico from '../components/PanelAutomatico.jsx'
import PanelManual from '../components/PanelManual.jsx'
import PanelVentilador from '../components/PanelVentilador.jsx'
import ResumenEstado from '../components/ResumenEstado.jsx'
import SelectorModo from '../components/SelectorModo.jsx'
import TarjetasCalidad from '../components/TarjetasCalidad.jsx'
import TarjetasSensores from '../components/TarjetasSensores.jsx'
import BalanceRiego from '../components/BalanceRiego.jsx'
import Fertilizante from '../components/Fertilizante.jsx'
import IrA from '../components/IrA.jsx'
import SensorSueloRS485 from '../components/SensorSueloRS485.jsx'
import useCalidad from '../hooks/useCalidad.js'
import useRiego from '../hooks/useRiego.js'

export default function Panel({ datos }) {
  const { ultima, historial, tramos, conectado, config, setConfig, guardando, mensaje, ahora } = datos
  const { guardarConfiguracion, cambiarModo, alternarBomba, detenerBombas, fijarVentilador } = datos
  const esAuto = config.modo_operacion === 'AUTO'
  const { calidad, enviando, error: errorTds, solicitarTds, recargar } = useCalidad()
  const riego = useRiego()

  return (
    <div id="inicio-panel" className="space-y-6">
      <IrA />
      <section id="estado" className="scroll-mt-4 space-y-6">
        <ResumenEstado ultima={ultima} config={config} conectado={conectado} ahora={ahora} />
        <TarjetasSensores ultima={ultima} config={config} />
      </section>
      <section id="agua" className="scroll-mt-4 space-y-6">
      <TarjetasCalidad
        ultima={ultima}
        calidad={calidad}
        config={config}
        ahora={ahora}
        enviando={enviando}
        error={errorTds}
        onMedir={solicitarTds}
      />
      <SensorSueloRS485 ultima={ultima} calidad={calidad} historial={historial} ahora={ahora} />
      <Fertilizante enviando={enviando} errorMedicion={errorTds} onMedir={solicitarTds} alCambiar={recargar} />
      </section>

      <section id="riego" className="scroll-mt-4 space-y-6">
      <div className="space-y-3">
        <SelectorModo modo={config.modo_operacion} deshabilitado={guardando} onCambiar={cambiarModo} />
        {mensaje && (
          <p
            role="status"
            className={`rounded-xl border px-4 py-2 text-sm ${
              mensaje.tipo === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {mensaje.texto}
          </p>
        )}
      </div>

      {esAuto && <BalanceRiego riego={riego} />}

      {esAuto ? (
        <PanelAutomatico
          ultima={ultima}
          historial={historial}
          tramos={tramos}
          config={config}
          setConfig={setConfig}
          guardando={guardando}
          onGuardar={guardarConfiguracion}
        />
      ) : (
        <PanelManual
          ultima={ultima}
          tramos={tramos}
          config={config}
          ahora={ahora}
          guardando={guardando}
          onAlternar={alternarBomba}
          onDetenerTodas={detenerBombas}
        />
      )}

      </section>

      <section id="ventilador" className="scroll-mt-4">
      <PanelVentilador
        ultima={ultima}
        config={config}
        setConfig={setConfig}
        guardando={guardando}
        onGuardar={guardarConfiguracion}
        onFijar={fijarVentilador}
      />

      </section>

      <section id="calibracion" className="scroll-mt-4">
        <CalibracionSuelo ultima={ultima} historial={historial} config={config} setConfig={setConfig} ahora={ahora} />
      </section>

      <section id="graficas" className="scroll-mt-4">
        <GraficaAmbiente historial={historial} tramosVentilador={tramos.ventilador} />
      </section>
    </div>
  )
}
