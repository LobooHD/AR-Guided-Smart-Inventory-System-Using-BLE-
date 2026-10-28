#include "discovery.h"

#include <cstring>

namespace {
const char kPrefix[] = "SHELFINDER 1 ";
}  // namespace

unsigned parseAnnouncement(const char* data, size_t length) {
    const size_t prefix = sizeof kPrefix - 1;
    if (data == nullptr || length <= prefix || length > prefix + 5) return 0;
    if (std::memcmp(data, kPrefix, prefix) != 0) return 0;
    unsigned port = 0;
    for (size_t i = prefix; i < length; i++) {
        if (data[i] < '0' || data[i] > '9') return 0;
        port = port * 10 + static_cast<unsigned>(data[i] - '0');
    }
    return port >= 1 && port <= 65535 ? port : 0;
}

std::string reportUrl(const std::string& ip, unsigned port) {
    return "http://" + ip + ":" + std::to_string(port) + "/report";
}
