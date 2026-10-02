import { describe, expect, it } from "vitest";
import { resolveConfig } from "./config";

const realProject = {
  VITE_FIREBASE_API_KEY: "AIza-test",
  VITE_FIREBASE_AUTH_DOMAIN: "gp-real.firebaseapp.com",
  VITE_FIREBASE_PROJECT_ID: "gp-real",
  VITE_FIREBASE_APP_ID: "1:2:web:3",
};

describe("emulator builds", () => {
  it("use the local emulators with demo defaults", () => {
    const result = resolveConfig({ VITE_USE_EMULATORS: "true", PROD: false }, "localhost");
    expect(result).toEqual({
      ok: true,
      config: {
        firebase: { apiKey: "demo-key", projectId: "demo-gp" },
        emulators: { host: "127.0.0.1", authPort: 9099, firestorePort: 8080 },
      },
    });
  });

  it("accept other ports and hosts (a second emulator, or a phone on the LAN)", () => {
    const result = resolveConfig(
      { VITE_USE_EMULATORS: "true", VITE_EMULATOR_HOST: "192.168.1.20", VITE_AUTH_EMULATOR_PORT: "9199", VITE_FIRESTORE_EMULATOR_PORT: "8180" },
      "192.168.1.20",
    );
    expect(result.ok && result.config.emulators).toEqual({ host: "192.168.1.20", authPort: 9199, firestorePort: 8180 });
  });

  it("refuse ports that aren't port numbers", () => {
    for (const bad of ["abc", "0", "70000", "80.5"]) {
      expect(resolveConfig({ VITE_USE_EMULATORS: "true", VITE_FIRESTORE_EMULATOR_PORT: bad }, "localhost").ok).toBe(false);
    }
  });

  it("run as a production build on this computer (vite preview, hosting emulator)", () => {
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      expect(resolveConfig({ VITE_USE_EMULATORS: "true", PROD: true }, host).ok).toBe(true);
    }
  });

  it("refuse to run as a production build on a real website, where they would send passwords to the visitor's own machine", () => {
    const result = resolveConfig({ VITE_USE_EMULATORS: "true", PROD: true }, "gp-real.web.app");
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problem).toContain("only runs on this computer");
  });
});

describe("real project builds", () => {
  it("use the settings from .env.local", () => {
    const result = resolveConfig({ ...realProject, VITE_USE_EMULATORS: "false", PROD: true }, "gp-real.web.app");
    expect(result).toEqual({
      ok: true,
      config: {
        firebase: { apiKey: "AIza-test", authDomain: "gp-real.firebaseapp.com", projectId: "gp-real", appId: "1:2:web:3" },
        emulators: null,
      },
    });
  });

  it("explain which settings are missing instead of failing with a Firebase error", () => {
    const result = resolveConfig({ VITE_FIREBASE_PROJECT_ID: "gp-real" }, "localhost");
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problem).toContain("VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_APP_ID");
  });

  it("treat blank values as missing", () => {
    expect(resolveConfig({ ...realProject, VITE_FIREBASE_API_KEY: "   " }, "localhost").ok).toBe(false);
  });

  it("refuse a demo- project id, which only exists in the emulator", () => {
    const result = resolveConfig({ ...realProject, VITE_FIREBASE_PROJECT_ID: "demo-gp" }, "localhost");
    expect(!result.ok && result.problem).toContain("emulator-only project id");
  });
});
