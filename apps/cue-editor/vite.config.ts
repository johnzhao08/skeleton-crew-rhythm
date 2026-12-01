import { defineConfig } from "vite";

// Cross-origin isolation gives full-precision event timestamps and performance.now().
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: { headers: isolation, port: 5174 },
  preview: { headers: isolation },
});
