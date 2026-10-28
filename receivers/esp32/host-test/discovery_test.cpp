// Host test for the pure parts of the firmware: g++ -std=c++17 -Isrc host-test/discovery_test.cpp src/discovery.cpp && ./a.out
#include <cassert>
#include <cstdio>
#include <cstring>

#include "discovery.h"

static unsigned parse(const char* s) { return parseAnnouncement(s, std::strlen(s)); }

int main() {
    assert(parse("SHELFINDER 1 8787") == 8787);
    assert(parse("SHELFINDER 1 1") == 1);
    assert(parse("SHELFINDER 1 65535") == 65535);
    assert(parse("SHELFINDER 1 65536") == 0);
    assert(parse("SHELFINDER 1 0") == 0);
    assert(parse("SHELFINDER 1 ") == 0);
    assert(parse("SHELFINDER 1 87a7") == 0);
    assert(parse("SHELFINDER 1 878700") == 0);
    assert(parse("SHELFINDER 2 8787") == 0);
    assert(parse("shelfinder 1 8787") == 0);
    assert(parse("") == 0);
    assert(parseAnnouncement(nullptr, 5) == 0);
    // Not NUL-terminated: only `length` bytes count.
    const char raw[] = {'S','H','E','L','F','I','N','D','E','R',' ','1',' ','8','7','8','7','9'};
    assert(parseAnnouncement(raw, 17) == 8787);
    assert(reportUrl("192.168.1.150", 8787) == "http://192.168.1.150:8787/report");
    std::puts("discovery: all passed");
    return 0;
}
