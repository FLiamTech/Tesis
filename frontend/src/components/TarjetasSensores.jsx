import { Droplets, Fan, Sun, Thermometer, Waves, Wind } from 'lucide-react'
import { RANGO_TEMPERATURA, TANQUE, UMBRAL_HONGOS, ZONAS } from '../constantes.js'
import {
  estadoHumedadAire,
  estadoLuz,
  estadoSuelo,
  estadoTanque,
  estadoTemperatura,
  umbrales,
} from '../utils.js'
import { Etiqueta, Pista } from './ui.jsx'

export function TarjetaMedida({ titulo, icono: Icono, colorIcono, children }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
      <div className="mb-2 flex items-start justify-between gap-2 text-sm text-slate-400">
        <span>{titulo}</span>
        <Icono className={`h-5 w-5 shrink-0 ${colorIcono}`} />
      </div>
      {children}
    </div>
  )
}

export function Valor({ texto, color }) {
  return <span className={`text-2xl font-bold sm:text-3xl ${color}`}>{texto}</span>
}

// Valor grande y, al lado o debajo según el ancho, su estado en palabras
export function Fila({ children }) {
  return <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1">{children}</div>
}

// Línea de estado de un actuador (bomba o ventilador) dentro de una tarjeta
function EstadoActuador({ activo, textoActivo, textoReposo, sinDatos }) {
  return (
    <div className="mt-2 flex items-center gap-2 text-xs text-slate-300">
      {activo && (
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-sky-400" />
        </span>
      )}
      {sinDatos ? 'Sin datos' : activo ? textoActivo : textoReposo}
    </div>
  )
}

function TarjetaSuelo({ zona, ultima, config }) {
  const { min, max } = umbrales(config, zona.id)
  const valor = ultima?.[`humedad_${zona.id}`]
  const tieneValor = valor != null
  const estado = tieneValor ? estadoSuelo(valor, min, max) : null

  return (
    <TarjetaMedida
      titulo={`Suelo ${zona.nombre} · ${zona.variedad}`}
      icono={Droplets}
      colorIcono="text-sky-400"
    >
      <Fila>
        <Valor texto={tieneValor ? `${valor.toFixed(1)}%` : '--'} color="text-sky-400" />
        {estado && <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>}
      </Fila>
      <div className="mt-4">
        <Pista
          valor={tieneValor ? valor : null}
          ideal={[min, max]}
          tono={estado?.tono}
          extremos={['Seco', 'Mojado']}
          descripcion={`Humedad del suelo de ${zona.nombre}, franja ideal de ${min} a ${max} por ciento`}
        />
      </div>
      <p className="mt-2 text-xs text-slate-400">
        Franja ideal: {min}% – {max}%
      </p>
      <EstadoActuador
        activo={Boolean(ultima?.[`bomba_${zona.id}`])}
        textoActivo={`Bomba ${zona.id.toUpperCase()} regando`}
        textoReposo={`Bomba ${zona.id.toUpperCase()} en reposo`}
        sinDatos={!ultima}
      />
    </TarjetaMedida>
  )
}

function TarjetaTanque({ ultima }) {
  const valor = ultima?.nivel_tanque
  const tieneValor = valor != null
  const estado = tieneValor ? estadoTanque(valor) : null

  return (
    <TarjetaMedida titulo="Tanque de agua" icono={Waves} colorIcono="text-cyan-400">
      <Fila>
        <Valor texto={tieneValor ? `${valor.toFixed(0)}%` : '--'} color="text-cyan-400" />
        {estado && <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>}
      </Fila>
      <div className="mt-4">
        <Pista
          valor={tieneValor ? valor : null}
          riesgo={[0, TANQUE.bajo]}
          tono={estado?.tono}
          extremos={['Vacío', 'Lleno']}
          descripcion="Nivel del tanque de agua"
        />
      </div>
      <p className="mt-2 text-xs text-slate-400">Con {TANQUE.critico}% o menos las bombas se bloquean</p>
    </TarjetaMedida>
  )
}

