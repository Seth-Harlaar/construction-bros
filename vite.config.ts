import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "es2022",
    // Rapier's WASM is inlined by the -compat package, so the main chunk is large by design.
    chunkSizeWarningLimit: 6000,
  },
});
