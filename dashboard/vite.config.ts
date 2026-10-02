import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "dist",
    sourcemap: false,
    target: "es2022",
    // The Firebase SDK alone is ~550 kB minified; the warning is about it, not our code.
    chunkSizeWarningLimit: 800,
  },
  // Dev server and preview only listen on this machine. Use `--host` on purpose if a phone needs to reach them.
  server: {
    host: "127.0.0.1",
  },
  preview: {
    host: "127.0.0.1",
  },
});
