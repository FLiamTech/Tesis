#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <math.h>
#include "secrets.h"

// --- CONFIGURACIÓN DHT22 ---
#define DHTPIN 23
#define DHTTYPE DHT22
DHT dht(DHTPIN, DHTTYPE);

// Ajuste fino de calibración respecto a un termohigrómetro de referencia
float offsetTemp = 0.0;
float offsetHum  = 0.0;

// --- PINES DE SENSORES ---
const int sensorSueloA = 34; // Suelo Zona A (Rosa Freedom) -> GPIO 34 (ADC1)
const int sensorSueloB = 35; // Suelo Zona B (Rosa Mondial) -> GPIO 35 (ADC1)
const int pinLDR       = 32; // Fotocelda LDR (con R=10k a GND) -> GPIO 32 (ADC1)
const int Trigger      = 12; // HC-SR04 TRIG -> GPIO 12
const int Echo         = 13; // HC-SR04 ECHO -> Divisor 1k/2k -> GPIO 13

const int LUZ_OSCURO = 200;
const int LUZ_CLARO  = 3800;
const int ALTURA_TANQUE_CM = 30;

// --- PINES DE RELÉS (Activos en LOW: jumpers en Low + Com) ---
const int releBombaA     = 27; // IN1 -> Bomba Zona A (Rosa Freedom)
const int releBombaB     = 26; // IN2 -> Bomba Zona B (Rosa Mondial)
const int releVentilador = 14; // IN3 -> Ventilador Extractor 12V

const int RELE_ON  = LOW;
const int RELE_OFF = HIGH;

// --- PARÁMETROS AGRONÓMICOS (FAO 56 / INIA) ---
const float RA_QUITO       = 15.0; // Radiación extraterrestre en Quito (mm/día)
const float AREA_ZONA_M2   = 0.36; // Área por zona (2 macetas x 0.18 m² = 0.36 m²)
const float FACTOR_COB_FC  = 0.85; // Factor de cobertura foliar
const float EFICIENCIA_ER  = 0.90; // Eficiencia riego por goteo
const float CAUDAL_ZONA_LH = 4.0;  // Caudal total (2 goteros x 2 L/h = 4 L/h)

const float KC_FREEDOM = 1.05; // Kc Rosa Freedom
const float KC_MONDIAL = 0.95; // Kc Rosa Mondial

// --- UMBRALES POR DEFECTO (la página los reemplaza cuando hay conexión) ---
const int HUM_MIN_A_DEF = 40; // Enciende Bomba A si baja de 40 %
const int HUM_MAX_A_DEF = 75; // Apaga Bomba A al llegar a 75 %
const int HUM_MIN_B_DEF = 65; // Enciende Bomba B si baja de 65 %
const int HUM_MAX_B_DEF = 80; // Apaga Bomba B al llegar a 80 %

const int LUZ_MAX_RIEGO = 85; // Si luz > 85 %, detiene y bloquea el riego AUTOMÁTICO
const int NIVEL_BLOQUEO_TANQUE = 10; // Tanque <= 10 % -> bloquea bombas (auto y manual)
const int NIVEL_ALERTA_TANQUE  = 25; // Tanque <= 25 % -> aviso para rellenar

// --- VENTILACIÓN ---
const float TEMP_VENT_DEF   = 26.0; // Umbral por defecto (la página puede cambiarlo)
const float HISTERESIS_VENT = 1.0;  // Apaga 1 °C por debajo del umbral

// --- TIEMPOS ---
const unsigned long PULSO_MS            = 2000;
const unsigned long PAUSA_MS            = 2000;
const unsigned long ENVIAR_CADA_MS      = 10000;
const unsigned long CONFIG_CADA_MS      = 5000;
const unsigned long MAX_SIN_CONFIG_MS   = 2UL * 60UL * 1000UL;   // En MANUAL, si pasan 2 min sin ver la página, apaga bombas
const unsigned long MAX_RIEGO_MANUAL_MS = 10UL * 60UL * 1000UL;  // En MANUAL, tope 10 min seguidos por bomba
const unsigned long REINTENTO_WIFI_MS   = 30000;

