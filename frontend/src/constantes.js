// El prototipo tiene 2 zonas. Cada zona = 1 variedad = 1 sensor capacitivo de suelo = 1 bomba de 12 V
// que riega 2 plantas. Si cambia el cableado, solo hay que editar esta lista.
// Los umbrales recomendados coinciden con los del firmware completo (invernadero_completo.ino).
export const ZONAS = [
  {
    id: 'a',
    nombre: 'Zona A',
    variedad: 'Freedom',
    descripcion: 'Rosa roja',
    plantas: 2,
    recomendado: { min: 40, max: 75 },
  },
  {
    id: 'b',
    nombre: 'Zona B',
    variedad: 'Mondial',
    descripcion: 'Rosa blanca',
    plantas: 2,
    recomendado: { min: 65, max: 80 },
  },
]

export const RANGO_TEMPERATURA = { min: 18, max: 25 }
export const UMBRAL_HONGOS = 80

// Sensores añadidos en v3.6.0. Los rangos son de REFERENCIA PROVISIONAL: contrastarlos con bibliografía
// de rosas antes de citarlos en la tesis. Si se cambian aquí, cambiar también las constantes del backend.
export const RANGO_TEMP_SUELO = { min: 16, max: 25 } // °C en la zona de raíces
export const CO2 = { optimo: 900, alto: 1250 } // ppm equivalentes (MQ-135, aproximado)
// pH del sustrato de rosas que adopta el proyecto (igual que el firmware y el backend). Es una referencia del proyecto.
export const PH_ROSAS = { min: 6.0, max: 6.5 }
export const PH_ROSAS_TEXTO = `${PH_ROSAS.min.toFixed(1)}–${PH_ROSAS.max.toFixed(1)}` // «6.0–6.5» (sin esto JS imprime «6–6.5»)
// Diferencias a partir de las cuales se avisa de revisar un sensor propio frente al industrial (criterio visual, no norma)
export const DIF_REVISAR = { humedad: 5, temperatura: 1.5 }
export const TDS = { bueno: 350, alto: 700 } // ppm del agua de riego (sin fertilizante)
// Solución con fertilizante (ppm TDS = µS/cm / 2): 500–950 ppm es el tramo óptimo del firmware; 1000 ppm (2000 µS/cm) es el límite para rosas
export const TDS_FERT = { suave: 500, optimo: 950, limite: 1000, escala: 2000 }

// Tipos de suelo que calcula la placa (campo tipo_suelo_a/b). Son una TENDENCIA estimada con la humedad
// del sustrato y, tras un riego, con su velocidad de drenaje: no es un análisis de textura de laboratorio.
export const TIPOS_SUELO = {
  ARIDO: {
    titulo: 'Árido',
    que: 'Muy seco: el sustrato casi no tiene agua disponible para las raíces.',
    consejo: 'Hidratar y mezclar materia orgánica (turba o humus de lombriz) para que retenga agua.',
  },
  ARENOSO: {
    titulo: 'Arenoso',
    que: 'El agua se escurre rápido y retiene poca agua y pocos nutrientes.',
    consejo: 'Mezclar fibra de coco, turba o humus para que retenga más, o regar con más frecuencia.',
  },
  'FRANCO-ARENOSO': {
    titulo: 'Franco-arenoso',
    que: 'Suelo ligero con buena aireación, aunque se seca con relativa rapidez.',
    consejo: 'Apto, pero necesita riegos más frecuentes.',
  },
  'FRANCO-ORGANICO': {
    titulo: 'Franco-orgánico',
    que: 'Retiene la humedad suficiente y deja salir el exceso: buena porosidad y retención.',
    consejo: 'Es el comportamiento que busca el cultivo de rosas. Mantener el fertirriego.',
  },
  ARCILLOSO: {
    titulo: 'Arcilloso',
    que: 'Retiene demasiada agua y drena mal: riesgo de encharcamiento y poco oxígeno en la raíz.',
    consejo: 'Reducir el riego y mezclar perlita o cascarilla de arroz para airear.',
  },
}

// Si la placa es antigua y solo manda el drenaje, la clase del backend se traduce al tipo equivalente
export const SUSTRATO_A_TIPO = { rapido: 'ARENOSO', equilibrado: 'FRANCO-ORGANICO', lento: 'ARCILLOSO' }
export const SUSTRATO_COMO_SE_MIDE =
  'Mientras no haya un riego evaluado, el tipo se estima con la humedad actual del suelo, por eso puede cambiar al secarse o regarse. ' +
  'Pasados 15 min de un riego se confirma con la velocidad a la que baja la humedad: muy rápido tiende a arenoso, casi nada tiende a arcilloso.'

// Calibración de los sensores de suelo (lectura cruda del ADC en aire seco / en agua). Deben coincidir con el .ino y el backend.
// Valores de fábrica: los mismos del firmware v3.14 y del backend (alineados contra el sensor industrial RS485)
export const CALIBRACION_FABRICA = { suelo_seco_a: 1752, suelo_humedo_a: 860, suelo_seco_b: 1490, suelo_humedo_b: 595 }
export const CAL_DISPERSION_MAX = 100 // cuentas: lecturas dentro de este margen cuentan como estables
export const CAL_MIN_MUESTRAS = 3 // lecturas estables seguidas que pide el servidor (~3 min con una lectura por minuto)

// Nivel del tanque (HC-SR04 convertido a %). Por debajo de "critico" se bloquea el riego.
export const TANQUE = { bajo: 20, critico: 10 }

// El ventilador se apaga a (umbral - histéresis) para que no encienda y apague sin parar
export const HISTERESIS_VENTILADOR = 1

// Mientras el equipo decide si el ventilador podrá activarse a mano, los botones quedan ocultos.
// Poner en true para mostrarlos (el backend y el simulador ya lo soportan).
export const VENTILADOR_MANUAL_HABILITADO = false

// La placa envía una lectura por minuto (ahorro de datos del hotspot), así que la página consulta cada 15 s y,
// cuando hay una lectura nueva, pide solo lo que falta del historial.
export const INTERVALO_REFRESCO_MS = 15000
export const LECTURAS_HISTORIAL = 60 // 1 hora de historial con una lectura por minuto
// Sin lecturas nuevas durante este tiempo (3 envíos perdidos) la placa se muestra como «Sin conexión»
export const SIN_SENAL_MS = 3 * 60 * 1000

// Etiquetas rápidas para describir el estado de las plantas en el Historial
// (los ids deben coincidir con ETIQUETAS_VALIDAS del backend)
export const ETIQUETAS_PLANTA = [
  { id: 'buen_crecimiento', texto: 'Buen crecimiento', tono: 'bueno' },
  { id: 'botones_nuevos', texto: 'Botones nuevos', tono: 'bueno' },
  { id: 'floracion', texto: 'Floración', tono: 'bueno' },
  { id: 'hojas_amarillas', texto: 'Hojas amarillas', tono: 'malo' },
  { id: 'manchas', texto: 'Manchas', tono: 'malo' },
  { id: 'hongos', texto: 'Hongos', tono: 'malo' },
  { id: 'plaga', texto: 'Plaga', tono: 'malo' },
  { id: 'marchitez', texto: 'Marchitez', tono: 'malo' },
]
