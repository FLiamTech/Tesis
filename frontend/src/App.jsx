import { useEffect, useState, useCallback } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
} from 'recharts';
import {
  Droplets,
  Thermometer,
  Wind,
  Power,
  Sliders,
  AlertTriangle,
  Sprout,
  Activity,
  ShieldAlert,
  LogOut,
} from 'lucide-react';

import Login from './Login.jsx';
import { fetchAutenticado, guardarSesion, leerSesion, cerrarSesion } from './api.js';

const PRESETS_VARIEDAD = {
  Freedom: { humedad_min: 40, humedad_max: 60 },
  Mondial: { humedad_min: 45, humedad_max: 65 },
};

// Formatear hora UTC a hora local (HH:MM:SS)
const formatearHora = (isoString) => {
  if (!isoString) return '--:--:--';
  const fecha = new Date(isoString.endsWith('Z') ? isoString : `${isoString}Z`);
  return fecha.toLocaleTimeString('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

// ---------------------------------------------------------------------------
// Componente raíz: decide entre Login y Dashboard según la sesión guardada
// ---------------------------------------------------------------------------
export default function App() {
  const [sesion, setSesion] = useState(() => leerSesion());

  // api.js emite este evento cuando el backend responde 401 (token vencido o inválido)
  useEffect(() => {
    const alExpirar = () => setSesion(null);
    window.addEventListener('sesion-expirada', alExpirar);
    return () => window.removeEventListener('sesion-expirada', alExpirar);
  }, []);

  const handleSesionIniciada = (nuevaSesion) => {
    guardarSesion(nuevaSesion);
    setSesion(nuevaSesion);
  };

  const handleCerrarSesion = () => {
    cerrarSesion();
    setSesion(null);
  };

  if (!sesion?.token) {
    return <Login onSesionIniciada={handleSesionIniciada} />;
  }

  return <Dashboard sesion={sesion} onCerrarSesion={handleCerrarSesion} />;
}

// ---------------------------------------------------------------------------
// Dashboard (solo se monta con sesión válida)
// ---------------------------------------------------------------------------
function Dashboard({ sesion, onCerrarSesion }) {
  // El backend toma el dispositivo desde el usuario autenticado; aquí es solo informativo
  const dispositivoId = sesion.dispositivos?.[0] ?? 'modulo_piloto_01';

  const [ultima, setUltima] = useState(null);
  const [historial, setHistorial] = useState([]);
  const [conectado, setConectado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState('');

  // Estado del formulario de configuración
  const [config, setConfig] = useState({
    variedad: 'Freedom',
    humedad_min: 40,
    humedad_max: 60,
    modo_operacion: 'AUTO',
    valvula_manual: false,
  });

  // Cargar configuración inicial una sola vez
  const cargarConfiguracion = useCallback(async () => {
    try {
      const res = await fetchAutenticado('/api/configuracion');
      if (!res.ok) return;
      const data = await res.json();
      setConfig({
        variedad: data.variedad ?? 'Freedom',
        humedad_min: data.humedad_min ?? 40,
        humedad_max: data.humedad_max ?? 60,
        modo_operacion: data.modo_operacion ?? 'AUTO',
        valvula_manual: data.valvula_manual ?? false,
      });
    } catch (err) {
      console.error('Error cargando configuración:', err);
    }
  }, []);

  // Consultar telemetría en vivo cada 4 segundos
  const cargarTelemetria = useCallback(async () => {
    try {
      const [resUltima, resHist] = await Promise.all([
        fetchAutenticado('/api/lecturas/ultima'),
        fetchAutenticado('/api/lecturas/historial?limite=30'),
      ]);

      if (resUltima.ok) {
        const dataUltima = await resUltima.json();
        setUltima(dataUltima);
        setConectado(true);
      }
      if (resHist.ok) {
        const dataHist = await resHist.json();
        const formateado = dataHist.map((item) => ({
          ...item,
          hora: formatearHora(item.timestamp),
        }));
        setHistorial(formateado);
      }
    } catch (err) {
      console.error('Error de conexión con la API:', err);
      setConectado(false);
    }
  }, []);

  useEffect(() => {
    cargarConfiguracion();
    cargarTelemetria();
    const intervalo = setInterval(cargarTelemetria, 4000);
    return () => clearInterval(intervalo);
  }, [cargarConfiguracion, cargarTelemetria]);

  // Enviar configuración actualizada al backend
  const guardarConfiguracion = async (nuevaConfig) => {
    const payload = nuevaConfig || config;
    if (Number(payload.humedad_min) >= Number(payload.humedad_max)) {
      setMensaje('⚠️ La humedad mínima debe ser menor que la máxima.');
      return;
    }

    setGuardando(true);
    setMensaje('');
    try {
      const res = await fetchAutenticado('/api/configuracion', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          variedad: payload.variedad,
          humedad_min: Number(payload.humedad_min),
          humedad_max: Number(payload.humedad_max),
          modo_operacion: payload.modo_operacion,
          valvula_manual: Boolean(payload.valvula_manual),
        }),
      });

      if (res.ok) {
        setConfig(payload);
        setMensaje('✅ Configuración enviada al nodo IoT.');
        setTimeout(() => setMensaje(''), 3000);
      } else if (res.status === 403) {
        setMensaje('⛔ No tienes permiso sobre este dispositivo.');
      } else if (res.status !== 401) {
        // En 401 api.js ya cierra la sesión y App vuelve al login
        setMensaje('❌ El servidor rechazó la configuración.');
      }
    } catch (err) {
      console.error('Error guardando configuración:', err);
      setMensaje('❌ No se pudo conectar con el servidor.');
    } finally {
      setGuardando(false);
    }
  };

  // Cambiar variedad y cargar sus umbrales sugeridos
  const handleCambiarVariedad = (variedad) => {
    const preset = PRESETS_VARIEDAD[variedad];
    setConfig((prev) => ({
      ...prev,
      variedad,
      humedad_min: preset.humedad_min,
      humedad_max: preset.humedad_max,
    }));
  };

  // Conmutación directa de modo AUTO / MANUAL
  const handleCambiarModo = (nuevoModo) => {
    const actualizado = {
      ...config,
      modo_operacion: nuevoModo,
      valvula_manual: nuevoModo === 'AUTO' ? false : config.valvula_manual,
    };
    guardarConfiguracion(actualizado);
  };

  // Botón manual de emergencia (activa modo MANUAL y conmuta la válvula)
  const handleToggleValvulaManual = () => {
    const actualizado = {
      ...config,
      modo_operacion: 'MANUAL',
      valvula_manual: !config.valvula_manual,
    };
    guardarConfiguracion(actualizado);
  };

  const alertaHongos = ultima && ultima.humedad_aire > 80;
  const alertaTemp = ultima && (ultima.temperatura < 18 || ultima.temperatura > 25);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* ENCABEZADO */}
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-slate-900/80 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-400">
              <Sprout className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-bold tracking-tight">
                Invernadero IoT — Cultivo de Rosas
              </h1>
              <p className="text-sm text-slate-400">
                Nodo: <span className="text-slate-200 font-mono">{dispositivoId}</span> •
                Variedad activa: <span className="text-rose-400 font-semibold">{config.variedad}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 flex-wrap">
            <div className="text-right text-xs text-slate-400">
              <div>Última lectura</div>
              <div className="font-mono text-slate-200 text-sm">
                {ultima ? formatearHora(ultima.timestamp) : 'Esperando datos...'}
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                conectado
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  conectado ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                }`}
              />
              {conectado ? 'En línea' : 'Sin conexión'}
            </span>

            {/* Usuario y cierre de sesión */}
            <div className="flex items-center gap-3 pl-4 border-l border-slate-800">
              <div className="text-right text-xs text-slate-400">
                <div>Sesión</div>
                <div className="text-slate-200 text-sm font-medium">{sesion.nombre}</div>
              </div>
              <button
                onClick={onCerrarSesion}
                title="Cerrar sesión"
                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Cerrar sesión
              </button>
            </div>
          </div>
        </header>

        {/* ALERTAS MICROCLIMÁTICAS */}
        {(alertaHongos || alertaTemp) && (
          <div className="flex flex-col sm:flex-row gap-3">
            {alertaHongos && (
              <div className="flex items-center gap-3 flex-1 bg-amber-500/10 border border-amber-500/40 text-amber-300 px-4 py-3 rounded-xl text-sm">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>
                  <strong>Riesgo fúngico detectado:</strong> Humedad relativa &gt; 80% ({ultima.humedad_aire}%).
                  Condición favorable para <em>Botrytis</em> / <em>Oidium</em>.
                </span>
              </div>
            )}
            {alertaTemp && (
              <div className="flex items-center gap-3 flex-1 bg-rose-500/10 border border-rose-500/40 text-rose-300 px-4 py-3 rounded-xl text-sm">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>
                  <strong>Temperatura fuera de rango óptimo (18–25 °C):</strong> {ultima.temperatura} °C.
                </span>
              </div>
            )}
          </div>
        )}

        {/* TARJETAS EN TIEMPO REAL */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Humedad de Suelo */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <div className="flex items-center justify-between text-slate-400 text-sm mb-2">
              <span>Humedad del Suelo</span>
              <Droplets className="w-5 h-5 text-sky-400" />
            </div>
            <div className="text-3xl font-bold text-sky-400">
              {ultima ? `${ultima.humedad_suelo.toFixed(1)}%` : '--'}
            </div>
            <p className="text-xs text-slate-400 mt-2">
              Banda de histéresis: <span className="text-slate-200">{config.humedad_min}% – {config.humedad_max}%</span>
            </p>
          </div>

          {/* Temperatura */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <div className="flex items-center justify-between text-slate-400 text-sm mb-2">
              <span>Temperatura Ambiente</span>
              <Thermometer className="w-5 h-5 text-orange-400" />
            </div>
            <div className="text-3xl font-bold text-orange-400">
              {ultima ? `${ultima.temperatura.toFixed(1)} °C` : '--'}
            </div>
            <p className="text-xs text-slate-400 mt-2">Rango óptimo diurno: 18 °C – 25 °C</p>
          </div>

          {/* Humedad Relativa */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <div className="flex items-center justify-between text-slate-400 text-sm mb-2">
              <span>Humedad Relativa</span>
              <Wind className="w-5 h-5 text-teal-400" />
            </div>
            <div className="text-3xl font-bold text-teal-400">
              {ultima ? `${ultima.humedad_aire.toFixed(1)}%` : '--'}
            </div>
            <p className="text-xs text-slate-400 mt-2">Umbral preventivo hongos: &lt; 80%</p>
          </div>

          {/* Estado Electroválvula */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <div className="flex items-center justify-between text-slate-400 text-sm mb-2">
              <span>Electroválvula de Riego</span>
              <Power
                className={`w-5 h-5 ${
                  ultima?.valvula_activa ? 'text-emerald-400' : 'text-slate-500'
                }`}
              />
            </div>
            <div
              className={`text-3xl font-bold ${
                ultima?.valvula_activa ? 'text-emerald-400' : 'text-slate-300'
              }`}
            >
              {ultima ? (ultima.valvula_activa ? 'ABIERTA' : 'CERRADA') : '--'}
            </div>
            <p className="text-xs text-slate-400 mt-2">
              Modo reportado:{' '}
              <span className="font-semibold text-slate-200">{ultima?.modo ?? config.modo_operacion}</span>
            </p>
          </div>
        </section>

        {/* GRÁFICAS HISTÓRICAS + PANEL DE CONTROL */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Columna Izquierda (2/3): Gráficas Recharts */}
          <div className="lg:col-span-2 space-y-6">
            {/* Gráfica 1: Humedad de Suelo + Banda de Histéresis */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <Activity className="w-5 h-5 text-sky-400" />
                <h2 className="font-semibold text-lg">Humedad del Suelo y Banda de Histéresis</h2>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={historial}>
                    <defs>
                      <linearGradient id="colorSuelo" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="hora" stroke="#94a3b8" fontSize={11} />
                    <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={11} unit="%" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: '0.75rem',
                      }}
                    />
                    <ReferenceLine
                      y={config.humedad_min}
                      stroke="#f43f5e"
                      strokeDasharray="4 4"
                      label={{ value: `Min ${config.humedad_min}%`, fill: '#f43f5e', fontSize: 11 }}
                    />
                    <ReferenceLine
                      y={config.humedad_max}
                      stroke="#10b981"
                      strokeDasharray="4 4"
                      label={{ value: `Max ${config.humedad_max}%`, fill: '#10b981', fontSize: 11 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="humedad_suelo"
                      name="Humedad Suelo (%)"
                      stroke="#38bdf8"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorSuelo)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Gráfica 2: Temperatura y Humedad Relativa */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <Thermometer className="w-5 h-5 text-orange-400" />
                <h2 className="font-semibold text-lg">Microclima Ambiental (Temperatura y HR)</h2>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={historial}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="hora" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: '0.75rem',
                      }}
                    />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="temperatura"
                      name="Temperatura (°C)"
                      stroke="#fb923c"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="humedad_aire"
                      name="Humedad Aire (%)"
                      stroke="#2dd4bf"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Columna Derecha (1/3): Configuración y Control de Emergencia */}
          <div className="space-y-6">
            {/* Control Manual de Emergencia */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
                <h2 className="font-semibold text-lg">Modo y Control de Emergencia</h2>
              </div>

              {/* Selector AUTO / MANUAL */}
              <div className="grid grid-cols-2 gap-2 bg-slate-950 p-1 rounded-xl border border-slate-800">
                <button
                  onClick={() => handleCambiarModo('AUTO')}
                  disabled={guardando}
                  className={`py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                    config.modo_operacion === 'AUTO'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  AUTOMÁTICO
                </button>
                <button
                  onClick={() => handleCambiarModo('MANUAL')}
                  disabled={guardando}
                  className={`py-2 rounded-lg text-sm font-semibold transition cursor-pointer ${
                    config.modo_operacion === 'MANUAL'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  MANUAL
                </button>
              </div>

              <button
                onClick={handleToggleValvulaManual}
                disabled={guardando}
                className={`w-full py-3.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer ${
                  config.modo_operacion === 'MANUAL' && config.valvula_manual
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-sky-600 hover:bg-sky-500 text-white'
                }`}
              >
                <Power className="w-4 h-4" />
                {config.modo_operacion === 'MANUAL' && config.valvula_manual
                  ? 'CERRAR VÁLVULA (EMERGENCIA)'
                  : 'ABRIR VÁLVULA MANUALMENTE'}
              </button>

              <p className="text-xs text-slate-400">
                En modo <strong>AUTOMÁTICO</strong>, el ESP32 riega autónomamente según los umbrales
                configurados (Edge Computing). Al pulsar el botón manual, se sobrepone la orden remota.
              </p>
            </div>

            {/* Configuración de Setpoints y Variedad */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Sliders className="w-5 h-5 text-emerald-400" />
                <h2 className="font-semibold text-lg">Parámetros de Consigna</h2>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Variedad de Rosa</label>
                <div className="grid grid-cols-2 gap-2">
                  {['Freedom', 'Mondial'].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => handleCambiarVariedad(v)}
                      className={`py-2 rounded-xl text-sm font-medium border transition cursor-pointer ${
                        config.variedad === v
                          ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Humedad Mín. (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={config.humedad_min}
                    onChange={(e) => setConfig({ ...config, humedad_min: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Humedad Máx. (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={config.humedad_max}
                    onChange={(e) => setConfig({ ...config, humedad_max: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <button
                onClick={() => guardarConfiguracion()}
                disabled={guardando}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm transition cursor-pointer disabled:opacity-50"
              >
                {guardando ? 'Guardando...' : 'Guardar Setpoints'}
              </button>

              {mensaje && <p className="text-xs text-center text-slate-300">{mensaje}</p>}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}