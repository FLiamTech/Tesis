import { CO2, PH_ROSAS, PH_ROSAS_TEXTO, RANGO_TEMP_SUELO, RANGO_TEMPERATURA, TANQUE, TDS, TDS_FERT, UMBRAL_HONGOS, ZONAS } from './constantes.js'

export const limitar = (valor, minimo, maximo) => Math.min(maximo, Math.max(minimo, valor))

export function buscarZona(id) {
  return ZONAS.find((zona) => zona.id === id) ?? null
}

// El backend devuelve fechas en UTC, a veces sin la "Z" final
export function parsearFecha(iso) {
  if (!iso) return null
  const conZona = iso.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(iso)
  return new Date(conZona ? iso : `${iso}Z`)
}

function aFecha(valor) {
  return typeof valor === 'string' ? parsearFecha(valor) : new Date(valor)
}

export function formatearHora(valor) {
  if (valor == null) return '--:--:--'
  return aFecha(valor).toLocaleTimeString('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function formatearHoraCorta(valor) {
  if (valor == null) return '--:--'
  return aFecha(valor).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })
}

// Etiquetas del eje de tiempo en 24 h; con segundos cuando la ventana es corta para que no se repitan
export function formatoEje(duracionMs) {
  const opciones = { hour: '2-digit', minute: '2-digit', hour12: false }
  if (duracionMs < 10 * 60 * 1000) opciones.second = '2-digit'
  return (valor) => aFecha(valor).toLocaleTimeString('es-EC', opciones)
}

export function hace(ms, ahora) {
  const segundos = Math.max(0, Math.round((ahora - ms) / 1000))
  if (segundos < 10) return 'hace unos segundos'
  if (segundos < 60) return `hace ${segundos} s`
  const minutos = Math.round(segundos / 60)
  if (minutos < 60) return `hace ${minutos} min`
  return `hace ${Math.round(minutos / 60)} h`
}

export function formatearDuracion(ms) {
  const segundos = Math.max(0, Math.round(ms / 1000))
  if (segundos < 60) return `${segundos} s`
  const minutos = Math.floor(segundos / 60)
  const resto = segundos % 60
  return resto ? `${minutos} min ${resto} s` : `${minutos} min`
}

const aNumero = (valor) => (valor == null ? null : Number(valor))

// Unifica el formato de una lectura. Las lecturas antiguas (un solo sensor y "valvula_activa")
// se interpretan como Zona A para que el historial viejo no rompa la página.
export function normalizarLectura(item) {
  const t = parsearFecha(item.timestamp).getTime()
  return {
    ...item,
    t,
    hora: formatearHora(t),
    humedad_a: aNumero(item.humedad_suelo_a ?? item.humedad_suelo),
    humedad_b: aNumero(item.humedad_suelo_b),
    bomba_a: Boolean(item.bomba_a ?? item.valvula_activa),
    bomba_b: Boolean(item.bomba_b),
    ventilador: Boolean(item.ventilador),
    luz: aNumero(item.luz),
    nivel_tanque: aNumero(item.nivel_tanque),
    co2_ppm: aNumero(item.co2_ppm),
    temp_suelo_a: aNumero(item.temp_suelo_a),
    temp_suelo_b: aNumero(item.temp_suelo_b),
    ph_suelo: aNumero(item.ph_suelo),
    humedad_rs485: aNumero(item.humedad_rs485),
    temp_rs485: aNumero(item.temp_rs485),
  }
}

// Umbrales de una zona a partir de la configuración plana del backend
export function umbrales(config, zonaId) {
  return { min: Number(config[`humedad_min_${zonaId}`]), max: Number(config[`humedad_max_${zonaId}`]) }
}

