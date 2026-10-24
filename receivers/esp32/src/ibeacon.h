// Picks the project's beacons out of Bluetooth adverts. The same iBeacon layout the phone's
// plugin reads: Apple's company id 0x004C, then 0x02 0x15, a 16-byte UUID, major, minor, power.
// Also builds the frame this board broadcasts itself, so the other boards can hear it.
#pragma once

#include <string>
#include <vector>

struct IBeacon {
    std::string uuid;  // "9DD3C467-8A71-4F61-9CCE-B5F011ACA86C", uppercase with dashes
    unsigned major;
    unsigned minor;
};

// True when `data` (the advert's manufacturer data, `length` bytes) is an iBeacon; fills `out`.
bool parseIBeacon(const unsigned char* data, size_t length, IBeacon& out);

// The id the service and Firestore use: "UUID:major:minor".
std::string beaconId(const IBeacon& beacon);

// The manufacturer data (company id first) of an iBeacon advert with these fields; empty when the
// UUID isn't 32 hex digits.
std::vector<unsigned char> buildIBeacon(const std::string& uuid, unsigned major, unsigned minor, signed char measuredPower);
