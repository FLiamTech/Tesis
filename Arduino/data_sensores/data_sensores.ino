#include <DHT.h>
#include <math.h>

// --- CONFIGURACIÓN DHT22 ---
#define DHTPIN 23
#define DHTTYPE DHT22
DHT dht(DHTPIN, DHTTYPE);

float offsetTemp = 0.0;
float offsetHum  = 0.0;

// --- PINES DE SENSORES ---
const int sensorSueloA = 34; // Suelo Zona A (Rosa Freedom)
const int sensorSueloB = 35; // Suelo Zona B (Rosa Mondial)
const int pinLDR       = 32; // Fotocelda LDR -> GPIO 32
const int Trigger      = 12; // HC-SR04 TRIG -> GPIO 12
const int Echo         = 13; // HC-SR04 ECHO -> Divisor 1k/2k -> GPIO 13

const int LUZ_OSCURO = 200;
const int LUZ_CLARO  = 3800;
const int ALTURA_TANQUE_CM = 30;

// --- PINES DE RELÉS (Activos en LOW: jumpers en Low + Com) ---
const int releBombaA     = 27; // IN1 -> Bomba Zona A
const int releBombaB     = 26; // IN2 -> Bomba Zona B
const int releVentilador = 25; // IN3 -> Ventilador Extractor 12V

const int RELE_ON  = LOW;
const int RELE_OFF = HIGH;

// --- PARÁMETROS AGRONÓMICOS (FAO 56 / INIA) ---
const float RA_QUITO       = 15.0;
const float AREA_ZONA_M2   = 0.36;
const float FACTOR_COB_FC  = 0.85;
const float EFICIENCIA_ER  = 0.90;
const float CAUDAL_ZONA_LH = 4.0;

const float KC_FREEDOM = 1.05;
const float KC_MONDIAL = 0.95;

// --- UMBRALES DE SUELO, LUZ Y TANQUE ---
const int HUM_MIN_A     = 40;
const int HUM_MAX_A     = 75;

const int HUM_MIN_B     = 65;
const int HUM_MAX_B     = 80;

const int LUZ_MAX_RIEGO = 85; // Si luz > 85%, detiene y bloquea totalmente el riego
const int NIVEL_BLOQUEO_TANQUE = 10;
const int NIVEL_ALERTA_TANQUE  = 25;

// --- VENTILACIÓN (26.0 °C ON / 25.0 °C OFF) ---
const float TEMP_ENCENDER_VENT = 26.0;
const float TEMP_APAGAR_VENT   = 25.0;
bool ventiladorActivo = false;

float tempMaxDia = -100.0;
float tempMinDia = 100.0;
unsigned long inicioDiaMs = 0;
const unsigned long PERIODO_24H_MS = 86400000UL;

float segundosPendientesA = 0.0;
float segundosPendientesB = 0.0;
bool regandoZonaA = false;
bool regandoZonaB = false;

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

void setup() {
  Serial.begin(115200);

  pinMode(sensorSueloA, INPUT);
  pinMode(sensorSueloB, INPUT);
  pinMode(pinLDR, INPUT);

  pinMode(Trigger, OUTPUT);
  pinMode(Echo, INPUT);
  digitalWrite(Trigger, LOW);

  pinMode(releBombaA, OUTPUT);
  pinMode(releBombaB, OUTPUT);
  pinMode(releVentilador, OUTPUT);
  digitalWrite(releBombaA, RELE_OFF);
  digitalWrite(releBombaB, RELE_OFF);
  digitalWrite(releVentilador, RELE_OFF);

  dht.begin();
  inicioDiaMs = millis();
  delay(2000);
  Serial.println("Sistema Completo: Corte Luz >85% + Ventilador + ETc + Alertas listo.");
}