// Cliente TCP único global: evita corrupción de pbuf_free y LoadProhibited en Core 0
WiFiClient clienteRed;

// ===================== ESTADO =====================
struct Config {
  bool manual = false;
  int  humMinA = HUM_MIN_A_DEF, humMaxA = HUM_MAX_A_DEF;
  int  humMinB = HUM_MIN_B_DEF, humMaxB = HUM_MAX_B_DEF;
  float tempVent = TEMP_VENT_DEF;
  bool bombaA = false, bombaB = false;
  int  ventManual = -1; // -1 = automático, 0 = apagado, 1 = encendido
};
Config cfg;
unsigned long ultimaConfigOk = 0;
bool hayConfig = false;
unsigned long ultimoIntentoConfig = 0;
unsigned long ultimoEnvio = 0;
unsigned long ultimoIntentoWifi = 0;

struct Zona {
  float segundosPendientes = 0.0;
  bool  regando = false;
  bool  manualIniciado = false;
  bool  manualBloqueado = false;
  unsigned long inicioManual = 0;
};
Zona zonaA, zonaB;
bool modoManualPrevio = false;

bool ventiladorActivo = false;
float tempMaxDia = -100.0;
float tempMinDia = 100.0;
unsigned long inicioDiaMs = 0;
const unsigned long PERIODO_24H_MS = 86400000UL;

// ===================== CLASIFICACIONES =====================
String estadoNivelAgua(int porcentaje) {
  if (porcentaje <= NIVEL_BLOQUEO_TANQUE) return "VACIO";
  else if (porcentaje <= NIVEL_ALERTA_TANQUE) return "BAJO - RELLENAR";
  else if (porcentaje <= 75) return "MEDIO";
  else return "LLENO";
}

String estadoHumedadAire(float hum) {
  if (hum < 40.0) return "AIRE SECO";
  else if (hum <= 82.0) return "AIRE OPTIMO";
  else return "AIRE MUY HUMEDO";
}

String etiquetaLuz(int porcentaje) {
  if (porcentaje < 35) return "OSCURO";
  else if (porcentaje <= 70) return "MEDIO";
  else return "CLARO";
}

long medirDistanciaLibre() {
  digitalWrite(Trigger, LOW);
  delayMicroseconds(4);
  digitalWrite(Trigger, HIGH);
  delayMicroseconds(10);
  digitalWrite(Trigger, LOW);
  long t = pulseIn(Echo, HIGH, 30000);
  if (t == 0) return -1;
  return t / 59;
}

float calcularSegundosRiego(float tMed, float tMax, float tMin, float kc) {
  float deltaT = max(tMax - tMin, 4.0f);
  float ETo = 0.0023 * (tMed + 17.8) * sqrt(deltaT) * RA_QUITO;
  float ETc = kc * ETo;
  float DB_litros = (ETc * AREA_ZONA_M2 * FACTOR_COB_FC) / EFICIENCIA_ER;
  float tiempoSeg = (DB_litros / CAUDAL_ZONA_LH) * 3600.0;
  return constrain(tiempoSeg / 10.0, 6.0, 45.0);
}

// ===================== RIEGO =====================
bool decidirAuto(Zona &z, int pctSuelo, int humMin, int humMax, bool hayAgua, bool permisoLuz,
                 float tMed, float kc) {
  if (!hayAgua || !permisoLuz || pctSuelo >= humMax) {
    z.regando = false;
    z.segundosPendientes = 0;
  } else if (!z.regando && pctSuelo < humMin) {
    z.segundosPendientes = calcularSegundosRiego(tMed, tempMaxDia, tempMinDia, kc);
    z.regando = true;
  }

  bool pulso = false;
  if (z.regando && z.segundosPendientes > 0) {
    pulso = true;
    z.segundosPendientes -= PULSO_MS / 1000.0;
    if (z.segundosPendientes <= 0) z.regando = false;
  }
  return pulso;
}

