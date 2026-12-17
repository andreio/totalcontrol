// NAMplifire's landing page and standalone editor, for the owner's site (src/namplifire). The Total Control editor's own
// build (vite.config.ts) is not touched by this one. The owner settled on a subdomain of its own,
// namplifire.oed.ro (2026-12-04), so the page is built for the root; NAMPLIFIRE_BASE=/namplifire/
// builds it for a folder of another site instead.
// The landing page is at / and the editor at /editor/, with separate HTML and JS entries.
//
//   node scripts/copy-amplifire-firmware.mjs                 (the firmware files, once per firmware release)
//   npm run sync:amplifire-schema                          (after rebuilding the firmware's schema)
//   npm run build:namplifire                               -> dist-namplifire/ (checks the schema first)
//   npx vite --config vite.namplifire.config.ts             (to try it: http://localhost:5173/)
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "path";
import { renderReleaseNotes } from "./src/namplifire/releaseNotes";
import { FIRMWARE_FILES, NAM_VERSION } from "./src/amplifire/firmwareManifest";
import { CREDITS, DISCORD_URL, MIT_TEXT, NAM_COPYRIGHTS, PAYPAL_BUTTON_ID } from "./src/amplifire/credits";
import { SOURCE_DOWNLOADS } from "./src/amplifire/sourceDownloads";

function sourceArchives(): Plugin {
  return {
    name: "namplifire-source-archives",
    generateBundle() {
      const tmp = mkdtempSync(path.join(tmpdir(), "namplifire-sources-"));
      try {
        const input = {
          version: NAM_VERSION, files: FIRMWARE_FILES.filter((f) => f.whose === "nam"),
          credits: CREDITS, mit: [...NAM_COPYRIGHTS, "", MIT_TEXT].join("\n"),
          modules: [...this.getModuleIds()].filter((id) => id.startsWith(`${__dirname}/src/`))
            .map((id) => path.relative(__dirname, id.split("?")[0])),
        };
        execFileSync(process.env.PYTHON || "python3", ["scripts/namplifire_sources.py", tmp], {
          cwd: __dirname, input: JSON.stringify(input), stdio: ["pipe", "inherit", "inherit"],
        });
        for (const name of [...SOURCE_DOWNLOADS.map((s) => s.name), "SHA256SUMS"]) {
          this.emitFile({ type: "asset", fileName: `sources/${name}`, source: readFileSync(path.join(tmp, name)) });
        }
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const withSources = command === "build" && mode === "sources";
  return {
    root: path.resolve(__dirname, "src/namplifire"),
    base: process.env.NAMPLIFIRE_BASE ?? "/",
    publicDir: path.resolve(__dirname, "public-namplifire"),
    plugins: [react(), withSources && sourceArchives(), {
      name: "namplifire-release-notes",
      transformIndexHtml(html) {
        return html
          .replaceAll("__NAM_VERSION__", NAM_VERSION)
          .replaceAll("__PAYPAL_BUTTON_ID__", PAYPAL_BUTTON_ID)
          .replaceAll("__DISCORD_URL__", DISCORD_URL)
          .replace("<!-- NAMPLIFIRE_RELEASE_NOTES -->", () => renderReleaseNotes());
      },
    }],
    resolve: {
      alias: {
        // The standalone controls use only cn, not the controller preset and MIDI utilities.
        "@/lib/utils": path.resolve(__dirname, "./src/lib/cn.ts"),
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      outDir: path.resolve(__dirname, "dist-namplifire"),
      emptyOutDir: true,
      rollupOptions: {
        input: {
          landing: path.resolve(__dirname, "src/namplifire/index.html"),
          editor: path.resolve(__dirname, "src/namplifire/editor/index.html"),
        },
      },
    },
  };
});
