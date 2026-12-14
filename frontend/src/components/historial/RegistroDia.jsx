import { useState } from 'react'
import { Flower2, NotebookPen } from 'lucide-react'
import { ETIQUETAS_PLANTA, ZONAS } from '../../constantes.js'
import { Tarjeta } from '../ui.jsx'
import Estrellas from './Estrellas.jsx'

const TONOS = {
  bueno: 'border-emerald-500 bg-emerald-500/15 text-emerald-300',
  malo: 'border-rose-500 bg-rose-500/15 text-rose-300',
}

// Valoración, etiquetas y observaciones del usuario para un día. Se crea con key={fecha}.
export default function RegistroDia({ registro, guardando, mensaje, onGuardar }) {
  const [borrador, setBorrador] = useState(registro)

  const poner = (campo, valor) => setBorrador((actual) => ({ ...actual, [campo]: valor }))
  const alternarEtiqueta = (zonaId, etiqueta) => {
    const campo = `etiquetas_${zonaId}`
    const actuales = borrador[campo]
    poner(campo, actuales.includes(etiqueta) ? actuales.filter((e) => e !== etiqueta) : [...actuales, etiqueta])
  }

  return (
    <Tarjeta titulo="¿Cómo estuvieron las plantas?" icono={NotebookPen} colorIcono="text-amber-400">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {ZONAS.map((zona) => (
          <div key={zona.id} className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="mb-3 flex items-center gap-3">
              <Flower2 className={`h-6 w-6 ${zona.variedad === 'Freedom' ? 'text-rose-500' : 'text-stone-100'}`} />
              <div>
                <p className="text-sm font-semibold text-slate-100">
                  {zona.nombre} · {zona.variedad}
                </p>
                <p className="text-xs text-slate-400">{zona.plantas} plantas</p>
              </div>
            </div>

            <Estrellas
              valor={borrador[`valoracion_${zona.id}`]}
              onCambiar={(n) => poner(`valoracion_${zona.id}`, n)}
              etiqueta={`Valoración de ${zona.nombre}`}
            />

            <div className="mt-3 flex flex-wrap gap-1.5">
              {ETIQUETAS_PLANTA.map(({ id, texto, tono }) => {
                const activa = borrador[`etiquetas_${zona.id}`].includes(id)
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={activa}
                    onClick={() => alternarEtiqueta(zona.id, id)}
                    className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                      activa ? TONOS[tono] : 'border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    {texto}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      <label className="mb-1.5 mt-5 block text-xs text-slate-400" htmlFor="observacion">
        Observaciones del día
      </label>
      <textarea
        id="observacion"
        rows={3}
        maxLength={1000}
        value={borrador.observacion}
        onChange={(e) => poner('observacion', e.target.value)}
        placeholder="Ej.: se notan manchas en las hojas bajas de Mondial, se ventiló más temprano…"
        className="w-full resize-y rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
      />

      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => onGuardar(borrador)}
          disabled={guardando}
          className="cursor-pointer rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {guardando ? 'Guardando...' : 'Guardar registro'}
        </button>
        {mensaje && (
          <span role="status" className={`text-sm ${mensaje.tipo === 'ok' ? 'text-emerald-300' : 'text-rose-300'}`}>
            {mensaje.texto}
          </span>
        )}
      </div>
    </Tarjeta>
  )
}
