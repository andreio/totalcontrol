// The AmpliFIRE editor alone, for the owner's site (src/namplifire). The Total Control editor's own
// build (vite.config.ts) is not touched by this one. The owner settled on a subdomain of its own,
// namplifire.oed.ro (2026-12-04), so the page is built for the root; NAMPLIFIRE_BASE=/namplifire/
// builds it for a folder of another site instead.
//
//   node scripts/copy-amplifire-firmware.mjs                 (the firmware files, once per firmware release)
//   npm run sync:amplifire-schema                          (after rebuilding the firmware's schema)
//   npm run build:namplifire                               -> dist-namplifire/ (checks the schema first)
//   npx vite --config vite.namplifire.config.ts             (to try it: http://localhost:5173/)
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  root: path.resolve(__dirname, "src/namplifire"),
  base: process.env.NAMPLIFIRE_BASE ?? "/",
  // the firmware files of the Firmware section (scripts/copy-amplifire-firmware.mjs; git-ignored):
  // served and built as firmware/<name>
  publicDir: path.resolve(__dirname, "public-namplifire"),
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    outDir: path.resolve(__dirname, "dist-namplifire"),
    emptyOutDir: true,
  },
});
