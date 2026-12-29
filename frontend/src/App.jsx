import { useEffect, useState } from 'react'
import { cerrarSesion, guardarSesion, leerSesion } from './api.js'
import BarraNavegacion from './components/BarraNavegacion.jsx'
import Encabezado from './components/Encabezado.jsx'
import useInvernadero from './hooks/useInvernadero.js'
import Login from './Login.jsx'
import Ajustes from './pages/Ajustes.jsx'
import Historial from './pages/Historial.jsx'
import Noticias from './pages/Noticias.jsx'
import Panel from './pages/Panel.jsx'
import Perfil from './pages/Perfil.jsx'

// Raíz: decide entre Login y aplicación según la sesión guardada
export default function App() {
  const [sesion, setSesion] = useState(() => leerSesion())

  // api.js emite este evento cuando el backend responde 401 (token vencido o inválido)
  useEffect(() => {
    const alExpirar = () => setSesion(null)
    window.addEventListener('sesion-expirada', alExpirar)
    return () => window.removeEventListener('sesion-expirada', alExpirar)
  }, [])

  const iniciarSesion = (nuevaSesion) => {
    guardarSesion(nuevaSesion)
    setSesion(nuevaSesion)
  }

  const salir = () => {
    cerrarSesion()
    setSesion(null)
  }

  if (!sesion?.token) return <Login onSesionIniciada={iniciarSesion} />
  const nombreCambiado = (nombre) => {
    const actualizada = { ...sesion, nombre }
    guardarSesion(actualizada)
    setSesion(actualizada)
  }

  return <Aplicacion sesion={sesion} onCerrarSesion={salir} onNombreCambiado={nombreCambiado} />
}

// Encabezado fijo arriba, contenido según la pestaña y menú inferior
function Aplicacion({ sesion, onCerrarSesion, onNombreCambiado }) {
  const [pestana, setPestana] = useState('panel')
  // El hook vive aquí para que los datos sigan actualizándose al cambiar de pestaña
  const datos = useInvernadero()
  const dispositivoId = sesion.dispositivos?.[0] ?? 'modulo_piloto_01'

  return (
    <div className="min-h-screen bg-slate-950 font-sans text-slate-100">
      <div className="mx-auto max-w-6xl space-y-6 p-4 pb-36 md:p-8 md:pb-36">
        <Encabezado
          sesion={sesion}
          dispositivoId={dispositivoId}
          ultima={datos.ultima}
          conectado={datos.conectado}
          onCerrarSesion={onCerrarSesion}
        />

        {pestana === 'panel' && <Panel datos={datos} />}
        {pestana === 'ajustes' && <Ajustes datos={datos} />}
        {pestana === 'historial' && <Historial />}
        {pestana === 'noticias' && <Noticias />}
        {pestana === 'perfil' && (
          <Perfil
            sesion={sesion}
            datos={datos}
            onNombreCambiado={onNombreCambiado}
            onCerrarSesion={onCerrarSesion}
            onVerHistorial={() => setPestana('historial')}
          />
        )}
      </div>

      <BarraNavegacion activa={pestana} onCambiar={setPestana} />
    </div>
  )
}
