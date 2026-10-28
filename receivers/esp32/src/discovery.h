// Finding the locating service on the Wi-Fi without its address compiled in. The service
// broadcasts "SHELFINDER 1 <port>" on UDP every couple of seconds (receivers/service/src/
// discovery.ts); a board that hears it reports to that sender on that port. Pure, so it is tested
// on the computer (host-test/discovery_test.cpp) as well as used on the board.
#pragma once

#include <cstddef>
#include <string>

// The UDP port the service announces itself on.
const unsigned kDiscoveryPort = 8788;

// The service's HTTP port from one announcement, or 0 when the packet isn't one.
unsigned parseAnnouncement(const char* data, size_t length);

// "http://<ip>:<port>/report" for a service at that address.
std::string reportUrl(const std::string& ip, unsigned port);
