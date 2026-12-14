import CalendarioMes from '../components/historial/CalendarioMes.jsx'
import DetalleDia from '../components/historial/DetalleDia.jsx'
import RegistroDia from '../components/historial/RegistroDia.jsx'
import useHistorial from '../hooks/useHistorial.js'

// Calendario con el estado de cada día + detalle del día elegido + valoración del usuario
export default function Historial() {
  const h = useHistorial()

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      <div className="lg:col-span-2">
        <CalendarioMes
          mes={h.mes}
          onCambiarMes={h.setMes}
          dias={h.dias}
          error={h.errorMes}
          seleccionado={h.dia}
          onElegir={h.setDia}
        />
      </div>

      <div className="space-y-6 lg:col-span-3">
        {h.errorDia && (
          <p className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
            No se pudo cargar el detalle de este día.
          </p>
        )}
        {!h.detalle && !h.errorDia && (
          <p className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-sm text-slate-400">Cargando día…</p>
        )}
        {h.detalle && (
          <>
            <DetalleDia fecha={h.dia} detalle={h.detalle} />
            <RegistroDia
              key={h.dia}
              registro={h.detalle.registro}
              guardando={h.guardando}
              mensaje={h.mensaje}
              onGuardar={(registro) => h.guardarRegistro(h.dia, registro)}
            />
          </>
        )}
      </div>
    </div>
  )
}
