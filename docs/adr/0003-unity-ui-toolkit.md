# ADR-0003: Unity UI Toolkit for screens

**Status:** Accepted
**Date:** 2026-10-02

## Context

Every screen shares one look: black background, cyan outlines. We want that look defined once.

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
