#include <DHT.h>

// --- CONFIGURACIÓN DHT22 ---
#define DHTPIN 23      // Pin DATA del DHT22 conectado al GPIO 23 (D23)
#define DHTTYPE DHT22
DHT dht(DHTPIN, DHTTYPE);

// Ajusta si notas desviación frente a un termohigrómetro patrón: (Valor_Real - Valor_DHT22)
float offsetTemp = 0.0;
float offsetHum  = 0.0;

// --- PINES DE SENSORES ---
const int sensorSueloA = 34; // Suelo Zona A (Analógico)
const int sensorSueloB = 35; // Suelo Zona B (Analógico)
const int pinLDR       = 32; // Fotocelda con resistencia 10k -> GPIO 32 (Analógico)

// Calibración de la fotocelda
const int LUZ_OSCURO = 200;  // Valor crudo tapado con el dedo (0%)
const int LUZ_CLARO  = 3800; // Valor crudo con luz fuerte (100%)

// --- CONFIGURACIÓN SENSOR ULTRASÓNICO (HC-SR04 / JSN-SR04T) ---
const int Trigger = 12; // TRIG -> GPIO 12 (D12)
const int Echo    = 13; // ECHO -> Divisor de voltaje (1k y 2k) -> GPIO 13 (D13)

const int ALTURA_TANQUE_CM = 30; // 0 cm = VACIO, 30 cm = LLENO

// --- PINES DE RELÉS (2 Bombas + Ventilador 12V, jumpers amarillos en Low + Com) ---
const int releBombaA     = 27; // IN1 -> Bomba Zona A
const int releBombaB     = 26; // IN2 -> Bomba Zona B
const int releVentilador = 25; // IN3 -> Ventilador Extractor 12V

const int RELE_ON  = LOW;
const int RELE_OFF = HIGH;

// --- UMBRALES DE RIEGO POR ZONA ---
const int UMBRAL_ZONA_A = 40; // Enciende Bomba A si Suelo A < 40%
const int UMBRAL_ZONA_B = 65; // Enciende Bomba B si Suelo B < 65%

// --- UMBRALES DE VENTILACIÓN (Con histéresis) ---
const float TEMP_ENCENDER_VENT = 28.0; // Enciende ventilador sobre 28.0 °C
const float TEMP_APAGAR_VENT   = 25.0; // Apaga ventilador al bajar a 25.0 °C
bool ventiladorActivo = false;

// Clasificación del nivel de agua del tanque (0% a 100%)
String estadoNivelAgua(int porcentaje) {
  if (porcentaje <= 10) return "VACIO";
  else if (porcentaje <= 40) return "BAJO";
  else if (porcentaje <= 75) return "MEDIO";
  else return "LLENO";
}

// Clasificación realista de humedad relativa ambiental
String estadoHumedadAire(float hum) {
  if (hum < 40.0) return "AIRE SECO";
  else if (hum <= 82.0) return "AIRE OPTIMO";
  else return "AIRE MUY HUMEDO";
}

// Clasificación de luz continua (0% a 100%)
String etiquetaLuz(int porcentaje) {
  if (porcentaje < 35) return "OSCURO";
  else if (porcentaje <= 70) return "MEDIO";
  else return "CLARO";
}

// Lectura del sensor ultrasónico usando d = t / 59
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

void setup() {
  Serial.begin(115200);

  pinMode(sensorSueloA, INPUT);
  pinMode(sensorSueloB, INPUT);
  pinMode(pinLDR, INPUT);

  pinMode(Trigger, OUTPUT);
  pinMode(Echo, INPUT);
  digitalWrite(Trigger, LOW);

  // Configurar relés de las 2 bombas y del ventilador (arrancan apagados)
  pinMode(releBombaA, OUTPUT);
  pinMode(releBombaB, OUTPUT);
  pinMode(releVentilador, OUTPUT);
  digitalWrite(releBombaA, RELE_OFF);
  digitalWrite(releBombaB, RELE_OFF);
  digitalWrite(releVentilador, RELE_OFF);

  dht.begin();
  delay(2000);
  Serial.println("Sistema Completo: 5 Sensores + 2 Bombas + Ventilador listos.");
}

void loop() {
  // 1. Humedad del suelo (0% muy seco - 100% muy húmedo)
  int pctSueloA = constrain(map(analogRead(sensorSueloA), 2300, 1300, 0, 100), 0, 100);
  int pctSueloB = constrain(map(analogRead(sensorSueloB), 2000, 1230, 0, 100), 0, 100);

  // 2. Nivel de luz continuo con fotocelda (0% a 100%)
  int crudoLuz = analogRead(pinLDR);
  int pctLuz = constrain(map(crudoLuz, LUZ_OSCURO, LUZ_CLARO, 0, 100), 0, 100);

  // 3. Nivel de agua del tanque (0 cm = VACIO 0%  --->  30 cm = LLENO 100%)
  long distanciaLibre = medirDistanciaLibre();
  long cmDeAgua = 0;
  int nivelTanquePct = 0;
  String estadoTanque = "ERROR";

  if (distanciaLibre >= 0) {
    cmDeAgua = constrain(ALTURA_TANQUE_CM - distanciaLibre, 0, ALTURA_TANQUE_CM);
    nivelTanquePct = map(cmDeAgua, 0, ALTURA_TANQUE_CM, 0, 100);
    estadoTanque = estadoNivelAgua(nivelTanquePct);
  }

  // 4. Temperatura y humedad ambiental (DHT22 en GPIO 23)
  float hCruda = dht.readHumidity();
  float tCruda = dht.readTemperature();

  // 5. Control automático de las 2 Bombas (solo si hay agua en el tanque)
  bool hayAgua = (distanciaLibre >= 0 && estadoTanque != "VACIO");
  bool bombaAActiva = (hayAgua && pctSueloA < UMBRAL_ZONA_A);
  bool bombaBActiva = (hayAgua && pctSueloB < UMBRAL_ZONA_B);

  digitalWrite(releBombaA, bombaAActiva ? RELE_ON : RELE_OFF);
  digitalWrite(releBombaB, bombaBActiva ? RELE_ON : RELE_OFF);

  // 6. Control automático del Ventilador (según temperatura DHT22)
  bool dhtOk = !(isnan(hCruda) || isnan(tCruda));
  float tCalibrada = 0, hCalibrada = 0;

  if (dhtOk) {
    hCalibrada = constrain(hCruda + offsetHum, 0.0, 100.0);
    tCalibrada = tCruda + offsetTemp;

    if (tCalibrada >= TEMP_ENCENDER_VENT) {
      ventiladorActivo = true;
    } else if (tCalibrada <= TEMP_APAGAR_VENT) {
      ventiladorActivo = false;
    }
  } else {
    ventiladorActivo = false;
  }
  digitalWrite(releVentilador, ventiladorActivo ? RELE_ON : RELE_OFF);

  // 7. Impresión consolidada en Monitor Serial
  Serial.print("Zona A (Suelo): ");
  Serial.print(pctSueloA);
  Serial.print("% [Bomba A: ");
  Serial.print(bombaAActiva ? "ON" : "OFF");
  Serial.print("] | Zona B (Suelo): ");
  Serial.print(pctSueloB);
  Serial.print("% [Bomba B: ");
  Serial.print(bombaBActiva ? "ON" : "OFF");
  Serial.print("] | Luz: ");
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

  delay(2000);
}