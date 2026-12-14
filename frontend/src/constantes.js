// El prototipo tiene 2 zonas. Cada zona = 1 variedad = 1 sensor capacitivo de suelo = 1 bomba de 12 V
// que riega 2 plantas. Si cambia el cableado, solo hay que editar esta lista.
// Los umbrales recomendados vienen del Capítulo 2 de la tesis.
export const ZONAS = [
  {
    id: 'a',
    nombre: 'Zona A',
    variedad: 'Freedom',
    descripcion: 'Rosa roja',
    plantas: 2,
    recomendado: { min: 40, max: 60 },
  },
  {
    id: 'b',
    nombre: 'Zona B',
    variedad: 'Mondial',
    descripcion: 'Rosa blanca',
    plantas: 2,
    recomendado: { min: 45, max: 65 },
  },
]

export const RANGO_TEMPERATURA = { min: 18, max: 25 }
export const UMBRAL_HONGOS = 80

// Nivel del tanque (HC-SR04 convertido a %). Por debajo de "critico" se bloquea el riego.
export const TANQUE = { bajo: 20, critico: 10 }

// El ventilador se apaga a (umbral - histéresis) para que no encienda y apague sin parar
export const HISTERESIS_VENTILADOR = 2

// Mientras el equipo decide si el ventilador podrá activarse a mano, los botones quedan ocultos.
// Poner en true para mostrarlos (el backend y el simulador ya lo soportan).
export const VENTILADOR_MANUAL_HABILITADO = false

export const INTERVALO_REFRESCO_MS = 4000
export const LECTURAS_HISTORIAL = 60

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
