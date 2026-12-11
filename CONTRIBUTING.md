# Contributing

## Workflow

1. Branch from `main`: `feature/<short-name>`, `fix/<short-name>` or `docs/<short-name>`.
2. Keep each pull request to one change. Small PRs get reviewed faster.
3. Add a line to `CHANGELOG.md` under **Unreleased**.
4. CI must be green before merging.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):
`feat: add return button to equipment page`, `fix: stop arrow flicker near 30 degrees`,
`docs: explain marker placement`.

## Code rules we agreed on

- **No god files.** One class or concern per file. If a file passes ~250 lines, split it.
- **Layers only point inward.** UI and AR depend on `GP.Core`; `GP.Core` depends on nothing
  from Unity. Only `GP.App` (the composition root) knows the concrete classes.
- **Comments explain why**, in plain sentences, for the next student who reads it.
  Don't comment what the code already says.
- **Security first.** Any new Firestore field or collection needs a rule and a rules test
  in the same PR.
- **No dead code.** Delete it; git remembers.

## Running the checks locally

| Part | Command |
|---|---|
| Unity core logic | `dotnet test unity/CoreTests` |
| Firestore rules and seed | `cd firebase && npm ci && npm run typecheck && npm test` (needs Java 21; runs on its own ports, so the dev emulators can stay open) |
| Dashboard | `cd dashboard && npm ci && npm run lint && npm run typecheck && npm test && npm run build` |
| Android plugin | `cd android/gp-native && ./gradlew :nativebridge:testDebugUnitTest` |
| AI bench test kit | `cd ai/bench && npm ci && npm run typecheck && npm test` (a stand-in model server; the real model runs only on the PC, see `docs/setup/ai-bench.md`) |
| AI assistant service | `cd ai/service && npm ci && npm run typecheck && npm test` (a stand-in model and store; see `docs/setup/ai-service.md`) |
| Receivers locating service | `cd receivers/service && npm ci && npm run typecheck && npm test` |

Logic goes in pure modules with unit tests (`GP.Core` in Unity, `*-policy.ts`, `*-filter.ts`,
`*-mapper.ts`, `config.ts`, `session.ts` in the dashboard). Views only draw and wire events.
