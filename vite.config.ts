import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

// chiptune3 loads its AudioWorklet via `new URL(..., import.meta.url)`; Vite emits that file
// into assets/ but not the libopenmpt module it imports, so put it next to it by its fixed name.
const chiptuneWorklet: Plugin = {
  name: "chiptune3-worklet",
  apply: "build",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "assets/libopenmpt.worklet.js",
      source: readFileSync("node_modules/chiptune3/libopenmpt.worklet.js"),
    });
  },
};

const host = process.env.TAURI_DEV_HOST;

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
  clearScreen: false,
  plugins: [chiptuneWorklet],
  optimizeDeps: { exclude: ["chiptune3"] },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