bool decidirManual(Zona &z, bool orden, bool hayAgua, const char *nombre) {
  if (!orden) {
    z.regando = false;
    z.manualIniciado = false;
    z.manualBloqueado = false;
    return false;
  }
  if (z.manualBloqueado) return false;
  if (!hayAgua) {
    z.regando = false;
    return false;
  }
  if (!z.manualIniciado) {
    z.manualIniciado = true;
    z.inicioManual = millis();
  }
  if (millis() - z.inicioManual >= MAX_RIEGO_MANUAL_MS) {
    z.manualBloqueado = true;
    z.regando = false;
    Serial.print("[SEGURIDAD] Bomba ");
    Serial.print(nombre);
    Serial.println(": 10 min seguidos en manual -> se apaga. Apaga y enciende el boton para volver a regar.");
    return false;
  }
  z.regando = true;
  return true;
}

void reiniciarZona(Zona &z) {
  z.segundosPendientes = 0;
  z.regando = false;
  z.manualIniciado = false;
  z.manualBloqueado = false;
}

// ===================== RED =====================
void asegurarWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  if (ultimoIntentoWifi != 0 && millis() - ultimoIntentoWifi < REINTENTO_WIFI_MS) return;
  ultimoIntentoWifi = millis();
  Serial.print("Conectando a WiFi");
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  unsigned long inicio = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - inicio < 8000) {
    delay(500);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print(" OK, IP del ESP32: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println(" FALLO (se reintenta en 30 s)");
  }
}

bool posicionClave(const String &js, const char *clave, int &pos) {
  String patron = String("\"") + clave + "\":";
  int i = js.indexOf(patron);
  if (i < 0) return false;
  pos = i + patron.length();
  while (pos < (int)js.length() && js[pos] == ' ') pos++;
  return true;
}

bool jsonBool(const String &js, const char *clave, bool def) {
  int p;
  if (!posicionClave(js, clave, p)) return def;
  return js.startsWith("true", p);
}

float jsonNumero(const String &js, const char *clave, float def) {
  int p;
  if (!posicionClave(js, clave, p)) return def;
  if (p >= (int)js.length() || (!isDigit(js[p]) && js[p] != '-')) return def;
  return js.substring(p).toFloat();
}

int jsonTriestado(const String &js, const char *clave) {
  int p;
  if (!posicionClave(js, clave, p)) return -1;
  if (js.startsWith("true", p)) return 1;
  if (js.startsWith("false", p)) return 0;
  return -1;
}

void consultarConfiguracion() {
  String url = String(API_URL) + "/api/dispositivo/configuracion?dispositivo_id=" + DISPOSITIVO_ID;
  HTTPClient http;
  http.setReuse(false);
  if (!http.begin(clienteRed, url)) {
    Serial.println("CONFIG: no se pudo iniciar la peticion (revisa API_URL)");
    return;
  }
  http.setConnectTimeout(3000);
  http.setTimeout(3000);
  http.addHeader("X-API-Key", DEVICE_API_KEY);
  http.addHeader("Connection", "close");

  int codigo = http.GET();
  if (codigo == 200) {
    String js = http.getString();
    int p;
    cfg.manual = posicionClave(js, "modo_operacion", p) && js.startsWith("\"MANUAL\"", p);
    cfg.humMinA = (int)jsonNumero(js, "humedad_min_a", HUM_MIN_A_DEF);
    cfg.humMaxA = (int)jsonNumero(js, "humedad_max_a", HUM_MAX_A_DEF);
    cfg.humMinB = (int)jsonNumero(js, "humedad_min_b", HUM_MIN_B_DEF);
    cfg.humMaxB = (int)jsonNumero(js, "humedad_max_b", HUM_MAX_B_DEF);
    cfg.tempVent = jsonNumero(js, "temp_ventilador", TEMP_VENT_DEF);
    cfg.bombaA = jsonBool(js, "bomba_a_manual", false);
    cfg.bombaB = jsonBool(js, "bomba_b_manual", false);
    cfg.ventManual = jsonTriestado(js, "ventilador_manual");
    ultimaConfigOk = millis();
    hayConfig = true;
  } else {
    Serial.print("CONFIG -> HTTP ");
    Serial.println(codigo);
    if (codigo == 401) Serial.println("  (API key incorrecta: revisa DEVICE_API_KEY en secrets.h)");
  }
  http.end();
  clienteRed.stop();
}

