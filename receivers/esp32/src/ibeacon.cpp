#include "ibeacon.h"

#include <cstdio>

namespace {
const size_t kIBeaconLength = 25;  // company id (2) + type (1) + length (1) + uuid (16) + major (2) + minor (2) + power (1)

char hexDigit(unsigned value) {
    return static_cast<char>(value < 10 ? '0' + value : 'A' + value - 10);
}
}  // namespace

bool parseIBeacon(const unsigned char* data, size_t length, IBeacon& out) {
    if (data == nullptr || length < kIBeaconLength) return false;
    // Company id is little-endian 0x004C (Apple); then the iBeacon type and length bytes.
    if (data[0] != 0x4C || data[1] != 0x00 || data[2] != 0x02 || data[3] != 0x15) return false;

    std::string uuid;
    uuid.reserve(36);
    for (size_t i = 0; i < 16; i++) {
        if (i == 4 || i == 6 || i == 8 || i == 10) uuid += '-';
        uuid += hexDigit(data[4 + i] >> 4);
        uuid += hexDigit(data[4 + i] & 0x0F);
    }
    out.uuid = uuid;
    out.major = (static_cast<unsigned>(data[20]) << 8) | data[21];
    out.minor = (static_cast<unsigned>(data[22]) << 8) | data[23];
    return true;
}

std::string beaconId(const IBeacon& beacon) {
    char tail[16];
    snprintf(tail, sizeof tail, ":%u:%u", beacon.major, beacon.minor);
    return beacon.uuid + tail;
}

namespace {
int hexValue(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
}
}  // namespace

std::vector<unsigned char> buildIBeacon(const std::string& uuid, unsigned major, unsigned minor, signed char measuredPower) {
    std::vector<unsigned char> bytes;
    bytes.reserve(kIBeaconLength);
    bytes.push_back(0x4C);
    bytes.push_back(0x00);
    bytes.push_back(0x02);
    bytes.push_back(0x15);
    int digits = 0, high = -1;
    for (char c : uuid) {
        if (c == '-') continue;
        int v = hexValue(c);
        if (v < 0) return {};
        if (high < 0) {
            high = v;
        } else {
            bytes.push_back(static_cast<unsigned char>((high << 4) | v));
            high = -1;
        }
        digits++;
    }
    if (digits != 32) return {};
    bytes.push_back(static_cast<unsigned char>(major >> 8));
    bytes.push_back(static_cast<unsigned char>(major & 0xFF));
    bytes.push_back(static_cast<unsigned char>(minor >> 8));
    bytes.push_back(static_cast<unsigned char>(minor & 0xFF));
    bytes.push_back(static_cast<unsigned char>(measuredPower));
    return bytes;
}
