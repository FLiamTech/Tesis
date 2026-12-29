import { useState } from 'react'
import { Cloud, FlaskConical, Sprout } from 'lucide-react'
import { CO2, RANGO_TEMP_SUELO, SUSTRATO_A_TIPO, SUSTRATO_COMO_SE_MIDE, TDS, TDS_FERT, TIPOS_SUELO, ZONAS } from '../constantes.js'
import { estadoCO2, estadoSuelo, estadoTds, estadoTempSuelo, hace, parsearFecha, umbrales } from '../utils.js'
import { Etiqueta, Pista } from './ui.jsx'
import { Fila, TarjetaMedida, Valor } from './TarjetasSensores.jsx'

const ESPERA_MAX_MS = 150 * 1000 // la placa consulta la configuración cada 30 s, mide y envía al terminar; pasado esto se da por perdida

function TarjetaCO2({ ultima }) {
  const valor = ultima?.co2_ppm
  const tieneValor = valor != null
  const estado = tieneValor ? estadoCO2(valor) : null

  return (
    <TarjetaMedida titulo="CO₂ equivalente (aprox.)" icono={Cloud} colorIcono="text-violet-400">
      <Fila>
        <Valor texto={tieneValor ? `${valor.toFixed(0)} ppm` : '--'} color="text-violet-400" />
        {estado && <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>}
      </Fila>
      <div className="mt-4">
        <Pista
          valor={tieneValor ? valor : null}
          desde={300}
          hasta={2000}
          ideal={[300, CO2.optimo]}
          riesgo={[CO2.alto, 2000]}
          tono={estado?.tono}
          extremos={['Aire fresco', 'Cargado']}
          descripcion="CO2 equivalente del aire del invernadero"
        />
      </div>
      <p className="mt-2 text-xs text-slate-400">
        {tieneValor
          ? `Sobre ${CO2.alto} ppm conviene ventilar`
          : 'Sin lectura: el sensor MQ-135 no responde o aún se calienta'}
      </p>
      <p className="mt-1 text-[11px] text-slate-500">Estimación con MQ-135; no reemplaza a un sensor de CO₂ real.</p>
    </TarjetaMedida>
  )
}

function TarjetaSustrato({ zona, ultima, calidad, config, ahora }) {
  const temp = ultima?.[`temp_suelo_${zona.id}`]
  const tieneTemp = temp != null
  const estadoTemp = tieneTemp ? estadoTempSuelo(temp) : null

  const humedad = ultima?.[`humedad_${zona.id}`]
  const tieneHumedad = humedad != null
  const { min, max } = umbrales(config, zona.id)
  const estadoHum = tieneHumedad ? estadoSuelo(humedad, min, max) : null

  // El tipo lo calcula la placa; si no lo manda (placa antigua) se usa el diagnóstico de drenaje del backend
  const sustrato = calidad?.sustrato?.[zona.id]
  const claveTipo = ultima?.[`tipo_suelo_${zona.id}`] ?? (sustrato ? SUSTRATO_A_TIPO[sustrato.clase] : null)
  const tipo = claveTipo ? (TIPOS_SUELO[claveTipo] ?? { titulo: claveTipo, que: '', consejo: '' }) : null
  const apto = ultima?.[`apto_suelo_${zona.id}`] ?? (claveTipo ? claveTipo.startsWith('FRANCO') : null)
  const tonoTipo = apto === false ? 'alerta' : 'ok'

  return (
    <TarjetaMedida titulo={`Suelo ${zona.nombre} · ${zona.variedad}`} icono={Sprout} colorIcono="text-lime-400">
      <Fila>
        <Valor texto={tieneTemp ? `${temp.toFixed(1)} °C` : '--'} color="text-lime-400" />
        {estadoTemp && <Etiqueta tono={estadoTemp.tono}>{estadoTemp.texto}</Etiqueta>}
      </Fila>
      <p className="mt-1 text-xs text-slate-400">
        {tieneTemp
          ? `Temperatura de raíz · referencia ${RANGO_TEMP_SUELO.min}–${RANGO_TEMP_SUELO.max} °C`
          : 'Sin lectura de la sonda DS18B20'}
      </p>

      <div className="mt-3">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="text-slate-400">Humedad del suelo</span>
          <span className="flex items-center gap-2">
            <span className="font-semibold text-sky-300">{tieneHumedad ? `${humedad.toFixed(0)} %` : '--'}</span>
            {estadoHum && <Etiqueta tono={estadoHum.tono}>{estadoHum.texto}</Etiqueta>}
          </span>
        </div>
        <Pista
          valor={tieneHumedad ? humedad : null}
          ideal={[min, max]}
          tono={estadoHum?.tono}
          extremos={['Seco', 'Húmedo']}
          descripcion={`Humedad del suelo de ${zona.nombre}, franja ideal de ${min} a ${max} por ciento`}
        />
      </div>

      <div className="mt-3 border-t border-slate-800 pt-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-200">Tipo de suelo</span>
          {tipo ? (
            <>
              <Etiqueta tono={tonoTipo}>{tipo.titulo}</Etiqueta>
              {apto != null && <Etiqueta tono={tonoTipo}>{apto ? 'Apto' : 'No apto'}</Etiqueta>}
            </>
          ) : (
            <Etiqueta tono="info">Sin datos</Etiqueta>
          )}
        </div>
        {tipo ? (
          <>
            <p className="mt-1.5 text-slate-400">{tipo.que}</p>
            {tipo.consejo && <p className="mt-1 text-slate-400">{tipo.consejo}</p>}
            {sustrato && (
              <p className="mt-1 text-[11px] text-slate-500">
                Último riego evaluado: perdió {sustrato.tasa.toFixed(2)} % de humedad por minuto (
                {hace(parsearFecha(sustrato.timestamp).getTime(), ahora)}).
              </p>
            )}
          </>
        ) : (
          <p className="mt-1.5 text-slate-500">La placa aún no envió el tipo de suelo de esta zona.</p>
        )}
        <details className="mt-1 text-[11px] text-slate-500">
          <summary className="cursor-pointer text-slate-400">¿Cómo se determina?</summary>
          <p className="mt-1">{SUSTRATO_COMO_SE_MIDE} Es una tendencia estimada, no un análisis de laboratorio.</p>
        </details>
      </div>
    </TarjetaMedida>
  )
}

