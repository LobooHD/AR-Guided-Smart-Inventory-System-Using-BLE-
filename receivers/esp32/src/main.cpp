// A fixed receiver (ADR-0006): listens for the project's beacons all the time and, once a second,
// tells the locating service how strongly it heard each one. It never connects to a beacon and
// never writes anything itself; the service does the locating. It also broadcasts as a beacon of
// its own (major 3, minor = its number), so the other boards hear it and the service can work
// out the room's size from the boards alone, with nothing measured by hand.

#include <Arduino.h>
#include <ArduinoJson.h>
#include <NimBLEDevice.h>

#include <algorithm>
#include <map>
#include <string>
#include <vector>

#include "config.h"
#include "ibeacon.h"
#include "service_link.h"

// Settings a config.h from before these existed doesn't have, with the behaviour boards had then.
#ifndef BOARD_ADVERTISE
// 1: the board also broadcasts as a beacon, so the service can size the room from the boards
// (layout "auto") and calibrate the boards' signal model. 0: listen only, which leaves the radio more
// time for the tools; use it to measure the difference (adverts per second on the setup page).
#define BOARD_ADVERTISE 1
#endif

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

// The middle reading of the second: one spike or one dropout doesn't move it.
int median(std::vector<int>& values) {
    std::sort(values.begin(), values.end());
    return values[values.size() / 2];
}

// Sends the last second's readings, or none. Taken every second whether or not they can be sent: a
// reading held through a Wi-Fi drop and sent a minute late would place the tool where it was.
void sendReport(bool online) {
    std::map<std::string, std::vector<int>> heard;
    if (xSemaphoreTake(g_lock, pdMS_TO_TICKS(50)) != pdTRUE) return;
    heard.swap(g_heard);
    xSemaphoreGive(g_lock);
    // An empty report still goes out: it tells the service the board is alive, and keeps the
    // restart watchdog from rebooting a board that simply hears no tool right now.
    if (!online) return;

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

    if (postReport(body)) g_lastAnswer = millis();
}
}  // namespace

void setup() {
    Serial.begin(115200);
    g_lock = xSemaphoreCreateMutex();
    g_lastAnswer = millis();
    beginWifi();

    NimBLEDevice::init("");
    NimBLEScan* scan = NimBLEDevice::getScan();
    scan->setScanCallbacks(&g_callbacks, false);
    // Passive: listen only, never ask a beacon for more. Duplicates wanted: every advert is a reading.
    scan->setActiveScan(false);
    scan->setDuplicateFilter(false);
    scan->setInterval(100);
    scan->setWindow(99);
    scan->start(0, false, true);
#if BOARD_ADVERTISE
    startAdvertising();
#else
    Serial.println("advert: off (BOARD_ADVERTISE 0), listening only");
#endif
    Serial.printf("receiver %s listening\n", RECEIVER_ID);
}

void loop() {
    static unsigned long lastReport = 0;
    unsigned long now = millis();
    bool online = wifiReady();
    if (online) listenForService();
    if (now - lastReport >= kReportEveryMs) {
        lastReport = now;
        sendReport(online);
        // Off the Wi-Fi, or on it with nothing answering: the service may be down (nothing to do
        // about that) or this board's radio may be wedged on its side; a restart tells them apart.
        // Read the clock again: sendReport() may just have moved g_lastAnswer past `now`.
        if (g_lastAnswer != 0 && millis() - g_lastAnswer > kGiveUpMs) {
            Serial.println("report: no answer for two minutes, restarting the board");
            delay(100);
            ESP.restart();
        }
    }
    delay(20);
}
