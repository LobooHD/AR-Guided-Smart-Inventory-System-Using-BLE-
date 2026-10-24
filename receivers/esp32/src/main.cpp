// A fixed receiver (ADR-0006): listens for the project's beacons all the time and, once a second,
// tells the locating service how strongly it heard each one. It never connects to a beacon and
// never writes anything itself; the service does the locating. It also broadcasts as a beacon of
// its own (major 3, minor = its number), so the other boards hear it and the service can work
// out the room's size from the boards alone, with nothing measured by hand.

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
// A board that can't reach the Wi-Fi or the service for this long restarts itself: on 24 October
// a board sat powered and silent for an hour after a dropped connection, and only a power cycle
// brought it back. A restart costs ten seconds; a wedged board costs the whole room.
const unsigned long kGiveUpMs = 120000;
unsigned long g_lastAnswer = 0;
// Boards broadcast with major 3; tools are major 1, phones major 2.
const unsigned kBoardMajor = 3;
const signed char kMeasuredPower = -59;

// The number in the receiver's id ("r2" -> 2) is the minor it broadcasts; 0 means no number,
// and then the board stays quiet.
unsigned boardNumber() {
    unsigned n = 0;
    for (const char* p = RECEIVER_ID; *p; p++) {
        if (*p >= '0' && *p <= '9') n = n * 10 + (*p - '0');
    }
    return n;
}

// Non-connectable adverts every 100 ms, like the tools' beacons: the other boards take the
// median of a second's worth, the same as for any beacon.
void startAdvertising() {
    unsigned minor = boardNumber();
    if (minor == 0 || minor > 0xFFFF) {
        Serial.println("advert: receiver id has no number, not broadcasting");
        return;
    }
    std::vector<unsigned char> frame = buildIBeacon(PROJECT_UUID, kBoardMajor, minor, kMeasuredPower);
    if (frame.empty()) {
        Serial.println("advert: bad PROJECT_UUID, not broadcasting");
        return;
    }
    NimBLEAdvertisementData data;
    data.setFlags(BLE_HS_ADV_F_BREDR_UNSUP);
    data.setManufacturerData(frame.data(), frame.size());
    NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
    adv->setAdvertisementData(data);
    adv->setConnectableMode(BLE_GAP_CONN_MODE_NON);
    adv->setMinInterval(160);  // units of 0.625 ms: 100 ms
    adv->setMaxInterval(160);
    if (adv->start()) Serial.printf("advert: broadcasting as board %u\n", minor);
    else Serial.println("advert: could not start");
}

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

// What the Wi-Fi driver's status means, for the serial log; "network not found" and "wrong
// password" are the two that come up when setting a receiver up.
const char* wifiStatusText(wl_status_t status) {
    switch (status) {
        case WL_NO_SSID_AVAIL: return "network not found (is it 2.4 GHz, and spelled right?)";
        case WL_CONNECT_FAILED: return "connection refused (wrong password?)";
        case WL_CONNECTION_LOST: return "connection lost";
        case WL_DISCONNECTED: return "not connected yet";
        case WL_IDLE_STATUS: return "idle";
        default: return "unknown";
    }
}

// Lists the networks the board can see, once at start: the surest way to tell a misspelled
// name or a 5 GHz-only router from a wrong password.
void listNetworks() {
    Serial.println("wifi: networks in range:");
    int n = WiFi.scanNetworks();
    for (int i = 0; i < n && i < 20; i++) {
        Serial.printf("  \"%s\"  %d dBm  channel %d  %s\n", WiFi.SSID(i).c_str(), WiFi.RSSI(i), WiFi.channel(i),
                      WiFi.encryptionType(i) == WIFI_AUTH_OPEN ? "open" : "secured");
    }
    if (n <= 0) Serial.println("  (none)");
    WiFi.scanDelete();
}

// The driver's reason for dropping a connection attempt, in words. 15 and 202/203 mean the
// password; 201 means the network wasn't there; 2 and 3 are the router sending us away.
void onWifiEvent(WiFiEvent_t event, WiFiEventInfo_t info) {
    if (event != ARDUINO_EVENT_WIFI_STA_DISCONNECTED) return;
    int reason = info.wifi_sta_disconnected.reason;
    const char* why = "";
    switch (reason) {
        case 15: case 202: case 203: why = " (password rejected)"; break;
        case 201: why = " (network not found)"; break;
        case 2: case 3: why = " (router refused or dropped us)"; break;
        case 205: why = " (connection failed)"; break;
        default: break;
    }
    Serial.printf("wifi: disconnected, reason %d%s\n", reason, why);
}

void connectWifi() {
    if (WiFi.status() == WL_CONNECTED) return;
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);
    static bool listed = false;
    if (!listed) {
        listed = true;
        WiFi.onEvent(onWifiEvent);
        listNetworks();
    }
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    Serial.printf("wifi: joining \"%s\"\n", WIFI_SSID);
    unsigned long started = millis();
    while (WiFi.status() != WL_CONNECTED) {
        delay(500);
        if ((millis() - started) % 5000 < 500) Serial.printf("wifi: %s\n", wifiStatusText(WiFi.status()));
        // Start again every half minute: the driver sometimes gives up quietly after a failed try.
        if (millis() - started > 30000) {
            Serial.println("wifi: trying again");
            WiFi.disconnect();
            delay(500);
            WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
            started = millis();
        }
        // And after a few of those, the radio itself may be the problem: begin from scratch.
        if (millis() - g_lastAnswer > kGiveUpMs && g_lastAnswer != 0) {
            Serial.println("wifi: no luck for two minutes, restarting the board");
            delay(100);
            ESP.restart();
        }
    }
    Serial.printf("wifi: joined, address %s\n", WiFi.localIP().toString().c_str());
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
    int status = http.POST(String(body.c_str()));
    http.end();
    if (status == 200) g_lastAnswer = millis();
    else Serial.printf("report: service answered %d\n", status);
}
}  // namespace

void setup() {
    Serial.begin(115200);
    g_lock = xSemaphoreCreateMutex();
    g_lastAnswer = millis();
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
    startAdvertising();
    Serial.printf("receiver %s listening\n", RECEIVER_ID);
}

void loop() {
    static unsigned long lastReport = 0;
    unsigned long now = millis();
    if (now - lastReport >= kReportEveryMs) {
        lastReport = now;
        connectWifi();
        sendReport();
        // Joined the Wi-Fi but nothing answers: the service may be down (nothing to do about
        // that) or this board's connection may be dead on its side; a restart tells them apart.
        // Read the clock again: sendReport() may just have moved g_lastAnswer past `now`.
        if (g_lastAnswer != 0 && millis() - g_lastAnswer > kGiveUpMs) {
            Serial.println("report: no answer for two minutes, restarting the board");
            delay(100);
            ESP.restart();
        }
    }
    delay(20);
}
