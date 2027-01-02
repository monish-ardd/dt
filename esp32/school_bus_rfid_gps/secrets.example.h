#pragma once

// Copy this file to secrets.h in the same folder and fill in your credentials.
// NEVER commit secrets.h to Git or public repositories.

#define WIFI_SSID        "YOUR_SCHOOL_WIFI_SSID"
#define WIFI_PASSWORD    "YOUR_WIFI_PASSWORD"

// Full origin of your TransitGuard server (no trailing slash)
#define BACKEND_BASE_URL "https://your-transitguard-server.example.com"

// Register the device in Admin -> Hardware & Firmware to generate these values
#define DEVICE_ID        "esp32_bus_01"
#define DEVICE_SECRET    "PASTE_ONE_TIME_DEVICE_SECRET_HERE"

// Optional: Paste your server's Root CA PEM certificate for strict TLS pinning
// #define ROOT_CA_CERT "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n"
