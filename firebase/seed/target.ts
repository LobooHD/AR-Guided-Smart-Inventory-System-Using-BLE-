// Decides where the seed may write, before the Admin SDK starts. Pure, so every case is tested
// (tests/seed.test.ts). The seed overwrites profiles, tools and history with fixed ids, so it must
// never land on a project people already use.

export type SeedTarget =
  | { kind: "emulator"; firestoreHost: string; authHost: string; projectId: "demo-gp"; reset: boolean }
  | { kind: "production" };

export type TargetResult = { ok: true; target: SeedTarget } | { ok: false; problem: string };

type Env = Record<string, string | undefined>;

const HOST_PORT = /^[A-Za-z0-9.-]+:\d{1,5}$|^\[[0-9A-Fa-f:]+\]:\d{1,5}$/;

export function resolveSeedTarget(env: Env, argv: readonly string[]): TargetResult {
  const reset = argv.includes("--reset") || env.SEED_RESET === "1";
  const firestoreHost = env.FIRESTORE_EMULATOR_HOST;
  const authHost = env.FIREBASE_AUTH_EMULATOR_HOST;

  if (env.SEED_ALLOW_PRODUCTION === "1") {
    // With one emulator variable set, Firestore and Auth would end up in different places: real
    // accounts with profiles in a throwaway database, or the other way round.
    if (firestoreHost !== undefined || authHost !== undefined) {
      return { ok: false, problem: "SEED_ALLOW_PRODUCTION=1 can't be combined with FIRESTORE_EMULATOR_HOST or FIREBASE_AUTH_EMULATOR_HOST. Unset them, or drop SEED_ALLOW_PRODUCTION to seed the emulators." };
    }
    if (reset) return { ok: false, problem: "--reset and SEED_RESET only work on the emulators; nothing was written." };
    return { ok: true, target: { kind: "production" } };
  }

  // An empty variable counts as unset for the Admin SDK, which would then try Google's servers.
  for (const [name, value] of [["FIRESTORE_EMULATOR_HOST", firestoreHost], ["FIREBASE_AUTH_EMULATOR_HOST", authHost]] as const) {
    if (value !== undefined && !HOST_PORT.test(value)) {
      return { ok: false, problem: `${name} is set to '${value}', which isn't host:port. Unset it to use the default emulator.` };
    }
  }
  return {
    ok: true,
    target: {
      kind: "emulator",
      firestoreHost: firestoreHost ?? "127.0.0.1:8080",
      authHost: authHost ?? "127.0.0.1:9099",
      // A demo- project id can't reach a real project, whatever credentials are lying around.
      projectId: "demo-gp",
      reset,
    },
  };
}
