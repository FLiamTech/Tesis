import { useState } from 'react'
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronRight, Cpu, KeyRound, LogOut, User } from 'lucide-react'
import { Etiqueta, Tarjeta } from '../components/ui.jsx'
import usePerfil from '../hooks/usePerfil.js'
import { formatearDuracion, parsearFecha } from '../utils.js'

const CAMPO =
  'w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none'
const BOTON =
  'cursor-pointer rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50'

function fechaLarga(iso) {
  return iso ? parsearFecha(iso).toLocaleDateString('es-EC', { day: 'numeric', month: 'long', year: 'numeric' }) : '--'
}

function Resultado({ resultado }) {
  if (!resultado) return null
  return (
    <p role="status" className={`mt-3 text-sm ${resultado.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
      {resultado.texto}
    </p>
  )
}

function FormularioNombre({ nombreActual, onGuardar }) {
  const [nombre, setNombre] = useState(nombreActual)
  const [resultado, setResultado] = useState(null)
  const [enviando, setEnviando] = useState(false)

  const enviar = async (e) => {
    e.preventDefault()
    setEnviando(true)
    setResultado(await onGuardar(nombre.trim()))
    setEnviando(false)
  }

  return (
    <form onSubmit={enviar}>
      <label htmlFor="perfil-nombre" className="mb-1.5 block text-xs text-slate-400">
        Nombre
      </label>
      <div className="flex gap-2">
        <input
          id="perfil-nombre"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          minLength={2}
          maxLength={60}
          required
          className={CAMPO}
        />
        <button type="submit" disabled={enviando || nombre.trim() === nombreActual} className={BOTON}>
          Guardar
        </button>
      </div>
      <Resultado resultado={resultado} />
    </form>
  )
}

// La contraseña queda oculta hasta que la persona decide cambiarla
function SeccionPassword({ onCambiar }) {
  const [abierto, setAbierto] = useState(false)
  const [actual, setActual] = useState('')
  const [nueva, setNueva] = useState('')
  const [repetida, setRepetida] = useState('')
  const [resultado, setResultado] = useState(null)
  const [enviando, setEnviando] = useState(false)

  const cerrar = () => {
    setAbierto(false)
    setActual('')
    setNueva('')
    setRepetida('')
  }

  const enviar = async (e) => {
    e.preventDefault()
    if (nueva !== repetida) {
      setResultado({ ok: false, texto: 'Las contraseñas nuevas no coinciden.' })
      return
    }
    setEnviando(true)
    const res = await onCambiar(actual, nueva)
    setResultado(res)
    setEnviando(false)
    if (res.ok) cerrar()
  }

  if (!abierto) {
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            setResultado(null)
            setAbierto(true)
          }}
          className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm font-medium text-slate-200 transition hover:border-slate-700"
        >
          <span className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-amber-400" />
            Cambiar contraseña
          </span>
          <ChevronRight className="h-4 w-4 text-slate-500" />
        </button>
        <Resultado resultado={resultado} />
      </div>
    )
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <div>
        <label htmlFor="pw-actual" className="mb-1.5 block text-xs text-slate-400">
          Contraseña actual
        </label>
        <input
          id="pw-actual"
          type="password"
          autoComplete="current-password"
          value={actual}
          onChange={(e) => setActual(e.target.value)}
          required
          className={CAMPO}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="pw-nueva" className="mb-1.5 block text-xs text-slate-400">
            Nueva (mínimo 8 caracteres)
          </label>
          <input
            id="pw-nueva"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            value={nueva}
            onChange={(e) => setNueva(e.target.value)}
            required
            className={CAMPO}
          />
        </div>
        <div>
          <label htmlFor="pw-repetir" className="mb-1.5 block text-xs text-slate-400">
            Repite la nueva
          </label>
          <input
            id="pw-repetir"
            type="password"
            autoComplete="new-password"
            value={repetida}
            onChange={(e) => setRepetida(e.target.value)}
            required
            className={CAMPO}
          />
        </div>
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={enviando} className={BOTON}>
          {enviando ? 'Guardando...' : 'Cambiar contraseña'}
        </button>
        <button
          type="button"
          onClick={cerrar}
          className="cursor-pointer rounded-xl border border-slate-700 px-5 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-slate-800"
        >
          Cancelar
        </button>
      </div>
      <Resultado resultado={resultado} />
    </form>
  )
}

const minutos = (m) => formatearDuracion(Math.round(m * 60) * 1000)

function Cifra({ titulo, valor }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
      <p className="text-xs text-slate-400">{titulo}</p>
      <p className="mt-0.5 text-sm font-bold text-slate-100">{valor}</p>
    </div>
  )
}

// Resumen compacto de hoy; el detalle completo está en Historial
function ResumenHoy({ resumen, onVerHistorial }) {
  let cuerpo
  if (resumen === undefined) {
    cuerpo = <p className="text-sm text-slate-400">Cargando…</p>
  } else if (resumen === null) {
    cuerpo = <p className="text-sm text-rose-300">No se pudo cargar el resumen.</p>
  } else if (resumen.lecturas === 0) {
    cuerpo = <p className="text-sm text-slate-400">Todavía no hay lecturas hoy.</p>
  } else {
    const ok = resumen.atenciones.length === 0
    cuerpo = (
      <>
        <div
          className={`mb-3 flex gap-2 rounded-xl border p-3 text-sm ${
            ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
          }`}
        >
          {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{ok ? 'Todo en orden hoy.' : resumen.atenciones.join(' · ')}</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Cifra titulo="Temperatura" valor={`${resumen.temp_min}–${resumen.temp_max} °C`} />
          <Cifra titulo="Humedad del aire" valor={`${resumen.hr_prom} %`} />
          <Cifra titulo="Riego Freedom · Mondial" valor={`${minutos(resumen.riego_a_min)} · ${minutos(resumen.riego_b_min)}`} />
          <Cifra titulo="Ventilador" valor={minutos(resumen.ventilador_min)} />
        </div>
      </>
    )
  }

  return (
    <Tarjeta titulo="Resumen de hoy" icono={CalendarDays} colorIcono="text-sky-400">
      {cuerpo}
      <button
        type="button"
        onClick={onVerHistorial}
        className="mt-3 cursor-pointer text-xs font-medium text-sky-300 underline-offset-2 hover:underline"
      >
        Ver el detalle en Historial →
      </button>
    </Tarjeta>
  )
}

export default function Perfil({ sesion, datos, onNombreCambiado, onCerrarSesion, onVerHistorial }) {
  const { perfil, resumenHoy, errorCarga, guardarNombre, cambiarPassword } = usePerfil(onNombreCambiado)
  const nombre = perfil?.nombre ?? sesion.nombre
  const dispositivos = perfil?.dispositivos ?? sesion.dispositivos ?? []

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center gap-4 rounded-3xl bg-linear-to-br from-emerald-600 to-teal-800 p-6 text-white shadow-lg">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/20 text-2xl font-bold">
          {nombre?.[0]?.toUpperCase() ?? '?'}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold">{nombre}</h2>
          <p className="truncate text-sm text-white/85">{perfil?.email ?? 'Cargando…'}</p>
          {perfil?.creado_en && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-white/75">
              <CalendarDays className="h-3.5 w-3.5" />
              Cuenta creada el {fechaLarga(perfil.creado_en)}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onCerrarSesion}
          className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold transition hover:bg-white/25"
        >
          <LogOut className="h-4 w-4" />
          Cerrar sesión
        </button>
      </section>

      {errorCarga && (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">
          No se pudieron cargar los datos de la cuenta.
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Tarjeta titulo="Datos de la cuenta" icono={User} colorIcono="text-emerald-400">
          <FormularioNombre nombreActual={nombre} onGuardar={guardarNombre} />
          <div className="mt-4">
            <p className="mb-1.5 text-xs text-slate-400">Correo (no se puede cambiar)</p>
            <p className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-300">
              {perfil?.email ?? '--'}
            </p>
          </div>
          <div className="mt-5 border-t border-slate-800 pt-5">
            <SeccionPassword onCambiar={cambiarPassword} />
          </div>
        </Tarjeta>

        <div className="space-y-6">
          <Tarjeta titulo="Mis dispositivos" icono={Cpu} colorIcono="text-sky-400">
            <ul className="space-y-2">
              {dispositivos.map((id, i) => (
                <li key={id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-4 py-3">
                  <span className="font-mono text-sm text-slate-200">{id}</span>
                  {i === 0 && <Etiqueta tono={datos.conectado ? 'ok' : 'peligro'}>{datos.conectado ? 'En línea' : 'Sin conexión'}</Etiqueta>}
                </li>
              ))}
            </ul>
          </Tarjeta>

          <ResumenHoy resumen={resumenHoy} onVerHistorial={onVerHistorial} />
        </div>
      </div>
    </div>
  )
}