// The app as `vite` serves it, with the fake pedal (fakePedal.js) and the
// tests' page helpers (pageHelpers.js) put into the page before the app's
// code. Only run.sh uses this.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react-swc";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

export default defineConfig({
  root,
  // A cache of its own: the owner's dev server keeps the default one.
  cacheDir: path.resolve(root, "node_modules/.vite-editor-tests"),
  plugins: [
    react(),
    {
      name: "fake-pedal",
      transformIndexHtml: () =>
        ["fakePedal.js", "pageHelpers.js"].map((file) => ({
          tag: "script",
          children: readFileSync(path.join(here, file), "utf8"),
          injectTo: "head-prepend",
        })),
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(root, "./src"),
    },
  },
  // Nothing reloads by itself while a test runs.
  server: { hmr: false },
});
