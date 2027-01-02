import { Download, Terminal } from 'lucide-react';

const FIRMWARE_CODE = `/*
 * TransitGuard — ESP32-WROOM-32 + RC522 RFID + Buzzer + Optional NEO-6M GPS
 * Compatible with Arduino IDE 2.x (Libraries: MFRC522, ArduinoJson, TinyGPSPlus)
 * Power RC522 strictly from 3.3V (NEVER 5V).
 */
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <SPI.h>
#include <MFRC522.h>
#include <ArduinoJson.h>
#include "secrets.h"

#define ENABLE_NEO6M_GPS 0
#define RC522_SDA_PIN   5
#define RC522_SCK_PIN   18
#define RC522_MOSI_PIN  23
#define RC522_MISO_PIN  19
#define RC522_RST_PIN   22
#define BUZZER_PIN      25
#define GPS_RX_PIN      16
#define GPS_TX_PIN      17

// Full source file located at /esp32/school_bus_rfid_gps/school_bus_rfid_gps.ino`;

export function WiringDiagrams() {
  const downloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const secretsTemplate = `#pragma once
#define WIFI_SSID        "YOUR_SCHOOL_WIFI_SSID"
#define WIFI_PASSWORD    "YOUR_WIFI_PASSWORD"
#define BACKEND_BASE_URL "${typeof window !== 'undefined' ? window.location.origin : 'https://your-server.example.com'}"
#define DEVICE_ID        "esp32_bus_01"
#define DEVICE_SECRET    "PASTE_ONE_TIME_DEVICE_SECRET_HERE"
`;

  return (
    <div className="space-y-6">
      {/* Wiring Schematics */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold font-display">RC522 RFID to ESP32-WROOM-32 Wiring</h3>
            <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">3.3V ONLY (No 5V)</span>
          </div>
          <svg viewBox="0 0 520 260" className="w-full h-56 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800" role="img" aria-label="RC522 to ESP32 wiring diagram">
            <rect x="24" y="24" width="150" height="212" rx="8" fill="#1E293B" />
            <text x="99" y="48" textAnchor="middle" fill="#F8FAFC" fontSize="12" fontWeight="700">RC522 (13.56 MHz)</text>
            <rect x="346" y="24" width="150" height="212" rx="8" fill="#0F172A" />
            <text x="421" y="48" textAnchor="middle" fill="#F8FAFC" fontSize="12" fontWeight="700">ESP32-WROOM-32</text>

            {[
              { left: 'SDA (SS)', right: 'GPIO 5', y: 74, color: '#2563EB' },
              { left: 'SCK', right: 'GPIO 18', y: 98, color: '#0284C7' },
              { left: 'MOSI', right: 'GPIO 23', y: 122, color: '#059669' },
              { left: 'MISO', right: 'GPIO 19', y: 146, color: '#D97706' },
              { left: 'RST', right: 'GPIO 22', y: 170, color: '#7C3AED' },
              { left: 'GND', right: 'GND', y: 194, color: '#64748B' },
              { left: '3.3V', right: '3V3 (Regulated)', y: 218, color: '#DC2626' },
            ].map((pin) => (
              <g key={pin.left}>
                <text x="160" y={pin.y + 4} textAnchor="end" fill="#CBD5E1" fontSize="10" fontFamily="monospace">{pin.left}</text>
                <line x1="174" y1={pin.y} x2="346" y2={pin.y} stroke={pin.color} strokeWidth="2.5" />
                <text x="360" y={pin.y + 4} fill="#CBD5E1" fontSize="10" fontFamily="monospace">{pin.right}</text>
              </g>
            ))}
          </svg>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Verify continuity and voltage with a multimeter before powering on. Connecting RC522 VCC to 5V will permanently damage the MFRC522 chip.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold font-display">Buzzer Driver &amp; Optional NEO-6M GPS</h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">NPN Transistor Protection</span>
          </div>
          <svg viewBox="0 0 520 260" className="w-full h-56 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800" role="img" aria-label="Buzzer transistor driver and NEO-6M GPS wiring diagram">
            <rect x="20" y="24" width="145" height="212" rx="8" fill="#0F172A" />
            <text x="92" y="48" textAnchor="middle" fill="#F8FAFC" fontSize="12" fontWeight="700">ESP32 Pins</text>
            <text x="150" y="84" textAnchor="end" fill="#CBD5E1" fontSize="10" fontFamily="monospace">GPIO 25 (Buzzer)</text>
            <text x="150" y="156" textAnchor="end" fill="#CBD5E1" fontSize="10" fontFamily="monospace">GPIO 16 (RX2)</text>
            <text x="150" y="182" textAnchor="end" fill="#CBD5E1" fontSize="10" fontFamily="monospace">GPIO 17 (TX2)</text>
            <text x="150" y="210" textAnchor="end" fill="#CBD5E1" fontSize="10" fontFamily="monospace">3V3 / GND</text>

            {/* Transistor block */}
            <rect x="215" y="58" width="120" height="44" rx="6" fill="#334155" />
            <text x="275" y="77" textAnchor="middle" fill="#F8FAFC" fontSize="10" fontWeight="600">1kΩ + 2N2222 NPN</text>
            <text x="275" y="92" textAnchor="middle" fill="#CBD5E1" fontSize="9">+ 1N4148 Flyback</text>
            <line x1="165" y1="80" x2="215" y2="80" stroke="#F59E0B" strokeWidth="2.5" />
            <line x1="335" y1="80" x2="380" y2="80" stroke="#F59E0B" strokeWidth="2.5" />

            <rect x="380" y="54" width="120" height="52" rx="8" fill="#1E293B" />
            <text x="440" y="77" textAnchor="middle" fill="#F8FAFC" fontSize="11" fontWeight="700">Piezo Buzzer</text>
            <text x="440" y="94" textAnchor="middle" fill="#94A3B8" fontSize="9">Success / Warning</text>

            {/* GPS block */}
            <rect x="340" y="132" width="160" height="96" rx="8" fill="#1E293B" />
            <text x="420" y="152" textAnchor="middle" fill="#F8FAFC" fontSize="11" fontWeight="700">NEO-6M GPS (Optional)</text>
            <line x1="165" y1="152" x2="340" y2="152" stroke="#16A34A" strokeWidth="2.5" />
            <text x="350" y="172" fill="#CBD5E1" fontSize="10" fontFamily="monospace">TX → GPIO 16</text>
            <line x1="165" y1="178" x2="340" y2="178" stroke="#0284C7" strokeWidth="2.5" />
            <text x="350" y="196" fill="#CBD5E1" fontSize="10" fontFamily="monospace">RX → GPIO 17</text>
            <line x1="165" y1="206" x2="340" y2="206" stroke="#DC2626" strokeWidth="2" />
            <text x="350" y="218" fill="#CBD5E1" fontSize="10" fontFamily="monospace">VCC 3.3V/5V · GND</text>
          </svg>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            If using a passive buzzer or active buzzer above 12mA, drive it through an NPN transistor (2N2222) with a 1k ohm base resistor. Enable GPS by setting <span className="font-mono">ENABLE_NEO6M_GPS 1</span>.
          </p>
        </div>
      </div>

      {/* Firmware & API Documentation */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-base font-semibold font-display">Arduino IDE 2 Firmware &amp; Credentials Template</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadFile('secrets.h', secretsTemplate)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download secrets.h Template
            </button>
          </div>
        </div>

        <pre className="p-4 text-xs font-mono bg-slate-950 text-slate-100 rounded-lg overflow-x-auto leading-relaxed">
          {FIRMWARE_CODE}
        </pre>

        <div className="grid md:grid-cols-2 gap-6 pt-2 text-xs text-slate-600 dark:text-slate-300">
          <div className="space-y-2">
            <h4 className="font-semibold text-sm text-slate-900 dark:text-slate-100">ESP32 HTTPS API Endpoints</h4>
            <ul className="space-y-1.5 font-mono">
              <li>POST /api/esp32/heartbeat (x-device-id, x-device-secret)</li>
              <li>POST /api/esp32/rfid-scan ({`{ "rfidUid": "04:A3:2B:1C" }`})</li>
              <li>POST /api/esp32/gps ({`{ "gpsFix": true, "latitude": ..., "longitude": ... }`})</li>
              <li>POST /api/esp32/error ({`{ "code": "RC522_INIT_FAIL", "message": "..." }`})</li>
            </ul>
          </div>
          <div className="space-y-2">
            <h4 className="font-semibold text-sm text-slate-900 dark:text-slate-100">macOS Setup &amp; Flashing Steps</h4>
            <ol className="space-y-1 list-decimal list-inside">
              <li>Install Node.js 20+ via Homebrew (`brew install node`) and run `npm install && npm run dev`.</li>
              <li>Open Arduino IDE 2, add Espressif ESP32 board manager URL, install `MFRC522`, `ArduinoJson`, and `TinyGPSPlus`.</li>
              <li>Copy `esp32/school_bus_rfid_gps/secrets.example.h` to `secrets.h` with your Wi-Fi and one-time Device Secret.</li>
              <li>Select board `ESP32 Dev Module`, connect USB-C/CP2102 port `/dev/cu.usbserial-*`, and Upload at 115200 baud.</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
