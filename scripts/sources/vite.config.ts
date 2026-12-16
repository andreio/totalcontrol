import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";
import { NAM_VERSION } from "./src/amplifire/firmwareManifest";

export default defineConfig({
  root: "src/namplifire",
  base: process.env.NAMPLIFIRE_BASE ?? "/",
  publicDir: path.resolve(__dirname, "public"),
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  plugins: [react(), {
    name: "editor-version",
    transformIndexHtml: (html) => html.replaceAll("__NAM_VERSION__", NAM_VERSION),
  }],
  build: {
    outDir: path.resolve(__dirname, "dist"),
    rollupOptions: { input: path.resolve(__dirname, "src/namplifire/editor/index.html") },
  },
});