// Convierte la serie de lecturas en tramos "encendido" de un actuador.
// claveActivo: 'bomba_a' | 'bomba_b' | 'ventilador'; claveValor: campo que se resume (ej. 'humedad_a')
export function calcularTramos(lecturas, claveActivo, claveValor) {
  const tramos = []
  let actual = null

  for (const lectura of lecturas) {
    const valor = claveValor ? lectura[claveValor] : null
    if (lectura[claveActivo]) {
      if (!actual) {
        actual = { inicio: lectura.t, fin: lectura.t, modo: lectura.modo, valorInicio: valor, valorFin: valor, enCurso: true }
      } else {
        actual.fin = lectura.t
        actual.valorFin = valor
      }
    } else if (actual) {
      actual.fin = lectura.t
      actual.valorFin = valor
      actual.enCurso = false
      tramos.push(actual)
      actual = null
    }
  }

  if (actual) tramos.push(actual)
  return tramos
}

// Estados en palabras simples. "tono" decide el color: ok, alerta, peligro, info
export function estadoSuelo(valor, min, max) {
  if (valor < min) return { texto: 'Seco', tono: 'alerta' }
  if (valor > max) return { texto: 'Húmedo', tono: 'info' }
  return { texto: 'Ideal', tono: 'ok' }
}

export function estadoTemperatura(valor) {
  if (valor < RANGO_TEMPERATURA.min) return { texto: 'Fría', tono: 'info' }
  if (valor > RANGO_TEMPERATURA.max) return { texto: 'Calor', tono: 'alerta' }
  return { texto: 'Óptima', tono: 'ok' }
}

export function estadoHumedadAire(valor) {
  if (valor > UMBRAL_HONGOS) return { texto: 'Riesgo de hongos', tono: 'peligro' }
  return { texto: 'Saludable', tono: 'ok' }
}

export function estadoLuz(valor) {
  if (valor < 5) return { texto: 'Noche', tono: 'info' }
  if (valor < 35) return { texto: 'Poca luz', tono: 'alerta' }
  return { texto: 'Buena luz', tono: 'ok' }
}

export function estadoTanque(valor) {
  if (valor <= TANQUE.critico) return { texto: 'Vacío', tono: 'peligro' }
  if (valor <= TANQUE.bajo) return { texto: 'Bajo', tono: 'alerta' }
  return { texto: 'Normal', tono: 'ok' }
}

export function estadoCO2(valor) {
  if (valor > CO2.alto) return { texto: 'Alto', tono: 'peligro' }
  if (valor > CO2.optimo) return { texto: 'Elevado', tono: 'alerta' }
  return { texto: 'Normal', tono: 'ok' }
}

export function estadoPh(valor) {
  if (valor < PH_ROSAS.min) return { texto: 'Ácido', tono: 'alerta' }
  if (valor > PH_ROSAS.max) return { texto: 'Alcalino', tono: 'alerta' }
  return { texto: 'Óptimo', tono: 'ok' }
}

export function estadoTempSuelo(valor) {
  if (valor < RANGO_TEMP_SUELO.min) return { texto: 'Fría', tono: 'info' }
  if (valor > RANGO_TEMP_SUELO.max) return { texto: 'Cálida', tono: 'alerta' }
  return { texto: 'Óptima', tono: 'ok' }
}

// Agua sola: se clasifica como agua de riego. Con fertilizante el TDS sube a propósito, así que se clasifica con otra escala (dosis)
export function estadoTds(ppm, tipo) {
  if (tipo === 'fertilizante') {
    if (ppm >= TDS_FERT.limite) return { texto: 'Muy fuerte', tono: 'peligro' }
    if (ppm > TDS_FERT.optimo) return { texto: 'Fuerte', tono: 'alerta' }
    if (ppm >= TDS_FERT.suave) return { texto: 'Dosis óptima', tono: 'ok' }
    return { texto: 'Dosis suave', tono: 'info' }
  }
  if (ppm > TDS.alto) return { texto: 'Salina', tono: 'peligro' }
  if (ppm > TDS.bueno) return { texto: 'Atención', tono: 'alerta' }
  return { texto: 'Buena', tono: 'ok' }
}

