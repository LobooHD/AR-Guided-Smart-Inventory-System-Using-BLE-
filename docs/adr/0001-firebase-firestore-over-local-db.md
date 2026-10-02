# ADR-0001: Firebase Firestore instead of a local-only database

**Status:** Accepted
**Date:** 2026-10-02
**Deciders:** Salem and the GP team

## Context

The phone app and the admin dashboard must see the same tools, the same issue/return state
and the same condition history. Technicians may walk into spots with weak signal. We are a
student team with no server to run, and the demo has 5 tools and a handful of users.

## Decision

Use **Cloud Firestore** for data and **Firebase Authentication** (email + password) for login.
Turn on Firestore's offline cache in the Unity app. Enforce every write through
**Firestore Security Rules**, and stay on the free Spark plan (no Cloud Functions).

## Options Considered

### Option A: Local SQLite on the phone only
| Dimension | Assessment |
|---|---|
| Complexity | Low for the app, High once the dashboard needs the data |
| Cost | Free |
| Scalability | One device only |
| Team familiarity | Medium |

**Pros:** works fully offline, no account needed.
**Cons:** the dashboard cannot see it without a sync server we would have to write and
secure; we would also own password hashing and access control.

### Option B: Our own REST API + PostgreSQL
| Dimension | Assessment |
|---|---|
| Complexity | High |
| Cost | Hosting fees |
| Scalability | Good |
| Team familiarity | Low to medium |

**Pros:** full control, relational joins.
**Cons:** a whole backend to build, host, patch and secure before the AR work even starts.

### Option C: Firebase (chosen)
| Dimension | Assessment |
|---|---|
| Complexity | Low to medium |
| Cost | Free at our size |
| Scalability | Far beyond what we need |
| Team familiarity | Listed in the PD3 software setup already |

**Pros:** shared data, real-time updates on the dashboard, offline cache, managed auth,
declarative access rules we can unit test with the emulator.
**Cons:** NoSQL, so we denormalise a few fields (holder name on the equipment doc); vendor
lock-in; rules language has a learning curve.

## Trade-off Analysis

The deciding factor is that the dashboard must share data with the app. Options A and B
both turn into "build a backend". Firestore's offline cache gives us most of what a local DB
would give, without a sync layer.

## Consequences

- Easier: dashboard, offline use, login, audit trail.
- Harder: complex validation lives in Security Rules, so the rules need tests (they have them).
- Revisit: if issue/return logic outgrows the rules, move it into a callable Cloud Function
  (needs the paid Blaze plan).

## Action Items

1. [x] Schema and rules in `firebase/`
2. [x] Rules tests running on the emulator in CI
3. [ ] Create the Firebase project and register the Android app and web app
