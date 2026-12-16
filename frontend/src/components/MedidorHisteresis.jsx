import { estadoSuelo, limitar } from '../utils.js'
import { Pista } from './ui.jsx'

// Muestra en un solo vistazo la regla del modo automático: "piso (riego de emergencia) y techo (no riega)"
export default function MedidorHisteresis({ valor, min, max, regando }) {
  const posicion = (v) => `${limitar(v, 0, 100)}%`
  const estado = valor != null ? estadoSuelo(valor, min, max) : null

  let frase = 'Esperando lecturas del módulo…'
  if (valor != null) {
    if (regando) frase = `Regando una dosis… se detiene al terminarla o al llegar a ${max}%`
    else if (valor >= max) frase = `Suelo sobre el techo (${max}%): no se riega aunque el cálculo lo pida`
    else if (valor < min) frase = `El suelo bajó de ${min}%: riego de emergencia en curso o por iniciar`
    else frase = `En espera: riega por balance hídrico, en dosis pequeñas, cuando se acumula la necesidad`
  }

  return (
    <div className="mt-6">
      <div className="relative pt-9">
        {/* "Piso" termina en su marca y "Techo" empieza en la suya, así nunca se pisan */}
        <div className="absolute top-0 flex -translate-x-full flex-col items-end" style={{ left: posicion(min) }}>
          <span className="whitespace-nowrap pr-1.5 text-[11px] font-medium text-sky-300">Piso · {min}%</span>
          <span className="block h-3 w-px bg-sky-400/70" />
        </div>
        <div className="absolute top-0 flex flex-col items-start" style={{ left: posicion(max) }}>
          <span className="whitespace-nowrap pl-1.5 text-[11px] font-medium text-emerald-300">Techo · {max}%</span>
          <span className="block h-3 w-px bg-emerald-400/70" />
        </div>
        <Pista
          valor={valor}
          ideal={[min, max]}
          tono={estado?.tono}
          extremos={['0% · Seco', '100% · Mojado']}
          descripcion={`Humedad del suelo entre ${min} y ${max} por ciento`}
        />
      </div>
      <p className="mt-3 text-sm font-medium text-slate-200">{frase}</p>
    </div>
  )
}
