#include <DHT.h>

// --- CONFIGURACIÓN DHT22 ---
#define DHTPIN 23      // Pin DATA del DHT22 conectado al GPIO 21 (D21)
#define DHTTYPE DHT22  // Modelo del sensor
DHT dht(DHTPIN, DHTTYPE);

// Ajusta estos valores según: (Lectura_Referencia - Lectura_DHT22)
float offsetTemp = 0.0;
float offsetHum  = 0.0;

// --- PINES SENSORES DE SUELO ---
int sensor1 = 34; // Suelo Zona A (cambia a 33 si lo tienes en GPIO 33)
int sensor2 = 35; // Suelo Zona B

void setup() {
  Serial.begin(115200);
  pinMode(sensor1, INPUT);
  pinMode(sensor2, INPUT);

  dht.begin();
  delay(2000); // Estabilización inicial del DHT22
}

void loop() {
  // 1. Lectura y calibración de humedad del suelo
  int humedad1 = analogRead(sensor1);
  int humedad2 = analogRead(sensor2);

  int porcentaje1 = constrain(map(humedad1, 2300, 1300, 0, 100), 0, 100);
  int porcentaje2 = constrain(map(humedad2, 2000, 1230, 0, 100), 0, 100);

  // 2. Lectura y calibración del DHT22
  float hCruda = dht.readHumidity();
  float tCruda = dht.readTemperature();

  // 3. Impresión de resultados en el Monitor Serial
  Serial.print("Suelo Zona A: ");
  Serial.print(porcentaje1);
  Serial.print("%   ||   Suelo Zona B: ");
  Serial.print(porcentaje2);
  Serial.print("%   ||   ");

  if (isnan(hCruda) || isnan(tCruda)) {
    Serial.println("DHT22: Error de lectura");
  } else {
    float hCalibrada = constrain(hCruda + offsetHum, 0.0, 100.0);
    float tCalibrada = tCruda + offsetTemp;

    Serial.print("Temp: ");
    Serial.print(tCalibrada, 1);
    Serial.print(" °C  |  Hum Amb: ");
    Serial.print(hCalibrada, 1);
    Serial.println("%");
  }

  delay(2000); // El DHT22 requiere 2 segundos entre lecturas
}