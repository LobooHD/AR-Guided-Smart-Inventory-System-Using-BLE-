// Reads the dashboard's settings from the Vite environment (.env.local, see .env.example) and
// decides whether they are safe to use here. Pure, so every case is unit tested.
//
// The `problem` texts name settings and files: they are written for whoever sets the dashboard up
// and only ever go to the browser console (main.ts). The page itself shows a plain sentence.

export interface FirebaseSettings {
  apiKey: string;
  authDomain?: string;
  projectId: string;
  appId?: string;
}

export interface EmulatorSettings {
  host: string;
  authPort: number;
  firestorePort: number;
}

export interface DashboardConfig {
  firebase: FirebaseSettings;
  /** null means the real Firebase project. */
  emulators: EmulatorSettings | null;
}

/** `problem` is for the developer console, never for the page. */
export type ConfigResult = { ok: true; config: DashboardConfig } | { ok: false; problem: string };

type Env = Record<string, unknown>;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const REQUIRED = ["VITE_FIREBASE_API_KEY", "VITE_FIREBASE_AUTH_DOMAIN", "VITE_FIREBASE_PROJECT_ID", "VITE_FIREBASE_APP_ID"];

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function port(value: unknown, fallback: number): number | null {
  const raw = str(value);
  if (raw === "") return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
}

/**
 * @param env import.meta.env
 * @param pageHost location.hostname of the page being shown
 */
export function resolveConfig(env: Env, pageHost: string): ConfigResult {
  if (str(env.VITE_USE_EMULATORS) === "true") {
    // An emulator build sends passwords to the emulator host, normally the visitor's own machine.
    // On a real website that would hand them to whatever listens there, so a production build only
    // agrees to it when the page itself is served from this machine (vite preview, hosting emulator).
    if (env.PROD === true && !LOCAL_HOSTS.has(pageHost)) {
      return {
        ok: false,
        problem: "This copy of the dashboard was built for the local test emulators, so it only runs on this computer. Rebuild it with VITE_USE_EMULATORS=false to put it online.",
      };
    }
    const authPort = port(env.VITE_AUTH_EMULATOR_PORT, 9099);
    const firestorePort = port(env.VITE_FIRESTORE_EMULATOR_PORT, 8080);
    if (authPort === null || firestorePort === null) {
      return { ok: false, problem: "The emulator ports in .env.local must be whole numbers between 1 and 65535." };
    }
    return {
      ok: true,
      config: {
        firebase: {
          apiKey: str(env.VITE_FIREBASE_API_KEY) || "demo-key",
          projectId: str(env.VITE_FIREBASE_PROJECT_ID) || "demo-gp",
        },
        emulators: { host: str(env.VITE_EMULATOR_HOST) || "127.0.0.1", authPort, firestorePort },
      },
    };
  }

  const missing = REQUIRED.filter((key) => str(env[key]) === "");
  if (missing.length > 0) {
    return { ok: false, problem: `The dashboard isn't set up yet. Add ${missing.join(", ")} to .env.local (see .env.example).` };
  }
  const projectId = str(env.VITE_FIREBASE_PROJECT_ID);
  if (projectId.startsWith("demo-")) {
    return { ok: false, problem: `"${projectId}" is an emulator-only project id. Use your real project id, or set VITE_USE_EMULATORS=true.` };
  }
  return {
    ok: true,
    config: {
      firebase: {
        apiKey: str(env.VITE_FIREBASE_API_KEY),
        authDomain: str(env.VITE_FIREBASE_AUTH_DOMAIN),
        projectId,
        appId: str(env.VITE_FIREBASE_APP_ID),
      },
      emulators: null,
    },
  };
}
