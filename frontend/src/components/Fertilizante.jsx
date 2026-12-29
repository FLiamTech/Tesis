import { useState } from 'react'
import { FlaskConical, Info } from 'lucide-react'
import useFertilizante from '../hooks/useFertilizante.js'
import { Tarjeta } from './ui.jsx'

const CAMPO = 'w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none'
const BOTON =
  'cursor-pointer rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-semibold text-slate-100 transition hover:border-cyan-500 disabled:cursor-not-allowed disabled:opacity-50'
const BOTON_PRINCIPAL =
  'cursor-pointer rounded-xl bg-cyan-500 px-3 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50'

const num = (v, d = 0) => (v == null ? '--' : Number(v).toFixed(d))
const unidadTexto = (u) => (u === 'ml' ? 'mL' : 'g')

// Resultado de comparar la medición con la EC esperada para la dosis de la etiqueta
function Verificacion({ guia, enviando, onMedir }) {
  const v = guia.verificacion
  const u = unidadTexto(guia.unidad)
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-300">
        <strong className="text-slate-100">2. Comprueba la mezcla.</strong> Con el fertilizante bien disuelto (unos 5 min) y la sonda
        dentro del tanque, pulsa «Medir con fertilizante».
        {guia.ec_esperada_us != null && (
          <>
            {' '}
            Debería dar cerca de <strong className="text-cyan-300">{num(guia.ec_esperada_us)} µS/cm</strong>
            {guia.ec_agua_us == null && ' (más lo que ya traiga tu agua; mide antes el agua sola para que sea más exacto)'}.
          </>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BOTON} disabled={enviando} onClick={() => onMedir('agua')}>
          Medir agua sola
        </button>
        <button type="button" className={BOTON_PRINCIPAL} disabled={enviando} onClick={() => onMedir('fertilizante')}>
          Medir con fertilizante
        </button>
      </div>

      {v?.estado === 'ok' && (
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
          Mezcla correcta: la sonda marca {num(v.ec_actual_us)} µS/cm y se esperaba {num(guia.ec_esperada_us)}.
        </p>
      )}
      {v?.estado === 'debil' && (
        <p role="status" className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-200">
          Quedó floja ({num(v.ec_actual_us)} µS/cm). Agrega unos <strong>{num(v.extra_cantidad, 1)} {u}</strong> más, mezcla y vuelve a medir.
        </p>
      )}
      {v?.estado === 'fuerte' && (
        <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          Quedó muy fuerte ({num(v.ec_actual_us)} µS/cm). Retira unos <strong>{num(v.litros_reemplazar, 1)} L</strong> de solución y
          complétalos con agua sola; luego vuelve a medir.
        </p>
      )}
      {v?.sobre_limite_rosas && (
        <p className="text-xs text-amber-300">
          La medición supera {num(guia.ec_max_rosas_us)} µS/cm, que es alta para rosas: diluye antes de regar.
        </p>
      )}
      {v?.desactualizada && <p className="text-xs text-amber-300">Esa medición es de hace más de 6 h: vuelve a medir.</p>}
    </div>
  )
}