function TarjetaTds({ calidad, ahora, enviando, error, onMedir }) {
  const [tipo, setTipo] = useState('agua')
  const tds = calidad?.tds
  const solicitud = calidad?.tds_solicitud
  const estado = tds ? estadoTds(tds.ppm, tds.tipo) : null

  const solicitadaMs = solicitud?.solicitada_en ? parsearFecha(solicitud.solicitada_en).getTime() : null
  const enCurso = Boolean(solicitud?.pendiente && solicitadaMs && ahora - solicitadaMs < ESPERA_MAX_MS)
  const sinRespuesta = Boolean(solicitud?.pendiente) && !enCurso

  const opciones = [
    { id: 'agua', texto: 'Agua sola' },
    { id: 'fertilizante', texto: 'Con fertilizante' },
  ]

  return (
    <TarjetaMedida titulo="Calidad del agua (TDS)" icono={FlaskConical} colorIcono="text-cyan-400">
      <Fila>
        <Valor texto={tds ? `${tds.ppm.toFixed(0)} ppm` : '--'} color="text-cyan-400" />
        {estado && <Etiqueta tono={estado.tono}>{estado.texto}</Etiqueta>}
      </Fila>
      <div className="mt-4">
        {tds?.tipo === 'fertilizante' ? (
          <Pista
            valor={tds.ppm}
            desde={0}
            hasta={TDS_FERT.escala}
            ideal={[TDS_FERT.suave, TDS_FERT.optimo]}
            riesgo={[TDS_FERT.limite, TDS_FERT.escala]}
            tono={estado?.tono}
            extremos={['Suave', 'Muy fuerte']}
            descripcion="Sólidos disueltos de la solución con fertilizante"
          />
        ) : (
          <Pista
            valor={tds ? tds.ppm : null}
            desde={0}
            hasta={1000}
            ideal={[0, TDS.bueno]}
            riesgo={[TDS.alto, 1000]}
            tono={estado?.tono}
            extremos={['Pura', 'Salina']}
            descripcion="Sólidos disueltos totales del agua del tanque"
          />
        )}
      </div>
      <p className="mt-2 text-xs text-slate-400">
        {tds
          ? `${tds.ec_us_cm != null ? `${tds.ec_us_cm.toFixed(0)} µS/cm · ` : ''}medido ${hace(parsearFecha(tds.timestamp).getTime(), ahora)}`
          : 'Aún no hay mediciones del tanque'}
      </p>
      <p className="mt-1 text-[11px] text-slate-500">
        {tds?.tipo === 'fertilizante'
          ? `Con fertilizante: ${TDS_FERT.suave}–${TDS_FERT.optimo} ppm dosis óptima; desde ${TDS_FERT.limite} ppm (${TDS_FERT.limite * 2} µS/cm) sobre el límite para rosas (referencia provisional).`
          : `Agua de riego: hasta ${TDS.bueno} ppm buena, sobre ${TDS.alto} ppm riesgo de sales (referencia provisional).`}
      </p>

      <div className="mt-3 border-t border-slate-800 pt-3">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Qué se va a medir">
          {opciones.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={tipo === o.id}
              onClick={() => setTipo(o.id)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                tipo === o.id
                  ? 'border-cyan-400 bg-cyan-400/15 text-cyan-200'
                  : 'border-slate-700 text-slate-400 hover:border-slate-500'
              }`}
            >
              {o.texto}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={enviando || enCurso}
          onClick={() => onMedir(tipo)}
          className="mt-2 w-full rounded-xl bg-cyan-500 px-3 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {enCurso ? 'Midiendo… (puede tardar hasta 1–2 min)' : 'Medir ahora'}
        </button>
        {sinRespuesta && !error && (
          <p role="status" className="mt-2 text-xs text-amber-300">
            La placa no respondió a la última solicitud. Revisa que esté conectada e inténtalo de nuevo.
          </p>
        )}
        {error && (
          <p role="status" className="mt-2 text-xs text-rose-300">
            {error}
          </p>
        )}
      </div>
    </TarjetaMedida>
  )
}

export default function TarjetasCalidad({ ultima, calidad, config, ahora, enviando, error, onMedir }) {
  return (
    <section aria-label="Aire, agua y sustrato" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <TarjetaCO2 ultima={ultima} />
      {ZONAS.map((zona) => (
        <TarjetaSustrato key={zona.id} zona={zona} ultima={ultima} calidad={calidad} config={config} ahora={ahora} />
      ))}
      <TarjetaTds calidad={calidad} ahora={ahora} enviando={enviando} error={error} onMedir={onMedir} />
    </section>
  )
}