export function calcularAlertas(ultima, config) {
  if (!ultima) return []
  const alertas = []

  if (ultima.nivel_tanque != null) {
    if (ultima.nivel_tanque <= TANQUE.critico) {
      alertas.push(
        `Tanque de agua casi vacío (${ultima.nivel_tanque.toFixed(0)} %): las bombas quedan bloqueadas hasta rellenarlo.`,
      )
    } else if (ultima.nivel_tanque <= TANQUE.bajo) {
      alertas.push(`El tanque de agua está bajo (${ultima.nivel_tanque.toFixed(0)} %). Conviene rellenarlo pronto.`)
    }
  }
  if (ultima.humedad_aire > UMBRAL_HONGOS) {
    alertas.push(
      `Humedad del aire en ${ultima.humedad_aire.toFixed(0)} %: condiciones favorables para hongos (Botrytis y mildeo).`,
    )
  }
  if (ultima.temperatura < RANGO_TEMPERATURA.min || ultima.temperatura > RANGO_TEMPERATURA.max) {
    alertas.push(
      `Temperatura de ${ultima.temperatura.toFixed(1)} °C, fuera del rango ideal (${RANGO_TEMPERATURA.min}–${RANGO_TEMPERATURA.max} °C).`,
    )
  }
  if (ultima.co2_ppm != null && ultima.co2_ppm > CO2.alto) {
    alertas.push(`CO₂ equivalente en ${ultima.co2_ppm.toFixed(0)} ppm (aproximado): conviene ventilar el invernadero.`)
  }
  if (ultima.ph_suelo != null && (ultima.ph_suelo < PH_ROSAS.min || ultima.ph_suelo > PH_ROSAS.max)) {
    alertas.push(
      `pH del suelo en ${ultima.ph_suelo.toFixed(1)}, fuera del rango de referencia para rosas (${PH_ROSAS_TEXTO}).`,
    )
  }
  for (const zona of ZONAS) {
    const t = ultima[`temp_suelo_${zona.id}`]
    if (t != null && (t < RANGO_TEMP_SUELO.min || t > RANGO_TEMP_SUELO.max)) {
      alertas.push(
        `${zona.nombre}: el suelo está a ${t.toFixed(1)} °C, fuera del rango de referencia (${RANGO_TEMP_SUELO.min}–${RANGO_TEMP_SUELO.max} °C).`,
      )
    }
  }
  if (config.modo_operacion === 'MANUAL') {
    for (const zona of ZONAS) {
      const humedad = ultima[`humedad_${zona.id}`]
      if (humedad != null && humedad < umbrales(config, zona.id).min) {
        alertas.push(
          `${zona.nombre} (${zona.variedad}) está seca (${humedad.toFixed(0)} %) y en modo manual no se riega sola.`,
        )
      }
    }
  }
  return alertas
}

// Humedad (%) que daría una lectura cruda con una calibración dada: la misma regla de tres que usa la placa
export function porcentajeConCalibracion(crudo, seco, humedo) {
  if (seco === humedo) return null
  return Math.round(limitar(((crudo - seco) / (humedo - seco)) * 100, 0, 100))
}

// Racha estable más reciente de una serie de lecturas crudas (la última es la más nueva): cuántas lecturas
// seguidas caben en un margen de "tolerancia" cuentas. Es el mismo criterio que usa el servidor al calibrar.
export function rachaEstable(valores, tolerancia) {
  let minimo = Infinity
  let maximo = -Infinity
  let n = 0
  for (let i = valores.length - 1; i >= 0; i--) {
    const nuevoMin = Math.min(minimo, valores[i])
    const nuevoMax = Math.max(maximo, valores[i])
    if (nuevoMax - nuevoMin > tolerancia) break
    minimo = nuevoMin
    maximo = nuevoMax
    n++
  }
  return { n, dispersion: n > 0 ? maximo - minimo : 0 }
}
