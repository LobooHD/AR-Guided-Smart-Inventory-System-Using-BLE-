# ADR-0009: The camera view leads to a zone, not to a spot

**Status:** Accepted by Salem on 18 November 2026 (his choice among three options put to him
that day). Built on `feature/ar-finder-screen` and walked once in the home room the same
evening, after which Salem asked for the arrow inside the circle too (point 2).
**Builds on:** [ADR-0008](0008-ar-pin-on-the-tracker.md). Replaces its point 2's circle ("the
alignment's own stated uncertainty") and drops its point 3 (narrowing the pin with the phone's
own signal along the path), which was tried and does not work.

## Context

Six room tests on 17 and 18 November
([research note](../research/2026-11-17-ar-walk-alignment.md)) put the pin 0.3 to 2.5 m from
the tool in the home room (3.89 by 6.43 m, four boards). In the sixth the pin stood 1.8 m
from the tool for the whole search while the line-up called itself good to 0.3 m, and the user
stood on the pin for two minutes.

Everything on the radio's side that could have narrowed it was tried on the recordings on
18 November and did not:

- a path-loss fit of the phone's own readings of the tool along the camera's path: 0.3 to
  5.2 m, unstable;
- matching the phone's four board levels against the tool's four along the walk (the sixth
  search): the best matches sit 2 m from the tool, no better than the middle of the walk;
- refitting the receivers' model (exponent 1.5 to 3.5, loudness cap 6 dB, 12 dB or none) on
  the measuring walk's four stands: mean error 1.5 to 1.9 m in every variant;
- the phone's signal as "warmer, colder" (the fifth and sixth searches): over a step of half
  a metre or more in four seconds the smoothed reading moved the right way 318 times and the
  wrong way 317.

Neither the line-up's own figure nor the receivers' confidence says which pin is a good one.
What is left that would give an exact spot is something to see (a printed marker) or other
hardware (UWB), both declined before.

## Decision

**The camera view promises a zone: a circle at least 4 m across that most likely holds the tool,
and from there the user looks, with the phone's own signal saying only what it can.**

1. A pin the receivers placed has a circle of at least 2 m radius (`ArFinderTuning.ZoneMetres`).
   Over the three recorded searches that ended with the phone on the tool, a 2 m circle held
   the tool in 85 % of 91 looks (56 %, all and 87 % search by search); 1.5 m in 40 %.
   **UNVERIFIED** beyond those three searches, one room and one phone.
2. The arrow leads to the circle and the headline counts the metres to its line. Inside the
   circle, or with the tool heard loudly, the view says "Look around here". Inside the circle
   the arrow goes on to its middle, called "the best guess", until the phone is within a
   metre of it; there the arrow goes, the pin's small arrow goes and its beam fades. Heard
   loudly from outside the circle there is no arrow: the tool is then a few steps from the
   phone, and the circle's middle is not. (As first
   built there was no arrow anywhere inside the circle. In a room as wide as the circle that
   left no arrow at all: in the first walk the pin went up with Salem already inside, and he
   asked for it back.)
3. The signal meter speaks in levels, not metres: "Weak", "Strong: within a few steps"
   (-54 dBm or louder, held down to -58) and "Right here" (held against the tool). In the
   room about the same reading came from half a metre in one search and from two metres in
   the next.
4. Nothing says where the tool "is": the words say "most likely".
5. Holding the phone to the tool still ends the search, and the touched spot is still an exact
   pin with a half-metre circle.
6. A place the receivers are unsure of still gets its pin and circle. (Added the same evening:
   as first built the view refused a pin under a confidence of 0.3, the room map's line for
   "roughly". In the second walk the confidence stayed at 0.15 to 0.25, the place was 0.7 to
   0.9 m from the tool, and Salem had no circle and no arrow for a minute. The confidence
   had already been found not to say which places are off; the circle is what says how far
   to trust the pin. Under 0.3 the circle does not grow further as the confidence falls:
   nothing measured says it should.)

## Consequences

- In a room the size of the home room the circle is as wide as the room: the view says which
  part of the room, not which shelf. The author's reading is that this is what four boards
  and signal strength give.
- A search that happens to be good (the fifth test's 0.4 m) looks no better than one that is
  not. That is the price of not claiming what can't be told apart.
- An exact spot needs another source (a marker to see, or UWB); either would be a new
  decision.