void loop() {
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

    if (tCalibrada >= TEMP_ENCENDER_VENT) {
      ventiladorActivo = true;
    } else if (tCalibrada <= TEMP_APAGAR_VENT) {
      ventiladorActivo = false;
    }
  } else {
    ventiladorActivo = false;
  }
  digitalWrite(releVentilador, ventiladorActivo ? RELE_ON : RELE_OFF);

  bool hayAgua = (distanciaLibre >= 0 && nivelTanquePct > NIVEL_BLOQUEO_TANQUE);
  bool alertaRellenar = (distanciaLibre >= 0 && nivelTanquePct <= NIVEL_ALERTA_TANQUE);

  // Solo permite regar si la luz es <= 85%
  bool permisoLuz = (pctLuz <= LUZ_MAX_RIEGO);

  // Zona A (Rosa Freedom) - Si luz > 85% (!permisoLuz), corta inmediatamente
  if (!hayAgua || !permisoLuz || pctSueloA >= HUM_MAX_A) {
    regandoZonaA = false;
    segundosPendientesA = 0;
  } else if (!regandoZonaA && pctSueloA < HUM_MIN_A && permisoLuz) {
    segundosPendientesA = calcularSegundosRiego(tCalibrada, tempMaxDia, tempMinDia, KC_FREEDOM);
    regandoZonaA = true;
  }

  // Zona B (Rosa Mondial) - Si luz > 85% (!permisoLuz), corta inmediatamente
  if (!hayAgua || !permisoLuz || pctSueloB >= HUM_MAX_B) {
    regandoZonaB = false;
    segundosPendientesB = 0;
  } else if (!regandoZonaB && pctSueloB < HUM_MIN_B && permisoLuz) {
    segundosPendientesB = calcularSegundosRiego(tCalibrada, tempMaxDia, tempMinDia, KC_MONDIAL);
    regandoZonaB = true;
  }

  bool pulsoBombaA = false;
  bool pulsoBombaB = false;

  if (regandoZonaA && segundosPendientesA > 0) {
    pulsoBombaA = true;
    segundosPendientesA -= 2.0;
    if (segundosPendientesA <= 0) regandoZonaA = false;
  }

  if (regandoZonaB && segundosPendientesB > 0) {
    pulsoBombaB = true;
    segundosPendientesB -= 2.0;
    if (segundosPendientesB <= 0) regandoZonaB = false;
  }

  digitalWrite(releBombaA, pulsoBombaA ? RELE_ON : RELE_OFF);
  digitalWrite(releBombaB, pulsoBombaB ? RELE_ON : RELE_OFF);

  Serial.print("Suelo A: ");
  Serial.print(pctSueloA);
  Serial.print("% [Bomba A: ");
  Serial.print(pulsoBombaA ? "ON" : "OFF");
  Serial.print(" - ");
  Serial.print(segundosPendientesA, 0);
  Serial.print("s] | Suelo B: ");
  Serial.print(pctSueloB);
  Serial.print("% [Bomba B: ");
  Serial.print(pulsoBombaB ? "ON" : "OFF");
  Serial.print(" - ");
  Serial.print(segundosPendientesB, 0);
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
    Serial.print(" °C | Hum Aire: ");
    Serial.print(hCalibrada, 1);
    Serial.print("% (");
    Serial.print(estadoHumedadAire(hCalibrada));
    Serial.print(") [Ventilador: ");
    Serial.print(ventiladorActivo ? "ON" : "OFF");
    Serial.println("]");
  }

  if (!permisoLuz) {
    Serial.println("[AVISO] Luz > 85% (Radiacion alta) -> Riego pausado para evitar evaporacion.");
  }

  if (distanciaLibre < 0) {
    Serial.println("[ALERTA] Sin lectura del sensor ultrasonico -> Bombas bloqueadas.");
  } else if (!hayAgua) {
    Serial.println("[!!! ALERTA CRITICA: TANQUE VACIO (<=10%) - BOMBAS BLOQUEADAS, RELLENAR YA !!!]");
  } else if (alertaRellenar) {
    Serial.println("[!!! ALERTA: NIVEL DE AGUA BAJO (<=25%) - RELLENAR TANQUE PRONTO !!!]");
  }

  if (pulsoBombaA || pulsoBombaB) {
    delay(2000);
    digitalWrite(releBombaA, RELE_OFF);
    digitalWrite(releBombaB, RELE_OFF);
    delay(2000);
  } else {
    delay(2000);
  }
}