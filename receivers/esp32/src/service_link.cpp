// The board's side of the Wi-Fi: joining it without ever blocking the scan, finding the locating
// service (discovery.h), and sending it a report over one kept-open connection.

#include "service_link.h"

#include <Arduino.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiUdp.h>

#include "config.h"
#include "discovery.h"

#ifndef SERVICE_DISCOVERY
// 1: report to the service that announces itself on the Wi-Fi (discovery.h), so a new laptop
// address needs no reflash; SERVICE_URL is used until one is heard. 0: SERVICE_URL only.
#define SERVICE_DISCOVERY 1
#endif

namespace {
// While the Wi-Fi is down the board keeps scanning and starts a fresh join this often; the
// driver also reconnects by itself in between.
const unsigned long kRejoinEveryMs = 30000;
unsigned long g_lastJoin = 0;
// An announcement older than this is forgotten and SERVICE_URL is used again, so a service that
// moved and then stopped announcing can't strand the board.
const unsigned long kForgetServiceMs = 120000;
std::string g_discoveredUrl;
unsigned long g_discoveredAt = 0;
WiFiUDP g_discovery;
bool g_discoveryListening = false;
// One TCP connection kept open between reports (HTTP keep-alive) instead of a new one a second:
// less Wi-Fi airtime taken from the scan, which shares the one radio.
WiFiClient g_tcp;
HTTPClient g_http;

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

}  // namespace

// Starts joining the Wi-Fi; never waits for it. The scan and the reports' clock keep running
// while the driver connects, and the watchdog in loop() restarts a board that stays cut off.
void beginWifi() {
    WiFi.mode(WIFI_STA);
    // No WiFi.setSleep(false): with Bluetooth on, Wi-Fi sleeps outside its share of the radio
    // whatever this says (Espressif's coexistence guide), so it bought nothing.
    static bool listed = false;
    if (!listed) {
        listed = true;
        WiFi.onEvent(onWifiEvent);
        listNetworks();
    }
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    g_lastJoin = millis();
    Serial.printf("wifi: joining \"%s\"\n", WIFI_SSID);
}

// True when the board is on the Wi-Fi. Otherwise it says why now and then, and every half
// minute starts a fresh join: the driver sometimes gives up quietly after a failed try.
bool wifiReady() {
    static bool wasConnected = false;
    if (WiFi.status() == WL_CONNECTED) {
        if (!wasConnected) {
            wasConnected = true;
            Serial.printf("wifi: joined, address %s\n", WiFi.localIP().toString().c_str());
        }
        return true;
    }
    if (wasConnected) {
        wasConnected = false;
        g_discoveryListening = false;
        // The socket to the service died with the link; reusing it after the rejoin would cost
        // a report and a timeout.
        g_tcp.stop();
        // The driver reconnects by itself first; the fresh join below is the backstop for when
        // it gives up, not a second attempt on top of it.
        g_lastJoin = millis();
        Serial.println("wifi: connection lost");
    }
    unsigned long now = millis();
    if (now - g_lastJoin > kRejoinEveryMs) {
        Serial.printf("wifi: %s; trying again\n", wifiStatusText(WiFi.status()));
        WiFi.disconnect();
        delay(100);
        WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
        g_lastJoin = now;
    }
    return false;
}

// Hears the service's announcements (discovery.h) and remembers where it is.
void listenForService() {
#if SERVICE_DISCOVERY
    if (!g_discoveryListening) g_discoveryListening = g_discovery.begin(kDiscoveryPort) == 1;
    // A few packets a pass at most, so a flood on the port can't hold up the scan's reports.
    for (int i = 0; i < 4 && g_discovery.parsePacket() > 0; i++) {
        char packet[32];
        int got = g_discovery.read(packet, sizeof packet);
        // The rest of a long packet has to be read out, or the next parsePacket() says nothing.
        while (g_discovery.read() >= 0) {
        }
        unsigned port = got > 0 ? parseAnnouncement(packet, static_cast<size_t>(got)) : 0;
        if (port == 0) continue;
        std::string url = reportUrl(g_discovery.remoteIP().toString().c_str(), port);
        if (url != g_discoveredUrl) Serial.printf("service: heard at %s\n", url.c_str());
        g_discoveredUrl = url;
        g_discoveredAt = millis();
    }
#endif
}

namespace {
// Where reports go. A board stays with the service it reports to while that service answers, and
// only after a few failed reports in a row moves to the one announcing itself lately (or back to
// SERVICE_URL). So a second service on the Wi-Fi (a laptop running a dry run) can't pull the
// boards away from a working one, and one stray announcement can't take a board's reports and key.
const int kSwitchAfterFailures = 3;
const unsigned long kFirstListenMs = 3000;
std::string g_target;
int g_failures = 0;

bool heardLately() { return !g_discoveredUrl.empty() && millis() - g_discoveredAt < kForgetServiceMs; }

void pickTarget() {
    std::string next = heardLately() && g_discoveredUrl != g_target ? g_discoveredUrl : std::string(SERVICE_URL);
    if (next == g_target) return;
    Serial.printf("service: reporting to %s\n", next.c_str());
    g_target = next;
    // The open connection is to the old one.
    g_tcp.stop();
}

int post(const std::string& body) {
    g_http.setReuse(true);
    g_http.setConnectTimeout(1000);
    g_http.setTimeout(1500);
    if (!g_http.begin(g_tcp, g_target.c_str())) {
        Serial.printf("report: bad service address %s\n", g_target.c_str());
        return -1;
    }
    g_http.addHeader("Content-Type", "application/json");
    int status = g_http.POST(String(body.c_str()));
    // end() keeps the connection open for the next report when the service allowed it.
    g_http.end();
    return status;
}
}  // namespace

bool postReport(const std::string& body) {
    if (g_target.empty()) {
#if SERVICE_DISCOVERY
        // The first choice waits a few seconds for an announcement (they come every 2 s), or
        // SERVICE_URL would always win and the board would stay with it while it answers.
        static bool waiting = false;
        static unsigned long waitingSince = 0;
        if (!heardLately()) {
            if (!waiting) {
                waiting = true;
                waitingSince = millis();
            }
            if (millis() - waitingSince < kFirstListenMs) return false;
        }
#endif
        pickTarget();
    }
    bool reused = g_tcp.connected();
    int status = post(body);
    // A kept-open socket the service had already closed fails before anything is sent: try once
    // more on a fresh one rather than lose the second. Not on a fresh connection (the service is
    // away, a retry only doubles the wait) nor on a read timeout (the service may have the report).
    if (status < 0 && reused && status != HTTPC_ERROR_READ_TIMEOUT) {
        g_tcp.stop();
        status = post(body);
    }
    if (status == 200) {
        g_failures = 0;
        return true;
    }
    Serial.printf("report: %s answered %d\n", g_target.c_str(), status);
    // A refused or timed-out connection is not worth reusing.
    g_tcp.stop();
    if (++g_failures >= kSwitchAfterFailures) {
        g_failures = 0;
        pickTarget();
    }
    return false;
}
