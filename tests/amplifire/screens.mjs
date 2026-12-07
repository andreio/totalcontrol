// Pictures of the AmpliFIRE pane with its simulated pedal, from headless Chrome, for looking
// at the design: the chain with each kind of block open, Setup, Diagnostics, the window not
// connected. No device is reached (vite.config.mjs takes WebMIDI and WebHID away).
//
//   node tests/amplifire/screens.mjs OUT_DIR [PORT]
//   AMPLIFIRE_PREVIEW=limits,tuner,account node tests/amplifire/screens.mjs OUT_DIR
//                                 (a coming step's schema, served by this script's server
//                                 alone: preview.mjs; src/amplifire/schema.json is not touched)
//
// It starts a vite dev server of the app on PORT (default 5321) and stops it when done. It
// needs Google Chrome and the headless-Chrome driver of the display tools (CDP_DRIVER,
// default ~/projects/totalcontrol_teensy/Total Control/tools/nextion-hmi/dev/cdp.mjs).
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../..");
const out = resolve(process.argv[2] ?? "amplifire-screens");
const port = Number(process.argv[3] ?? 5321);
const DRIVER =
  process.env.CDP_DRIVER ?? join(process.env.HOME, "projects/totalcontrol_teensy/Total Control/tools/nextion-hmi/dev/cdp.mjs");
const { launch } = await import(pathToFileURL(DRIVER).href);
mkdirSync(out, { recursive: true });

const vite = spawn(
  process.execPath,
  [join(root, "node_modules/vite/bin/vite.js"), "--config", join(here, "vite.config.mjs"), "--port", String(port), "--strictPort"],
  { cwd: root, stdio: "ignore" }
);
const url = `http://localhost:${port}/`;
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(url)).ok) break;
  } catch {
    // not yet
  }
  await new Promise((r) => setTimeout(r, 500));
}
const profile = mkdtempSync(join(tmpdir(), "amplifire-screens-"));
const page = await launch(url, profile, [Number(process.env.SCREEN_W ?? 1600), Number(process.env.SCREEN_H ?? 1500)]);
const shot = async (name) => {
  await page.sleep(500);
  await page.shot(join(out, `${name}.png`));
  console.log(join(out, `${name}.png`));
};
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim() === ${JSON.stringify(text)})`;
try {
  // the first load of a fresh server may be cut short while vite optimises the dependencies
  for (let i = 0; ; i++) {
    try {
      await page.waitFor(`!!document.querySelector('button[role="combobox"]')`, 10000);
      break;
    } catch (e) {
      if (i === 3) throw new Error(`${e.message}\n${page.logs.slice(-15).join("\n")}`);
      await page.eval("location.reload()");
    }
  }
  await page.clickEl(`document.querySelector('button[role="combobox"]')`);
  await page.waitFor(`!!${byText('[role="option"]', "AmpliFIRE")}`);
  await page.clickEl(byText('[role="option"]', "AmpliFIRE"));
  await page.waitFor(`!!${byText("button", "Try it without a pedal")}`);
  await shot("0-not-connected");
  await page.clickEl(byText("button", "Try it without a pedal"));
  await page.waitFor(`!!document.querySelector('[aria-label="Signal path"] [role="tab"]') && !document.body.textContent.includes("Reading the cabinet slots")`, 20000);
  await page.sleep(1500);
  await shot("1-amp");
  for (const [name, block] of [
    ["2-post-eq", "Post-EQ"],
    ["3-cabinet", "Cabinet"],
    ["4-delay", "Delay"],
    ["5-tri", "Tri chorus"],
    ["6-drive", "Drive"],
    ["7-reverb", "Reverb"],
    ["8-compressor", "Compressor"],
  ]) {
    // on the unit's name (its lower half is the model or mode chooser)
    const r = await page.rect(`[...document.querySelectorAll('[aria-label="Signal path"] [role="tab"]')].find((e) => e.textContent.includes(${JSON.stringify(block)}))`);
    await page.click(r.x + r.w / 2, r.y + 12);
    await page.sleep(900);
    await shot(name);
  }
  // the guitar, on the drive's left edge
  await page.clickEl(`document.querySelector('[aria-label="Signal path"] button[aria-label^="Guitar"]')`);
  await page.sleep(900);
  await shot("6b-guitar");
  // the tuner, for a schema that has it: a moment for a string to lock
  if (await page.eval(`!!${byText("button", "Tuner")}`)) {
    await page.clickEl(byText("button", "Tuner"));
    await page.sleep(1500);
    await shot("6c-tuner");
  }
  await page.clickEl(byText("button", "Setup"));
  await shot("9-setup");
  await page.clickEl(byText("button", "About"));
  await shot("11-about");
  // the diagnostics: an advanced view, switched on in About
  await page.clickEl(`document.querySelector('[aria-label="Show the diagnostics view"]')`);
  await page.sleep(300);
  await page.clickEl(byText("button", "Diagnostics"));
  await page.sleep(1200);
  await shot("10-diagnostics");
  const errors = page.logs.filter((l) => /EXCEPTION|error/i.test(l));
  if (errors.length) console.log("page errors:\n" + errors.join("\n"));
} finally {
  await page.close();
  vite.kill();
  rmSync(profile, { recursive: true, force: true });
}