function TarjetaTemperatura({ ultima, config }) {
  const valor = ultima?.temperatura
  const estado = ultima ? estadoTemperatura(valor) : null

  return (
    <TarjetaMedida titulo="Temperatura ambiente" icono={Thermometer} colorIcono="text-orange-400">
      <Fila>
        <Valor texto={ultima ? `${valor.toFixed(1)} °C` : '--'} color="text-orange-400" />
        {estado && <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>}
      </Fila>
      <div className="mt-4">
        <Pista
          valor={valor}
          desde={10}
          hasta={35}
          ideal={[RANGO_TEMPERATURA.min, RANGO_TEMPERATURA.max]}
          tono={estado?.tono}
          extremos={['Frío', 'Calor']}
          descripcion="Temperatura ambiente"
        />
      </div>
      <p className="mt-2 text-xs text-slate-400">
        Rango óptimo: {RANGO_TEMPERATURA.min} °C – {RANGO_TEMPERATURA.max} °C
      </p>
      <div className="mt-2 flex items-center gap-2 text-xs text-slate-300">
        <Fan className={`h-4 w-4 ${ultima?.ventilador ? 'animate-spin text-sky-400' : 'text-slate-500'}`} />
        {!ultima
          ? 'Sin datos'
          : ultima.ventilador
            ? 'Ventilador encendido'
            : `Ventilador apagado (enciende sobre ${config.temp_ventilador} °C)`}
      </div>
    </TarjetaMedida>
  )
}

function TarjetaHumedadAire({ ultima }) {
  const valor = ultima?.humedad_aire
  const estado = ultima ? estadoHumedadAire(valor) : null

  return (
    <TarjetaMedida titulo="Humedad del aire" icono={Wind} colorIcono="text-teal-400">
      <Fila>
        <Valor texto={ultima ? `${valor.toFixed(1)}%` : '--'} color="text-teal-400" />
        {estado && <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>}
      </Fila>
      <div className="mt-4">
        <Pista
          valor={valor}
          desde={40}
          hasta={100}
          riesgo={[UMBRAL_HONGOS, 100]}
          tono={estado?.tono}
          extremos={['Seco', 'Saturado']}
          descripcion="Humedad relativa del aire"
        />
      </div>
      <p className="mt-2 text-xs text-slate-400">Sobre {UMBRAL_HONGOS}% aumenta el riesgo de hongos</p>
    </TarjetaMedida>
  )
}

function TarjetaLuz({ ultima }) {
  const valor = ultima?.luz
  const tieneValor = valor != null
  const estado = tieneValor ? estadoLuz(valor) : null

  return (
    <TarjetaMedida titulo="Luz (fotocelda)" icono={Sun} colorIcono="text-amber-400">
      <Fila>
        <Valor texto={tieneValor ? `${valor.toFixed(0)}%` : '--'} color="text-amber-400" />
        {estado && <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>}
      </Fila>
      <div className="mt-4">
        <Pista
          valor={tieneValor ? valor : null}
          tono={estado?.tono}
          extremos={['Oscuro', 'Soleado']}
          descripcion="Luz que recibe el invernadero"
        />
      </div>
      <p className="mt-2 text-xs text-slate-400">Intensidad de luz que recibe el cultivo</p>
    </TarjetaMedida>
  )
}

export default function TarjetasSensores({ ultima, config }) {
  return (
    <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
      {ZONAS.map((zona) => (
        <TarjetaSuelo key={zona.id} zona={zona} ultima={ultima} config={config} />
      ))}
      <TarjetaTanque ultima={ultima} />
      <TarjetaTemperatura ultima={ultima} config={config} />
      <TarjetaHumedadAire ultima={ultima} />
      <TarjetaLuz ultima={ultima} />
    </section>
  )
}
