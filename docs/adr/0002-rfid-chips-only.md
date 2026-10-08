# ADR-0002: RFID (NFC) chips only, no Bluetooth tags

**Status:** Superseded by [ADR-0005](0005-beacons-replace-rfid.md) (2026-10-08): the RFID chips are dropped; each tool has a Bluetooth beacon instead.
**Date:** 2026-10-02 (revised the same day)
**Deciders:** Salem and the GP team

## Context

Each dummy tool gets a tag. The user scans a tool with a Samsung phone to open its page, and
the AR view guides the user to a selected tool. The PD3 deck planned Galaxy SmartTags. The
first draft of this ADR added a Bluetooth beacon per tool for proximity. Salem chose RFID
chips only.

## Decision

One **RFID chip per tool**: an HF/NFC chip (NTAG215 or NTAG216 sticker or fob, 13.56 MHz)
that the phone reads natively by tapping.

- **Scan to open:** tap the chip anywhere in the app to open that tool's page.
- **Guidance:** AR arrows point to the tool's stored **Location**, measured from a printed
  marker. "Tool close" comes from the AR distance (within 3 m).
- **Reached:** within 1 m by AR, or for certain by tapping the tool's chip while tracking it.

## Options Considered

### Option A: Galaxy SmartTag
**Cons:** no public SDK; rotating Bluetooth IDs (a privacy feature) mean the app cannot tell
which tool is which. Rejected: "I'll be very limited."

### Option B: NFC chip + Bluetooth beacon
**Pros:** a live "getting closer" signal.
**Cons:** two tags per tool, location and Bluetooth permissions, distance only accurate to
±1 to 3 m indoors. Rejected in favour of chips only.

### Option C: UHF RFID + external handheld reader
**Pros:** real long-range RFID (several metres) with a live signal.
**Cons:** phones cannot read UHF; needs a Bluetooth sled reader (for example Zebra RFD40 or
Chainway R6) costing hundreds of dollars, plus its SDK. Rejected: too expensive, and the team
will not add a reader later.

### Option D: RFID (NFC) chips only (chosen)
**Pros:** one cheap tag per tool, no extra hardware, only the camera permission, a tap is
certain proof the user is at the tool.
**Cons:** no live radio signal while walking; guidance relies on stored positions being
measured correctly and on the AR marker being seen.

## Consequences

- The app asks only for the camera. No location or Bluetooth permission.
- Stored positions in `locations` must be measured carefully; a wrong position sends the user
  to the wrong shelf until they tap the chip.
- No external reader is planned. The phone's own NFC is the only reader.
- A plain chip UID can be copied. Upgrade path: NTAG 424 DNA (signed reads).