// El agricultor elige su fertilizante, copia la dosis de la etiqueta y la página dice cuánto poner en el tanque
export default function Fertilizante({ enviando, errorMedicion, onMedir, alCambiar }) {
  const { guia, ocupado, mensaje, guardarParametros } = useFertilizante(alCambiar)
  const [edicion, setEdicion] = useState({})

  if (!guia) {
    return (
      <Tarjeta titulo="Fertilizante del tanque" icono={FlaskConical} colorIcono="text-cyan-400">
        <p className="text-sm text-slate-400">Cargando…</p>
      </Tarjeta>
    )
  }

  const p = guia.parametros
  const tipo = edicion.tipo ?? p.fert_tipo
  const producto = guia.productos.find((x) => x.id === tipo) ?? guia.productos[0]
  const dosis = edicion.dosis ?? String(p.fert_dosis)
  const litros = edicion.litros ?? String(p.tanque_litros)
  const unidad = tipo === 'organico' ? 'ml' : tipo === 'otro' ? (edicion.unidad ?? p.fert_unidad) : 'g'
  const total = Number(dosis) * Number(litros)
  const hayCambios = Object.keys(edicion).length > 0

  const elegirTipo = (x) =>
    setEdicion((a) => ({ ...a, tipo: x.id, dosis: String(x.dosis), unidad: x.unidad }))

  const guardar = async () => {
    const ok = await guardarParametros({
      tanque_litros: Number(litros),
      fert_tipo: tipo,
      fert_dosis: Number(dosis),
      fert_unidad: unidad,
    })
    if (ok) setEdicion({})
  }

  return (
    <Tarjeta titulo="Fertilizante del tanque" icono={FlaskConical} colorIcono="text-cyan-400">
      <p className="mb-3 text-xs text-slate-400">
        Elige tu fertilizante, copia la dosis que dice la etiqueta del envase y la página calcula cuánto poner en el tanque.
      </p>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de fertilizante">
        {guia.productos.map((x) => (
          <button
            key={x.id}
            type="button"
            role="radio"
            aria-checked={tipo === x.id}
            onClick={() => elegirTipo(x)}
            className={`cursor-pointer rounded-xl border px-3 py-2 text-left transition-colors ${
              tipo === x.id ? 'border-cyan-400 bg-cyan-400/10' : 'border-slate-700 hover:border-slate-500'
            }`}
          >
            <span className="block text-sm font-semibold text-slate-100">{x.nombre}</span>
            <span className="block text-xs text-slate-400">{x.ejemplo}</span>
          </button>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-slate-400" htmlFor="fert-dosis">
            Dosis de la etiqueta ({unidadTexto(unidad)} por litro)
          </label>
          <input id="fert-dosis" type="number" min="0.1" max="50" step="0.1" value={dosis} onChange={(e) => setEdicion((a) => ({ ...a, dosis: e.target.value }))} className={CAMPO} />
        </div>
        {tipo === 'otro' && (
          <div>
            <label className="mb-1 block text-xs text-slate-400" htmlFor="fert-unidad">
              El producto es
            </label>
            <select id="fert-unidad" value={unidad} onChange={(e) => setEdicion((a) => ({ ...a, unidad: e.target.value }))} className={CAMPO}>
              <option value="g">En polvo (gramos)</option>
              <option value="ml">Líquido (mL)</option>
            </select>
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs text-slate-400" htmlFor="fert-litros">
            Agua del tanque (litros)
          </label>
          <input id="fert-litros" type="number" min="1" max="1000" step="0.5" value={litros} onChange={(e) => setEdicion((a) => ({ ...a, litros: e.target.value }))} className={CAMPO} />
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3">
        <p className="text-sm text-slate-300">
          <strong className="text-slate-100">1. Pon en el tanque</strong>
        </p>
        <p className="mt-1 text-2xl font-bold text-cyan-300">
          {Number.isFinite(total) && total > 0 ? `${total.toFixed(total < 10 ? 1 : 0)} ${unidadTexto(unidad)}` : '--'}
        </p>
        <p className="text-xs text-slate-400">
          de «{producto.nombre.toLowerCase()}» en {litros || '--'} L de agua ({dosis || '--'} {unidadTexto(unidad)}/L).
        </p>
        {hayCambios && <p className="mt-1 text-xs text-amber-300">Pulsa «Guardar» para que la página use estos valores. Hasta entonces no se muestra la comprobación de la mezcla, porque usaría la dosis y los litros anteriores.</p>}
      </div>
      <div className="mt-3">
        <button type="button" className={BOTON} disabled={ocupado != null || !hayCambios} onClick={guardar}>
          {ocupado === 'parametros' ? 'Guardando…' : 'Guardar'}
        </button>
      </div>

      {guia.aviso_sales && (
        <p role="status" className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          Con esta dosis la conductividad esperada es de unos {num(guia.ec_esperada_us)} µS/cm, sobre el límite de{' '}
          {num(guia.ec_max_rosas_us)} para rosas. Revisa la dosis de la etiqueta.
        </p>
      )}

      <div className="mt-4 space-y-3 border-t border-slate-800 pt-4">
        {guia.verificable ? (
          <Verificacion
            guia={hayCambios ? { ...guia, verificacion: null, ec_esperada_us: null } : guia}
            enviando={enviando}
            onMedir={onMedir}
          />
        ) : (
          <p className="flex items-start gap-2 text-xs text-slate-400">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
            Los fertilizantes orgánicos líquidos no se pueden comprobar con la sonda: aportan pocas sales que conduzcan. Usa la dosis
            de la etiqueta y observa la planta.
          </p>
        )}
      </div>

      {errorMedicion && (
        <p role="status" className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {errorMedicion}
        </p>
      )}
      {mensaje && (
        <p
          role="status"
          className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
            mensaje.tipo === 'ok' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {mensaje.texto}
        </p>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
        La conductividad mide la cantidad total de sales, no qué nutrientes hay. Los valores de referencia son aproximados.
      </p>
    </Tarjeta>
  )
}
