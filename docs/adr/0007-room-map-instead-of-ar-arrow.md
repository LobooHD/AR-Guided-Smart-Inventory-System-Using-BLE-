# ADR-0007: The room map replaces the AR arrow

**Status:** Accepted, 24 October 2026. Partly superseded by
[ADR-0008](0008-ar-pin-on-the-tracker.md) on 17 November 2026: the room map stays, and a camera view
comes back beside it without the marker.
**Builds on:** [ADR-0006](0006-fixed-receivers-locate-tools.md). Supersedes the AR guidance of
[ADR-0003](0003-unity-ui-toolkit.md) and the turn-based arrow of ADR-0005.

## Context

Since ADR-0006 the fixed receivers place a tool in the room's metres (23 October: within 15 cm
of a tape measure, confidence 0.93, once the room was calibrated and a board taken off a steel
case). The phone's AR arrow could point at that spot only once it knew where the room's walls
were inside ARCore's session frame, and the only ways to tell it were a printed marker laid in a
known spot, or the person standing in a known spot and tapping. Both put a step on the worker
before every walk; the marker also turned out never to have been made. The alternatives were
reviewed on 23 October: the phone or the boards broadcasting so the phone ranges itself (the
single-antenna guessing the receivers were bought to escape, plus a compass 10 to 30 degrees
off indoors), cloud anchors (a week and an API key), or no arrow. Salem's standard stands: a
worker can't be told to print, tape or tap anything.

## Decision

**The tool's page shows the room from above with the tool's dot, straight from the receivers,
and that is how a tool is found. The AR arrow, the marker and everything that only served them
are removed.**

- The finder keeps two cards: "In the room" (the plan, the boards, the dot, "About 1.5 m from
  the left wall, 1.4 m in from the door · Sure · just now") and "Beacon signal" (the phone's
  own reading for the last metre: close, right here).
- Next: the phone broadcasts as a beacon too, the receivers place it like a tool, and the map
  shows the person and the tool. Direction, if ever shown, comes from how the two dots move,
  never from a guess.
- Removed: `GP.AR` (marker origin, arrow view, guidance loop, turn-based beacon search), the
  reference image library and the printed marker, the Find with AR screen, and the Core
  navigation classes that only fed the arrow (direction resolver, cue stabiliser, sweep, fix,
  walk check, hold-offset learner, receiver target). AR Foundation stays installed and unused
  for now.

## Consequences

- Nothing for the worker to do in a room beyond opening the tool's page. A new room needs the
  boards taped up and measured on the setup page, as before, and nothing else.
- The app no longer needs the camera or AR support; the Android build still carries ARCore
  until the package is dropped, which is a separate clean-up.
- The AR arrow's code is in git history (up to commit `c1258b3`) should a marker-free anchor
  such as cloud anchors ever make it worth bringing back.
