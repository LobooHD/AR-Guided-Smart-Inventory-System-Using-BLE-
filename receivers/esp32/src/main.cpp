// A fixed receiver (ADR-0006): listens for the project's beacons all the time and, once a second,
// tells the locating service how strongly it heard each one. It never connects to a beacon and
// never writes anything itself; the service does the locating.

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <NimBLEDevice.h>
#include <WiFi.h>

#include <algorithm>
#include <map>
#include <string>
#include <vector>

#include "config.h"
#include "ibeacon.h"

namespace {
const unsigned long kReportEveryMs = 1000;
const size_t kMaxBeacons = 64;

// Readings heard since the last report, per beacon id. Filled from the scan callback, drained on
// the main loop; the lock keeps the two apart.
std::map<std::string, std::vector<int>> g_heard;
SemaphoreHandle_t g_lock;

class ScanCallbacks : public NimBLEScanCallbacks {
    void onResult(const NimBLEAdvertisedDevice* device) override {
        if (!device->haveManufacturerData()) return;
        std::string data = device->getManufacturerData();
        IBeacon beacon;
        if (!parseIBeacon(reinterpret_cast<const unsigned char*>(data.data()), data.size(), beacon)) return;
        if (beacon.uuid != PROJECT_UUID) return;

        std::string id = beaconId(beacon);
        if (xSemaphoreTake(g_lock, pdMS_TO_TICKS(5)) != pdTRUE) return;
        if (g_heard.size() < kMaxBeacons || g_heard.count(id)) g_heard[id].push_back(device->getRSSI());
        xSemaphoreGive(g_lock);
    }
};

ScanCallbacks g_callbacks;

void connectWifi() {
    if (WiFi.status() == WL_CONNECTED) return;
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    Serial.print("wifi: connecting");
    while (WiFi.status() != WL_CONNECTED) {
        delay(500);
        Serial.print('.');
    }
    Serial.printf("\nwifi: %s\n", WiFi.localIP().toString().c_str());
}

// The middle reading of the second: one spike or one dropout doesn't move it.
int median(std::vector<int>& values) {
    std::sort(values.begin(), values.end());
    return values[values.size() / 2];
}

void sendReport() {
    std::map<std::string, std::vector<int>> heard;
    if (xSemaphoreTake(g_lock, pdMS_TO_TICKS(50)) != pdTRUE) return;
    heard.swap(g_heard);
    xSemaphoreGive(g_lock);
    if (heard.empty()) return;

    JsonDocument doc;
    doc["receiver"] = RECEIVER_ID;
    doc["key"] = RECEIVER_KEY;
    JsonArray readings = doc["readings"].to<JsonArray>();
    for (auto& entry : heard) {
        JsonObject r = readings.add<JsonObject>();
        r["beacon"] = entry.first;
        r["rssi"] = median(entry.second);
        r["n"] = entry.second.size();
    }
    std::string body;
    serializeJson(doc, body);

    HTTPClient http;
    http.setTimeout(2000);
    http.begin(SERVICE_URL);
    http.addHeader("Content-Type", "application/json");
    int status = http.POST(reinterpret_cast<const uint8_t*>(body.data()), body.size());
    http.end();
    if (status != 200) Serial.printf("report: service answered %d\n", status);
}
}  // namespace

void setup() {
    Serial.begin(115200);
    g_lock = xSemaphoreCreateMutex();
    connectWifi();

    NimBLEDevice::init("");
    NimBLEScan* scan = NimBLEDevice::getScan();
    scan->setScanCallbacks(&g_callbacks, false);
    // Passive: listen only, never ask a beacon for more. Duplicates wanted: every advert is a reading.
    scan->setActiveScan(false);
    scan->setDuplicateFilter(false);
    scan->setInterval(100);
    scan->setWindow(99);
    scan->start(0, false, true);
    Serial.printf("receiver %s listening\n", RECEIVER_ID);
}

void loop() {
    static unsigned long lastReport = 0;
    unsigned long now = millis();
    if (now - lastReport >= kReportEveryMs) {
        lastReport = now;
        connectWifi();
        sendReport();
    }
    delay(20);
}
