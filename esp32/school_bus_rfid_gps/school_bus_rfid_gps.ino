/*
 * TransitGuard — ESP32-WROOM-32 + RC522 RFID + Buzzer + Optional NEO-6M GPS
 * Compatible with Arduino IDE 2.x (esp32 board package v2.x / v3.x)
 *
 * Required Libraries (Install via Arduino Library Manager):
 *   1. MFRC522 by GithubCommunity
 *   2. ArduinoJson by Benoit Blanchon (v7+)
 *   3. TinyGPSPlus by Mikal Hart (only if ENABLE_NEO6M_GPS is 1)
 *
 * CRITICAL HARDWARE SAFETY NOTES:
 *   - Power RC522 strictly from ESP32 3.3V (NEVER 5V!).
 *   - Use an NPN transistor driver (e.g., 2N2222 + 1k ohm base resistor + flyback diode
 *     for inductive buzzers) if your buzzer draws >12mA.
 *   - Never commit secrets.h to version control. Copy secrets.example.h -> secrets.h.
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <SPI.h>
#include <MFRC522.h>
#include <ArduinoJson.h>
#include "secrets.h"

// Toggle NEO-6M GPS support (set to 1 if NEO-6M is wired to UART2)
#define ENABLE_NEO6M_GPS 0

#if ENABLE_NEO6M_GPS
  #include <TinyGPSPlus.h>
  #include <HardwareSerial.h>
  HardwareSerial gpsSerial(2);
  TinyGPSPlus gps;
#endif

// ---------------- Configurable Pin Mapping ----------------
#define RC522_SDA_PIN   5
#define RC522_SCK_PIN   18
#define RC522_MOSI_PIN  23
#define RC522_MISO_PIN  19
#define RC522_RST_PIN   22

#define BUZZER_PIN      25   // Drive via NPN transistor if buzzer > 12mA
#define GPS_RX_PIN      16   // Connect to NEO-6M TX
#define GPS_TX_PIN      17   // Connect to NEO-6M RX

// ---------------- Timing Constants ----------------
const unsigned long HEARTBEAT_INTERVAL_MS = 10000;
const unsigned long GPS_INTERVAL_MS       = 8000;
const unsigned long CARD_DEBOUNCE_MS      = 2500;
const char* FIRMWARE_VERSION              = "1.0.0-esp32";

MFRC522 rfid(RC522_SDA_PIN, RC522_RST_PIN);

unsigned long lastHeartbeatMs = 0;
unsigned long lastGpsMs       = 0;
unsigned long lastScanMs      = 0;
String lastScannedUid         = "";
bool rc522Healthy             = false;

// ---------------- Buzzer Hardware Patterns ----------------
void beepTone(int freqHz, int durationMs) {
  tone(BUZZER_PIN, freqHz, durationMs);
  delay(durationMs + 30);
  noTone(BUZZER_PIN);
}

// Verified student: crisp short confirmation beep
void buzzerSuccessPattern() {
  beepTone(2200, 140);
}

// Duplicate tap on same trip: quick double neutral tone
void buzzerDuplicatePattern() {
  beepTone(1500, 90);
  delay(60);
  beepTone(1500, 90);
}

// Unregistered / unknown RFID card: distinct 3-pulse warning
void buzzerUnregisteredPattern() {
  for (int i = 0; i < 3; i++) {
    beepTone(900, 180);
    delay(90);
  }
}

// Backend unavailable / hardware error: low long error tone (NEVER reports success)
void buzzerBackendErrorPattern() {
  beepTone(480, 450);
}

// ---------------- Wi-Fi Management ----------------
void ensureWifiConnected() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.print("[WiFi] Connecting to ");
  Serial.println(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  unsigned long startAttempt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startAttempt < 15000) {
    delay(350);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("[WiFi] Connected. IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("[WiFi] Connection failed. Will retry automatically.");
  }
}

// ---------------- Secure HTTPS Request Helper ----------------
int postJsonToBackend(const String& path, const String& jsonPayload, String& responseOut) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[HTTP] Aborted: Wi-Fi disconnected.");
    return -1;
  }

  String fullUrl = String(BACKEND_BASE_URL) + path;
  HTTPClient http;
  WiFiClientSecure secureClient;
  WiFiClient plainClient;

  bool isHttps = fullUrl.startsWith("https://");
  if (isHttps) {
    #ifdef ROOT_CA_CERT
      secureClient.setCACert(ROOT_CA_CERT);
    #else
      // For local/self-signed academic testing only; configure ROOT_CA_CERT in secrets.h for production
      secureClient.setInsecure();
    #endif
    if (!http.begin(secureClient, fullUrl)) return -2;
  } else {
    if (!http.begin(plainClient, fullUrl)) return -2;
  }

  http.setTimeout(7000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-id", DEVICE_ID);
  http.addHeader("x-device-secret", DEVICE_SECRET);

  int httpCode = http.POST(jsonPayload);
  if (httpCode > 0) {
    responseOut = http.getString();
  } else {
    Serial.printf("[HTTP] POST %s failed, error: %s\n", path.c_str(), http.errorToString(httpCode).c_str());
  }
  http.end();
  return httpCode;
}

void reportHardwareError(const char* code, const char* message) {
  JsonDocument doc;
  doc["severity"] = "error";
  doc["code"] = code;
  doc["message"] = message;
  String body, resp;
  serializeJson(doc, body);
  postJsonToBackend("/api/esp32/error", body, resp);
}

void sendHeartbeat() {
  JsonDocument doc;
  doc["firmwareVersion"] = FIRMWARE_VERSION;
  doc["wifiRssi"] = WiFi.RSSI();
  doc["ipAddress"] = WiFi.localIP().toString();
  doc["freeHeap"] = ESP.getFreeHeap();
  doc["rc522Healthy"] = rc522Healthy;

  String body, resp;
  serializeJson(doc, body);
  int status = postJsonToBackend("/api/esp32/heartbeat", body, resp);
  if (status >= 200 && status < 300) {
    Serial.printf("[Heartbeat] OK (%d): %s\n", status, resp.c_str());
  } else {
    Serial.printf("[Heartbeat] Failed (%d)\n", status);
  }
}

void sendGpsUpdate() {
  #if ENABLE_NEO6M_GPS
    JsonDocument doc;
    if (gps.location.isValid() && gps.satellites.value() > 0) {
      doc["gpsFix"] = true;
      doc["latitude"] = gps.location.lat();
      doc["longitude"] = gps.location.lng();
      doc["speedKmh"] = gps.speed.kmph();
      doc["satellites"] = (int)gps.satellites.value();
    } else {
      doc["gpsFix"] = false;
      doc["satellites"] = (int)gps.satellites.value();
    }
    String body, resp;
    serializeJson(doc, body);
    int status = postJsonToBackend("/api/esp32/gps", body, resp);
    Serial.printf("[GPS] Sent update (%d): %s\n", status, body.c_str());
  #endif
}

String formatUidHex(const MFRC522::Uid& uid) {
  String out = "";
  for (byte i = 0; i < uid.size; i++) {
    if (i > 0) out += ":";
    if (uid.uidByte[i] < 0x10) out += "0";
    out += String(uid.uidByte[i], HEX);
  }
  out.toUpperCase();
  return out;
}

void handleRfidScan(const String& uid) {
  Serial.print("[RFID] Card detected UID: ");
  Serial.println(uid);

  JsonDocument doc;
  doc["rfidUid"] = uid;
  doc["firmwareVersion"] = FIRMWARE_VERSION;

  String body, resp;
  serializeJson(doc, body);
  int httpCode = postJsonToBackend("/api/esp32/rfid-scan", body, resp);

  if (httpCode < 200 || httpCode >= 300) {
    Serial.println("[RFID] Backend unavailable or rejected request. NOT marking verified.");
    buzzerBackendErrorPattern();
    return;
  }

  JsonDocument resDoc;
  DeserializationError err = deserializeJson(resDoc, resp);
  if (err) {
    Serial.println("[RFID] Invalid JSON from backend.");
    buzzerBackendErrorPattern();
    return;
  }

  String status = resDoc["status"] | "ERROR";
  Serial.print("[RFID] Backend validation status: ");
  Serial.println(status);

  if (status == "VERIFIED" || status == "CARD_CAPTURED_FOR_REGISTRATION") {
    buzzerSuccessPattern();
  } else if (status == "DUPLICATE_SCAN") {
    buzzerDuplicatePattern();
  } else if (status == "UNREGISTERED_CARD") {
    buzzerUnregisteredPattern();
  } else {
    buzzerBackendErrorPattern();
  }
}

void setup() {
  Serial.begin(115200);
  delay(400);
  Serial.println("\n=== TransitGuard ESP32 RFID & GPS Firmware ===");

  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);

  SPI.begin(RC522_SCK_PIN, RC522_MISO_PIN, RC522_MOSI_PIN, RC522_SDA_PIN);
  rfid.PCD_Init();
  delay(50);

  byte version = rfid.PCD_ReadRegister(rfid.VersionReg);
  if (version == 0x00 || version == 0xFF) {
    Serial.println("[RC522] ERROR: Communication failure! Check 3.3V and SPI wiring.");
    rc522Healthy = false;
    buzzerBackendErrorPattern();
  } else {
    Serial.printf("[RC522] Initialized cleanly. Firmware reg: 0x%02X\n", version);
    rc522Healthy = true;
  }

  #if ENABLE_NEO6M_GPS
    gpsSerial.begin(9600, SERIAL_8N1, GPS_RX_PIN, GPS_TX_PIN);
    Serial.println("[GPS] NEO-6M UART2 initialized at 9600 baud.");
  #endif

  ensureWifiConnected();
  if (WiFi.status() == WL_CONNECTED) {
    sendHeartbeat();
    if (!rc522Healthy) {
      reportHardwareError("RC522_INIT_FAIL", "RC522 VersionReg returned 0x00/0xFF. Verify 3.3V and SPI pins.");
    }
  }
}

void loop() {
  ensureWifiConnected();

  #if ENABLE_NEO6M_GPS
    while (gpsSerial.available() > 0) {
      gps.encode(gpsSerial.read());
    }
  #endif

  unsigned long now = millis();
  if (now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeatMs = now;
    sendHeartbeat();
  }

  #if ENABLE_NEO6M_GPS
    if (now - lastGpsMs >= GPS_INTERVAL_MS) {
      lastGpsMs = now;
      sendGpsUpdate();
    }
  #endif

  if (rfid.PICC_IsNewCardPresent() && rfid.PICC_ReadCardSerial()) {
    String uid = formatUidHex(rfid.uid);
    if (uid != lastScannedUid || (now - lastScanMs) >= CARD_DEBOUNCE_MS) {
      lastScannedUid = uid;
      lastScanMs = now;
      handleRfidScan(uid);
    }
    rfid.PICC_HaltA();
    rfid.PCD_StopCrypto1();
  }
}
