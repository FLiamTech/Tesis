import { useState } from 'react'
import { API_URL } from './api.js'

function mensajeDeError(datos, estado) {
  // FastAPI devuelve detail como texto en errores propios y como lista en errores de validación
  if (Array.isArray(datos?.detail)) return datos.detail[0]?.msg || 'Datos inválidos'
  if (datos?.detail) return datos.detail
  return `Error ${estado}`
}

export default function Login({ onSesionIniciada }) {
  const [modo, setModo] = useState('login') // 'login' | 'registro'
  const [form, setForm] = useState({ nombre: '', email: '', password: '', api_key: '' })
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)

  const esLogin = modo === 'login'
  const cambiar = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }))

  const enviar = async (e) => {
    e.preventDefault()
    setError('')
    setCargando(true)

    const esLogin = modo === 'login'
    const ruta = esLogin ? '/api/auth/login' : '/api/auth/registro'
    const cuerpo = esLogin
      ? { email: form.email, password: form.password }
      : {
          nombre: form.nombre,
          email: form.email,
          password: form.password,
          dispositivo_id: 'modulo_piloto_01',
          api_key: form.api_key,
        }

    try {
      const res = await fetch(`${API_URL}${ruta}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      })
      const datos = await res.json().catch(() => ({}))

      if (!res.ok) {
        throw new Error(mensajeDeError(datos, res.status))
      }

      onSesionIniciada({
        token: datos.token,
        nombre: datos.nombre,
        dispositivos: datos.dispositivos,
      })
    } catch (err) {
      setError(err.message)
    } finally {
      setCargando(false)
    }
  }

  const campo = (name, label, type = 'text') => (
    <label className="block">
      <span className="text-sm text-slate-300">{label}</span>
      <input
        name={name}
        type={type}
        value={form[name]}
        onChange={cambiar}
        required
        className="mt-1 w-full rounded-md bg-slate-800 border border-slate-700 px-3 py-2 text-slate-100 focus:outline-none focus:border-emerald-500"
      />
    </label>
  )

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
      <div className="w-full max-w-sm rounded-xl bg-slate-900 border border-slate-800 p-6 shadow-lg">
        <h1 className="text-xl font-semibold text-slate-100 text-center">Invernadero de Rosas</h1>
        <p className="text-sm text-slate-400 text-center mt-1">
          {esLogin ? 'Inicia sesión para ver tu módulo' : 'Crea una cuenta y vincula tu placa'}
        </p>

        <form onSubmit={enviar} className="mt-6 space-y-4">
          {!esLogin && campo('nombre', 'Nombre')}
          {campo('email', 'Correo', 'email')}
          {campo('password', 'Contraseña', 'password')}
          {!esLogin && campo('api_key', 'Clave de la placa (vinculación)', 'password')}

          {error && (
            <p className="text-sm text-red-400 bg-red-950/50 border border-red-900 rounded-md px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={cargando}
            className="w-full rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2 font-medium text-white transition"
          >
            {cargando ? 'Procesando...' : esLogin ? 'Iniciar sesión' : 'Crear cuenta'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            setModo(esLogin ? 'registro' : 'login')
            setError('')
          }}
          className="mt-4 w-full text-sm text-slate-400 hover:text-slate-200"
        >
          {esLogin ? '¿No tienes cuenta? Regístrate' : '¿Ya tienes cuenta? Inicia sesión'}
        </button>
      </div>
    </div>
  )
}