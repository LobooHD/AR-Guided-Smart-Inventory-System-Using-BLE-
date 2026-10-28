// The board's Wi-Fi and its link to the locating service; see service_link.cpp.
#pragma once

#include <string>

// Starts joining the Wi-Fi in config.h and returns at once.
void beginWifi();

// True when on the Wi-Fi; otherwise retries now and then. Call every pass of loop().
bool wifiReady();

// Takes in any announcement from the locating service. Call while on the Wi-Fi.
void listenForService();

// POSTs one report (JSON) to the service; true when it answered 200.
bool postReport(const std::string& body);
