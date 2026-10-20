# ADR-0003: Unity UI Toolkit for screens

**Status:** Accepted
**Date:** 2026-10-02

## Context

Every screen shares one look. At the time of this decision it was black with cyan outlines, chosen
because it was simple for the first demo; since then it has become near-black with a lime accent (see
[the style guide](../design/ui-style-guide.md)). The look changed, the decision below did not: we want
that look defined once.

## Decision

Build screens with **UI Toolkit** (UXML layout + USS styles). All colours, spacing and border
widths are USS variables in `Assets/_Project/UI/Theme/Theme.uss`.

## Options Considered

- **uGUI (Canvas):** mature, lots of tutorials, but styling is per-component in the Inspector,
  so the theme ends up copied onto every prefab.
- **UI Toolkit (chosen):** CSS-like, variables, layouts are text files that diff cleanly in git.
  Weaker for world-space UI, which we do not need (AR arrows are 3D meshes).

## Consequences

- Theme changes are one-file edits.
- Screen layouts are reviewable in pull requests.
- If we later need UI floating in the AR world, that one panel can use uGUI world-space.