void enviarLectura(int sueloA, int sueloB, float temp, float hum, int luz, int nivelTanque,
                   bool bombaA, bool bombaB, bool vent, bool manual) {
  char cuerpo[360];
  int n = snprintf(cuerpo, sizeof(cuerpo),
                   "{\"dispositivo_id\":\"%s\",\"humedad_suelo_a\":%d,\"humedad_suelo_b\":%d,"
                   "\"temperatura\":%.1f,\"humedad_aire\":%.1f,\"luz\":%d",
                   DISPOSITIVO_ID, sueloA, sueloB, temp, hum, luz);
  if (nivelTanque >= 0) {
    n += snprintf(cuerpo + n, sizeof(cuerpo) - n, ",\"nivel_tanque\":%d", nivelTanque);
  }
  snprintf(cuerpo + n, sizeof(cuerpo) - n,
           ",\"bomba_a\":%s,\"bomba_b\":%s,\"ventilador\":%s,\"modo\":\"%s\"}",
           bombaA ? "true" : "false", bombaB ? "true" : "false", vent ? "true" : "false",
           manual ? "MANUAL" : "AUTO");

  String url = String(API_URL) + "/api/lecturas";
  HTTPClient http;
  http.setReuse(false);
  if (!http.begin(clienteRed, url)) {
    Serial.println("ENVIO: no se pudo iniciar la peticion (revisa API_URL)");
    return;
  }
  http.setConnectTimeout(3000);
  http.setTimeout(3000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-API-Key", DEVICE_API_KEY);
  http.addHeader("Connection", "close");

  int codigo = http.POST((uint8_t *)cuerpo, strlen(cuerpo));
  http.end();
  clienteRed.stop();

  Serial.print("ENVIO -> HTTP ");
  Serial.print(codigo);
  if (codigo == 201) Serial.println("  (guardado en la base de datos)");
  else if (codigo == 401) Serial.println("  (API key incorrecta: revisa DEVICE_API_KEY en secrets.h)");
  else if (codigo == 422) Serial.println("  (el backend rechazo un valor: revisa los rangos)");
  else if (codigo < 0) Serial.println("  (no llega al backend: revisa API_URL, firewall y la red)");
  else Serial.println();
}

// ===================== SETUP / LOOP =====================
void setup() {
  digitalWrite(releBombaA, RELE_OFF);
  digitalWrite(releBombaB, RELE_OFF);
  digitalWrite(releVentilador, RELE_OFF);
  pinMode(releBombaA, OUTPUT);
  pinMode(releBombaB, OUTPUT);
  pinMode(releVentilador, OUTPUT);
  digitalWrite(releBombaA, RELE_OFF);
  digitalWrite(releBombaB, RELE_OFF);
  digitalWrite(releVentilador, RELE_OFF);

  Serial.begin(115200);

  pinMode(sensorSueloA, INPUT);
  pinMode(sensorSueloB, INPUT);
  pinMode(pinLDR, INPUT);

  pinMode(Trigger, OUTPUT);
  pinMode(Echo, INPUT);
  digitalWrite(Trigger, LOW);

  dht.begin();
  inicioDiaMs = millis();
  delay(2000);
  Serial.println("Invernadero completo: riego por formula (AUTO) + control manual desde la pagina.");

  asegurarWiFi();
}

void loop() {
  // 1. Sensores
  int pctSueloA = constrain(map(analogRead(sensorSueloA), 2300, 1300, 0, 100), 0, 100);
  int pctSueloB = constrain(map(analogRead(sensorSueloB), 2000, 1230, 0, 100), 0, 100);

  int crudoLuz = analogRead(pinLDR);
  int pctLuz = constrain(map(crudoLuz, LUZ_OSCURO, LUZ_CLARO, 0, 100), 0, 100);

  long distanciaLibre = medirDistanciaLibre();
  long cmDeAgua = 0;
  int nivelTanquePct = 0;
  String estadoTanque = "ERROR";
  if (distanciaLibre >= 0) {
    cmDeAgua = constrain(ALTURA_TANQUE_CM - distanciaLibre, 0, ALTURA_TANQUE_CM);
    nivelTanquePct = map(cmDeAgua, 0, ALTURA_TANQUE_CM, 0, 100);
    estadoTanque = estadoNivelAgua(nivelTanquePct);
  }

  float hCruda = dht.readHumidity();
  float tCruda = dht.readTemperature();
  bool dhtOk = !(isnan(hCruda) || isnan(tCruda));
  float tCalibrada = 21.0, hCalibrada = 65.0;

  // 2. Configuración vigente
  bool configVigente = hayConfig && (millis() - ultimaConfigOk < MAX_SIN_CONFIG_MS);
  bool modoManual = cfg.manual;

  // 3. Ventilador: primero sigue la temperatura con el umbral de la página; si la página lo forzó, manda la página
  if (dhtOk) {
    hCalibrada = constrain(hCruda + offsetHum, 0.0, 100.0);
    tCalibrada = tCruda + offsetTemp;

    if (millis() - inicioDiaMs >= PERIODO_24H_MS) {
      tempMaxDia = tCalibrada;
      tempMinDia = tCalibrada;
      inicioDiaMs = millis();
    } else {
      if (tCalibrada > tempMaxDia) tempMaxDia = tCalibrada;
      if (tCalibrada < tempMinDia) tempMinDia = tCalibrada;
    }

    if (tCalibrada >= cfg.tempVent) {
      ventiladorActivo = true;
    } else if (tCalibrada <= cfg.tempVent - HISTERESIS_VENT) {
      ventiladorActivo = false;
    }
  } else {
    ventiladorActivo = false;
  }

  if (configVigente && cfg.ventManual != -1) {
    ventiladorActivo = (cfg.ventManual == 1);
  }
  digitalWrite(releVentilador, ventiladorActivo ? RELE_ON : RELE_OFF);

  // 4. Seguridades de las bombas
  bool hayAgua = (distanciaLibre >= 0 && nivelTanquePct > NIVEL_BLOQUEO_TANQUE);
  bool alertaRellenar = (distanciaLibre >= 0 && nivelTanquePct <= NIVEL_ALERTA_TANQUE);
  bool permisoLuz = (pctLuz <= LUZ_MAX_RIEGO);

  // 5. Decisión de riego (al cambiar entre AUTO y MANUAL se limpian contadores)
  if (modoManual != modoManualPrevio) {
    reiniciarZona(zonaA);
    reiniciarZona(zonaB);
    modoManualPrevio = modoManual;
  }

  bool pulsoBombaA, pulsoBombaB;
  if (modoManual) {
    pulsoBombaA = decidirManual(zonaA, configVigente && cfg.bombaA, hayAgua, "A");
    pulsoBombaB = decidirManual(zonaB, configVigente && cfg.bombaB, hayAgua, "B");
  } else {
    pulsoBombaA = decidirAuto(zonaA, pctSueloA, cfg.humMinA, cfg.humMaxA, hayAgua, permisoLuz, tCalibrada, KC_FREEDOM);
    pulsoBombaB = decidirAuto(zonaB, pctSueloB, cfg.humMinB, cfg.humMaxB, hayAgua, permisoLuz, tCalibrada, KC_MONDIAL);
  }

  bool reporteBombaA = pulsoBombaA || zonaA.regando;
  bool reporteBombaB = pulsoBombaB || zonaB.regando;

  digitalWrite(releBombaA, pulsoBombaA ? RELE_ON : RELE_OFF);
  digitalWrite(releBombaB, pulsoBombaB ? RELE_ON : RELE_OFF);

  // 6. Monitor Serial
  Serial.print(modoManual ? "[MANUAL] " : "[AUTO] ");
  Serial.print("Suelo A: ");
  Serial.print(pctSueloA);
  Serial.print("% [Bomba A: ");
  Serial.print(pulsoBombaA ? "ON" : "OFF");
  Serial.print(" - ");
  Serial.print(zonaA.segundosPendientes, 0);
  Serial.print("s] | Suelo B: ");
  Serial.print(pctSueloB);
  Serial.print("% [Bomba B: ");
  Serial.print(pulsoBombaB ? "ON" : "OFF");
  Serial.print(" - ");
  Serial.print(zonaB.segundosPendientes, 0);
  Serial.print("s] | Luz: ");
  Serial.print(pctLuz);
  Serial.print("% (");
  Serial.print(etiquetaLuz(pctLuz));
  Serial.print(") | Agua: ");

  if (distanciaLibre < 0) {
    Serial.print("Error");
  } else {
    Serial.print(cmDeAgua);
    Serial.print(" cm - ");
    Serial.print(nivelTanquePct);
    Serial.print("% (");
    Serial.print(estadoTanque);
    Serial.print(")");
  }
  Serial.print(" | ");

  if (!dhtOk) {
    Serial.println("DHT22: Error [Ventilador: OFF]");
  } else {
    Serial.print("Temp: ");
    Serial.print(tCalibrada, 1);
    Serial.print(" C | Hum Aire: ");
    Serial.print(hCalibrada, 1);
    Serial.print("% (");
    Serial.print(estadoHumedadAire(hCalibrada));
    Serial.print(") [Ventilador: ");
    Serial.print(ventiladorActivo ? "ON" : "OFF");
    Serial.println("]");
  }

  if (!modoManual && !permisoLuz) {
    Serial.println("[AVISO] Luz > 85% (Radiacion alta) -> Riego automatico pausado para evitar evaporacion.");
  }
  if (modoManual && !configVigente) {
    Serial.println("[AVISO] Modo MANUAL sin configuracion reciente de la pagina -> bombas apagadas.");
  }
  if (distanciaLibre < 0) {
    Serial.println("[ALERTA] Sin lectura del sensor ultrasonico -> Bombas bloqueadas.");
  } else if (!hayAgua) {
    Serial.println("[!!! ALERTA CRITICA: TANQUE VACIO (<=10%) - BOMBAS BLOQUEADAS, RELLENAR YA !!!]");
  } else if (alertaRellenar) {
    Serial.println("[!!! ALERTA: NIVEL DE AGUA BAJO (<=25%) - RELLENAR TANQUE PRONTO !!!]");
  }

  // 7. Pulso de la bomba: trabaja PULSO_MS y se apaga ANTES de usar la red
  if (pulsoBombaA || pulsoBombaB) {
    delay(PULSO_MS);
    digitalWrite(releBombaA, RELE_OFF);
    digitalWrite(releBombaB, RELE_OFF);
  }

  // 8. Red: consulta configuración cada 5 s y envía lecturas cada 10 s (turnos separados)
  unsigned long inicioPausa = millis();
  asegurarWiFi();
  if (WiFi.status() == WL_CONNECTED) {
    if (ultimoIntentoConfig == 0 || millis() - ultimoIntentoConfig >= CONFIG_CADA_MS) {
      ultimoIntentoConfig = millis();
      consultarConfiguracion();
    } else if (ultimoEnvio == 0 || millis() - ultimoEnvio >= ENVIAR_CADA_MS) {
      ultimoEnvio = millis();
      if (!dhtOk) {
        Serial.println("ENVIO omitido: el DHT22 no dio lectura");
      } else {
        enviarLectura(pctSueloA, pctSueloB, tCalibrada, hCalibrada, pctLuz,
                      distanciaLibre < 0 ? -1 : nivelTanquePct,
                      reporteBombaA, reporteBombaB, ventiladorActivo, modoManual);
      }
    }
  }
  unsigned long usado = millis() - inicioPausa;
  if (usado < PAUSA_MS) delay(PAUSA_MS - usado);
}