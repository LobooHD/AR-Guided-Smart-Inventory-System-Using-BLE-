# ADR-0008: An AR pin and arrow on top of the tracker, lined up by walking

**Status:** Proposed (on trial), 17 November 2026. Salem and his co-developer decided to build
AR on the tracker: first a pin and arrow lined up by walking, then printed pictures as an
option, with the beacon signal for the last metre. How that is done below (points 1 to 5) is the
author's design, reviewed by four agents and still to be confirmed by Salem; where a point goes
beyond what was decided, it says so. The core logic, the service fields and the camera view
(points 1, 2 and 5) are written; points 3 and 4 are not. Nothing has been measured in a room
yet. The Unity side (`GP.AR`, the camera screen, the one line changed in the Firebase
layer's `FirestoreMapping`) compiles in Unity 6000.3.0f1 (2026-11-17) and has not been run on a
phone.
**Changed by:** [ADR-0009](0009-camera-view-leads-to-a-zone.md) on 18 November 2026: the
circle is a zone of at least 2 m that most likely holds the tool, and point 3 is dropped.
**Builds on:** [ADR-0006](0006-fixed-receivers-locate-tools.md). Partly supersedes
[ADR-0007](0007-room-map-instead-of-ar-arrow.md): the room map stays as it is, and AR comes back
beside it without the marker and without any step for the worker.

## Context

ADR-0007 removed the AR arrow because the phone's AR session had no way to know where the
room's walls were without a printed marker or a tap in a known spot. Since then the phone itself
broadcasts as a beacon and the receivers place it on the room map like a tool. That gives two
tracks of the same phone: the camera's own path (ARCore: exact in shape, but in a frame that
starts wherever the app happened to be opened) and the receivers' fits of the phone (in the
room's metres, but one to two metres off each). Laying one over the other tells where the room
is in the camera's view, and all the worker has to do is walk.

Salem asked for an arrow in the camera view "like a hologram that you follow", getting stronger
towards the tool, and ruled out the old way of standing still and turning on the spot. His
standard stands: a worker can't be told how to hold the phone, to print, tape or tap.

Four reviews of the plan (AR and vision, radio, networks, software; 17 November) and the
simulations are in [the research note](../research/2026-11-17-ar-walk-alignment.md).

## Decision

**The tool's finder gets a "Find with camera" view: the camera picture with a pin and a circle
over the spot where the receivers place the tool, and an arrow to follow. The room is lined up
with the camera by matching the two tracks of the walking phone. Printed pictures on the walls
come second, as an optional way to make that exact.**

1. **Walk alignment (first).** The service sends the phone's last fits before the map's
   smoothing; the app pairs each with where the camera was over the seconds that fit was made
   from, and solves the turn and shift between the two frames (`GP.Core.Ar.WalkAligner`). Three
   things the reviews and simulations showed it must do, and it does:
   - match a fit with the window it came from, not the moment it is stamped with (a fit trails
     the phone by about 2.5 s; ignoring that doubled the error);
   - never compare the laptop's clock with the phone's: the offset is the fastest trip a
     document has made, on a clock of the service's that never steps;
   - fit the pull of the phone's facing on the fits. The body behind the phone shades the boards
     behind the walker, so every fit is pushed the way they walk, and on a walk with a corner
     that looks like a turn of the room.
2. **What is shown.** A pin with a circle whose size is the alignment's own stated uncertainty
   at the pin (1 to 2 m expected), an arrow ahead of the camera pointing along the floor at the
   pin, and "walk a few steps" until there is an answer. The arrow's glow follows the phone's
   own reading of the tool's beacon, which is also what finishes the last metre, as on the map.
3. **The phone's own signal along the path (after the first room test; the author's proposal).** The tool's signal
   strength, sampled along the camera's path, narrows the pin near the tool. Built only once
   recorded walks show what the walk alignment alone gives.
4. **Printed pictures (second, optional).** Large, different pictures on the walls at known
   places give the alignment at a glance. This goes against ADR-0007's "nothing to print", so
   the author proposes it gets its own ADR before it is built; the walk alignment must work
   without it.
5. **The room map stays** the fallback and the first thing shown (the author's proposal). On a
   phone without ARCore, or one that can't broadcast, the camera view isn't offered (the map
   already says when the phone can't broadcast). A refused camera, or no track from the
   receivers, is said in a sentence in the camera view, with the way back to the map.

## Consequences

- The worker does nothing but walk. About ten seconds of walking are needed before a pin shows,
  and it gets better with more; standing still gives nothing (a stand says nothing about the
  turn).
- Expect a rough pin, not an exact one, from walking alone: in simulation about 1 m off after
  12 s and 0.6 m after 30 s near the walk, more for a tool far from where the user walked, and
  worse on a single L-shaped walk if the body shades the boards strongly. UNVERIFIED in a room:
  the noise in the simulation is a guess. The first room test records walks to replace the
  guesses.
- The app needs the camera permission again, and ARCore (still installed since ADR-0007).
- A phone with the app open costs up to 30 Firestore writes and reads a minute, as since the
  phone's track was added.
- Known weak spots of the walk alignment, from the code check (simulated): a trip of the
  documents that is slow all the time, not just now and then, can't be seen and throws the
  match off (three seconds: 41° instead of 13°); a straight walk can't tell the body's pull
  from a shift; pacing less than about four metres gives no answer; and a move of the camera's
  map that the camera doesn't report is only let go of after many seconds, so the camera side
  has to watch for it (a jump of the pose, anchors).
- The receivers' weaknesses carry over: fits at the room's far end are pulled to the centre, a
  shaded board moves a fit by metres, and the phone is a directional transmitter. The pin can
  be no better than the fit of the tool it stands on.
- New in the app's core: `GP.Core.Ar` (the alignment maths and what the camera view shows,
  pure and unit tested, with a recorder of walks for replaying them as tests). New beside it:
  the `GP.AR` assembly for the camera side and the camera screen (`ArFinderScreen`).
- Holding the phone to a tool doesn't open its page while the camera view is up: the view says
  the tool is reached and offers the page (the author's choice, not part of the decision).
- The scene has AR objects again, generated by `GP > Build Main Scene` and saved switched off.
