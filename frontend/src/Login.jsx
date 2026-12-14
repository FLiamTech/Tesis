import { useEffect, useState } from 'react'
import { API_URL } from './api.js'

const ESPERA_REENVIO_S = 60

function mensajeDeError(datos, estado) {
  // FastAPI devuelve detail como texto en errores propios y como lista en errores de validación
  if (Array.isArray(datos?.detail)) return datos.detail[0]?.msg || 'Datos inválidos'
  if (datos?.detail) return datos.detail
  return `Error ${estado}`
}

async function llamar(ruta, cuerpo) {
  try {
    const res = await fetch(`${API_URL}${ruta}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    })
    const datos = await res.json().catch(() => ({}))
    return { ok: res.ok, estado: res.status, datos }
  } catch {
    return { ok: false, estado: 0, datos: { detail: 'No se pudo conectar con el servidor.' } }
  }
}

const CLASE_INPUT =
  'mt-1 w-full rounded-md bg-slate-800 border border-slate-700 px-3 py-2 text-slate-100 focus:outline-none focus:border-emerald-500'
const CLASE_BOTON =
  'w-full rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2 font-medium text-white transition cursor-pointer'
const CLASE_ENLACE = 'mt-3 w-full cursor-pointer text-sm text-slate-400 hover:text-slate-200'

const SUBTITULOS = {
  login: 'Inicia sesión para ver tu módulo',
  registro: 'Crea una cuenta y vincula tu placa',
  codigo: 'Verifica tu correo',
  olvide: 'Recupera tu contraseña',
  restablecer: 'Crea tu nueva contraseña',
}

export default function Login({ onSesionIniciada }) {
  const [vista, setVista] = useState('login') // login | registro | codigo | olvide | restablecer
  const [form, setForm] = useState({ nombre: '', email: '', password: '', api_key: '', codigo: '', nueva: '', repetida: '' })
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [cargando, setCargando] = useState(false)
  const [espera, setEspera] = useState(0) // segundos que faltan para poder reenviar el código

  useEffect(() => {
    if (espera <= 0) return undefined
    const id = setTimeout(() => setEspera((s) => s - 1), 1000)
    return () => clearTimeout(id)
  }, [espera])

  const cambiar = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }))
  const email = form.email.trim()

  const irA = (nuevaVista, mensajeAviso = '') => {
    setVista(nuevaVista)
    setError('')
    setAviso(mensajeAviso)
  }

  // Envuelve cada envío de formulario: limpia mensajes, muestra "procesando" y captura errores de red
  const enviar = (accion) => async (e) => {
    e.preventDefault()
    setError('')
    setAviso('')
    setCargando(true)
    await accion()
    setCargando(false)
  }

  const iniciarSesion = enviar(async () => {
    const r = await llamar('/api/auth/login', { email, password: form.password })
    if (r.ok) return onSesionIniciada(r.datos)

    if (r.estado === 403 && r.datos.detail === 'correo_no_verificado') {
      // Cuenta creada pero sin verificar: se manda un código nuevo y se pasa a la pantalla del código
      await llamar('/api/auth/reenviar-codigo', { email })
      setEspera(ESPERA_REENVIO_S)
      return irA('codigo', 'Tu correo aún no está verificado. Te enviamos un código nuevo.')
    }
    setError(mensajeDeError(r.datos, r.estado))
    return undefined
  })

  const registrar = enviar(async () => {
    const r = await llamar('/api/auth/registro', {
      nombre: form.nombre,
      email,
      password: form.password,
      dispositivo_id: 'modulo_piloto_01',
      api_key: form.api_key,
    })
    if (!r.ok) return setError(mensajeDeError(r.datos, r.estado))
    setEspera(ESPERA_REENVIO_S)
    return irA('codigo', `Te enviamos un código de 6 dígitos a ${r.datos.email}.`)
  })

  const verificar = enviar(async () => {
    const r = await llamar('/api/auth/verificar-correo', { email, codigo: form.codigo.trim() })
    if (r.ok) return onSesionIniciada(r.datos)
    return setError(mensajeDeError(r.datos, r.estado))
  })

  const pedirRecuperacion = enviar(async () => {
    const r = await llamar('/api/auth/olvide-password', { email })
    if (!r.ok) return setError(mensajeDeError(r.datos, r.estado))
    setEspera(ESPERA_REENVIO_S)
    return irA('restablecer', 'Si el correo está registrado, te enviamos un código de 6 dígitos.')
  })

  const restablecer = enviar(async () => {
    if (form.nueva !== form.repetida) return setError('Las contraseñas nuevas no coinciden.')
    const r = await llamar('/api/auth/restablecer-password', { email, codigo: form.codigo.trim(), nueva: form.nueva })
    if (!r.ok) return setError(mensajeDeError(r.datos, r.estado))
    setForm((f) => ({ ...f, password: '', codigo: '', nueva: '', repetida: '' }))
    return irA('login', 'Contraseña actualizada. Ya puedes iniciar sesión.')
  })

  const reenviar = async () => {
    setError('')
    setCargando(true)
    const ruta = vista === 'codigo' ? '/api/auth/reenviar-codigo' : '/api/auth/olvide-password'
    const r = await llamar(ruta, { email })
    setCargando(false)
    if (!r.ok) return setError(mensajeDeError(r.datos, r.estado))
    setEspera(ESPERA_REENVIO_S)
    return setAviso('Si la cuenta existe, te enviamos un código nuevo.')
  }

  const campo = (name, label, type = 'text', extra = {}) => (
    <label className="block">
      <span className="text-sm text-slate-300">{label}</span>
      <input name={name} type={type} value={form[name]} onChange={cambiar} required className={CLASE_INPUT} {...extra} />
    </label>
  )

  const campoCodigo = (
    <label className="block">
      <span className="text-sm text-slate-300">Código de 6 dígitos</span>
      <input
        name="codigo"
        value={form.codigo}
        onChange={(e) => setForm((f) => ({ ...f, codigo: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="000000"
        required
        pattern="\d{6}"
        title="Escribe los 6 dígitos del código"
        className={`${CLASE_INPUT} text-center text-2xl tracking-[0.5em]`}
      />
    </label>
  )

  const botonReenviar = (
    <button
      type="button"
      onClick={reenviar}
      disabled={espera > 0 || cargando}
      className="mt-3 w-full cursor-pointer text-sm text-sky-300 hover:text-sky-200 disabled:cursor-not-allowed disabled:text-slate-500"
    >
      {espera > 0 ? `Reenviar código en ${espera} s` : 'Reenviar código'}
    </button>
  )

  const boton = (texto) => (
    <button type="submit" disabled={cargando} className={CLASE_BOTON}>
      {cargando ? 'Procesando...' : texto}
    </button>
  )

  const enlace = (texto, destino) => (
    <button type="button" onClick={() => irA(destino)} className={CLASE_ENLACE}>
      {texto}
    </button>
  )

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
      <div className="w-full max-w-sm rounded-xl bg-slate-900 border border-slate-800 p-6 shadow-lg">
        <h1 className="text-xl font-semibold text-slate-100 text-center">Invernadero de Rosas</h1>
        <p className="text-sm text-slate-400 text-center mt-1">{SUBTITULOS[vista]}</p>

        {aviso && (
          <p role="status" className="mt-4 text-sm text-emerald-300 bg-emerald-950/50 border border-emerald-900 rounded-md px-3 py-2">
            {aviso}
          </p>
        )}

        {vista === 'login' && (
          <>
            <form onSubmit={iniciarSesion} className="mt-6 space-y-4">
              {campo('email', 'Correo', 'email')}
              {campo('password', 'Contraseña', 'password')}
              {error && <Error texto={error} />}
              {boton('Iniciar sesión')}
            </form>
            {enlace('¿Olvidaste tu contraseña?', 'olvide')}
            {enlace('¿No tienes cuenta? Regístrate', 'registro')}
          </>
        )}

        {vista === 'registro' && (
          <>
            <form onSubmit={registrar} className="mt-6 space-y-4">
              {campo('nombre', 'Nombre')}
              {campo('email', 'Correo', 'email')}
              {campo('password', 'Contraseña (mínimo 8 caracteres)', 'password', { minLength: 8, maxLength: 72 })}
              {campo('api_key', 'Clave de la placa (vinculación)', 'password')}
              {error && <Error texto={error} />}
              {boton('Crear cuenta')}
            </form>
            {enlace('¿Ya tienes cuenta? Inicia sesión', 'login')}
          </>
        )}

        {vista === 'codigo' && (
          <>
            <form onSubmit={verificar} className="mt-6 space-y-4">
              <p className="text-sm text-slate-300">
                Revisa tu correo <strong className="text-slate-100">{email}</strong> (también la carpeta de spam) e ingresa el código.
              </p>
              {campoCodigo}
              {error && <Error texto={error} />}
              {boton('Verificar y entrar')}
            </form>
            {botonReenviar}
            {enlace('Volver al inicio de sesión', 'login')}
          </>
        )}

        {vista === 'olvide' && (
          <>
            <form onSubmit={pedirRecuperacion} className="mt-6 space-y-4">
              <p className="text-sm text-slate-300">Escribe el correo de tu cuenta y te enviaremos un código para crear una contraseña nueva.</p>
              {campo('email', 'Correo', 'email')}
              {error && <Error texto={error} />}
              {boton('Enviar código')}
            </form>
            {enlace('Volver al inicio de sesión', 'login')}
          </>
        )}

        {vista === 'restablecer' && (
          <>
            <form onSubmit={restablecer} className="mt-6 space-y-4">
              <p className="text-sm text-slate-300">
                Código enviado a <strong className="text-slate-100">{email}</strong>.
              </p>
              {campoCodigo}
              {campo('nueva', 'Nueva contraseña (mínimo 8 caracteres)', 'password', { minLength: 8, maxLength: 72, autoComplete: 'new-password' })}
              {campo('repetida', 'Repite la nueva contraseña', 'password', { autoComplete: 'new-password' })}
              {error && <Error texto={error} />}
              {boton('Cambiar contraseña')}
            </form>
            {botonReenviar}
            {enlace('Volver al inicio de sesión', 'login')}
          </>
        )}
      </div>
    </div>
  )
}

function Error({ texto }) {
  return <p className="text-sm text-red-400 bg-red-950/50 border border-red-900 rounded-md px-3 py-2">{texto}</p>
}
