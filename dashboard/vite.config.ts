import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "dist",
    sourcemap: false,
    target: "es2022",
    // The Firebase SDK alone is ~500 kB minified; the warning is about it, not our code.
    chunkSizeWarningLimit: 800,
  },
  server: {
    // Dev server only listens on this machine. Use `vite --host` on purpose if you need the phone to reach it.
    host: "127.0.0.1",
  },
});
