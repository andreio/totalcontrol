// The app as `vite` serves it for looking at the AmpliFIRE pane in headless Chrome
// (screens.mjs): with the editor tests' fake Total Control (tests/editor/fakePedal.js) in
// place of WebMIDI, and without WebHID, so that nothing in the page can reach a device. The
// pane is then driven with its own simulated pedal ("Try it without a pedal").
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react-swc";
import { defineConfig } from "vite";
import { previewParts, previewSchema } from "./preview.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

export default defineConfig({
  root,
  cacheDir: path.resolve(root, "node_modules/.vite-amplifire-screens"),
  plugins: [
    // a coming step's schema, as this server alone serves it (preview.mjs): the file is not touched
    {
      name: "schema-preview",
      enforce: "pre",
      load(id) {
        const parts = previewParts();
        if (!parts.length || !id.replace(/\\/g, "/").endsWith("/src/amplifire/schema.json?raw")) return null;
        const text = readFileSync(path.join(root, "src/amplifire/schema.json"), "utf8");
        return `export default ${JSON.stringify(previewSchema(text, parts))};`;
      },
    },
    react(),
    {
      name: "no-devices",
      transformIndexHtml: () => [
        {
          tag: "script",
          // (AMPLIFIRE_FAKE_HID=1: a WebHID with no device in it and a chooser that finds none, for
          // the Firmware section's pictures: nothing can be reached either way)
          children: process.env.AMPLIFIRE_FAKE_HID
            ? "Object.defineProperty(Navigator.prototype, 'hid', { get: () => ({ getDevices: async () => [], requestDevice: async () => { throw new DOMException('No device selected.', 'NotFoundError'); }, addEventListener() {}, removeEventListener() {} }) });"
            : "Object.defineProperty(Navigator.prototype, 'hid', { get: () => undefined });",
          injectTo: "head-prepend",
        },
        {
          tag: "script",
          children: readFileSync(path.join(root, "tests/editor/fakePedal.js"), "utf8"),
          injectTo: "head-prepend",
        },
      ],
    },
  ],
  resolve: { alias: { "@": path.resolve(root, "./src") } },
  // the firmware files, as the namplifire build serves them (scripts/copy-amplifire-firmware.mjs)
  publicDir: path.resolve(root, "public-namplifire"),
  server: { hmr: false },
});
