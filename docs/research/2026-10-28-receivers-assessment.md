# Receivers and locating service: assessment, 2026-10-28

Asked by Salem's co-developer: is the ESP32 receiver system working as intended, what are its
weak points, and would an MQTT broker help. Code read: `receivers/` on branch
`feature/receiver-heights` (41ae714). Online sources are listed at the end. Shared write-ups:
"ESP32 tracking assessment and MQTT verdict" and "Receiver and tracker fixes: plan" (Claude Docs).

## Verdict

- Working as designed: four boards report once a second, the service places tools and the phone
  and writes Firestore. Line of sight: 0.15 m at good spots, about 0.9 m at the presentation
  room's centre (2026-10-25). Shadowed spots (TV, furniture, a body): 1.5 to 3.7 m off. That is
  bias, which smoothing can't remove.
- MQTT: not adopted. It doesn't change accuracy, and on its own it doesn't fix the boards'
  compiled-in laptop address (a broker's address changes the same way). Discovery by broadcast
  and HTTP keep-alive give the same gains with nothing new to run. Worth revisiting if a second
  program (for example an AI model) needs the raw readings streamed.

## Weak points found, and what was done (branch fix/receiver-hardening)

| Weak point | Done |
|---|---|
| `GET /positions` ticked the tracker | Fixed: it reads the last tick |
| A lapsed fix could be rewritten with a fresh time | Fixed: not rewritten |
| Confidence "Sure" on fixes resting on one shaded board (4 boards = 1 spare reading after fitting x, z, loudness) | Fixed: leave-one-out refit lowers it; 3 boards never "Sure"; smoothed |
| A new TCP connection every second; blocking 2 s POST | Better: one kept-open connection, 1 s connect and 1.5 s answer timeouts. A post still blocks the loop (scanning goes on in the Bluetooth task) for up to about 2.5 s when the service hangs |
| Wi-Fi rejoin blocked the scan and the reports | Fixed: non-blocking; late readings dropped |
| Laptop address compiled into each board | Fixed: the service announces itself (UDP 8788); `SERVICE_URL` is the fallback |
| `WiFi.setSleep(false)` | Removed: no effect with Bluetooth on (Espressif coexistence guide) |
| Radio time lost to Wi-Fi and the board's own advertising: unmeasured | `/s` on the setup page and `BOARD_ADVERTISE 0`; measurement still to do |
| Channels 37/38/39 mixed in one reading | Service and phone support one advertising set per channel; the beacon re-setup is still to do |
| Extra boards | Not possible: Salem can't buy more hardware (2026-10-28) |

## What the sources say (summary)

- ESP32-S3 Wi-Fi and BLE share one radio by time slices; BLE scan with Wi-Fi connected is
  supported and stable, no duty-cycle figure published. Wi-Fi sleeps outside its slice even with
  power save off. No API to change the split on the S3.
- RSSI positioning in a room of this size: about 1.5 m mean with 6 anchors, about 1 m with
  per-channel RSSI combined (Milano et al. 2024). Channels differ by up to 6 dB. Kalman filtering
  gave about 2% (TJET). Anchor density matters most (Faragher and Harle).
- Direction finding: not supported by the ESP32-S3; needs dedicated kits and tags. The IN100's
  CTE option is unverified with any locator.
- AR heading without a marker: no published BLE + ARCore heading result found. LocBLE (CoNEXT
  2017) solves the tag in the phone's own motion frame from a short L-shaped walk, 1.8 m indoors.

## Still open

- Measure `/s` per board with `BOARD_ADVERTISE` on and off.
- Re-set the beacon with three advertising sets and recalibrate the signal model.
- UNVERIFIED: whether the iPhone hotspot and the home router forward UDP broadcasts.
- The firmware changes were syntax-checked against stub headers only; build and flash on the
  laptop.

## Sources

- https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/coexist.html
- https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/wifi-driver/wifi-performance-and-power-save.html
- https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/api-guides/ble/ble-feature-support-status.html
- https://www.repository.cam.ac.uk/bitstream/1810/297672/3/multichannelbeacon.pdf
- https://www.cl.cam.ac.uk/~rkh23/site/publication/pub42
- https://mdpi.com/1424-8220/24/2/376
- https://tjet.udsm.ac.tz/index.php/tjet/article/view/803
- https://inplay-tech.com/s/NanoBeacon-Config-Tool-User-Guide-EN-1.pdf
- https://rtcl.eecs.umich.edu/rtclweb/assets/publications/2017/LocBLE_conext.pdf
