import { defineConfig } from "vite";

export default defineConfig({
  // Relative paths, so the build works wherever it's served from (e.g. GitHub Pages under /construction-bros/).
  base: "./",
  build: {
    target: "es2022",
    // Rapier's WASM is inlined by the -compat package, so the main chunk is large by design.
    chunkSizeWarningLimit: 6000,
  },
});
