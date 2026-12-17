#!/usr/bin/env node
// Copies the AmpliFIRE's firmware files for the editor's Firmware section: the NAM firmware's
// two DSP images (in two builds: Standard, 400 MHz, and Fast, 425 MHz: the main DSP, and since 1.5.0 the amp DSP too; the same files
// for every model) and Atomic's own: its two for the 12 and the 6, and the AmpliFIRE 3's own main
// DSP image (its amp DSP's is the 12's and the 6's), from a delivery folder of the firmware's
// repository. They go to public-namplifire/
// firmware/ (git-ignored: no binary goes into git), which the namplifire build serves as its
// public folder (vite.namplifire.config.ts), so dist-namplifire/firmware/ holds them. Their
// names, sizes and SHA-256 go into src/amplifire/firmwareManifest.ts (generated, committed): the
// page checks every file it fetches against it before anything is erased.
//
//   node scripts/copy-amplifire-firmware.mjs [delivery folder] [--amp-program "N 0.3.0"]
//
// Default folder: the newest $AMPLIFIRE_NAM/pedal/deliveries/public-<version> (AMPLIFIRE_NAM
// defaulting to ~/projects/amplifire-nam). The folder's SHA256SUMS must agree with the files. File names say
// what each is: namplifire-<version>-dsp1-<400|425>.ldr, namplifire-<version>-dsp2.ldr (and, from 1.5.0, the amp
// DSP's Fast build namplifire-<version>-dsp2-425.ldr),
// atomic-<version>-dsp1.ldr, atomic-<version>-dsp1-af3.ldr (the AmpliFIRE 3's: Atomic's
// AtomicAmp.ldr; at most 256 KB, its boot flash), atomic-<version>-dsp2.ldr. `--amp-program`: what the NAM amp DSP's
// program reports (the editor's diagnostics read it): an older one is written again on update.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = process.env.AMPLIFIRE_NAM || join(homedir(), "projects", "amplifire-nam");
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const ampProgram = opt("--amp-program", "N 0.3.0");
let where = "copy-amplifire-firmware";
// (no folder named: the newest public-<version> delivery)
const newest = () => {
  const dir = join(repo, "pedal", "deliveries");
  const v = (n) => n.slice("public-".length).split(".").map(Number);
  const found = readdirSync(dir)
    .filter((n) => /^public-\d+\.\d+\.\d+$/.test(n))
    .sort((a, b) => v(a)[0] - v(b)[0] || v(a)[1] - v(b)[1] || v(a)[2] - v(b)[2]);
  if (!found.length) fail(`no public-<version> folder in ${dir}`);
  return join(dir, found[found.length - 1]);
};
const positional = args.filter((a, i) => !a.startsWith("--") && !["--amp-program", "--out", "--manifest"].includes(args[i - 1]));
const source = resolve(positional[0] || newest());
where = source;
// (--out and --manifest: elsewhere than the app's own places, for the tests)
const out = opt("--out", null) ? join(resolve(opt("--out")), "public-namplifire") : join(here, "..", "public-namplifire", "firmware");
// The same files for the whole app (the Total Control editor's AmpliFIRE pane: its dev server and
// its build serve public/), so that the Firmware tab writes from the editor itself wherever it runs
// (the owner, 2026-12-08: "I want it to upload from the editor itself"). Git-ignored as well.
const outApp = opt("--out", null) ? join(resolve(opt("--out")), "public") : join(here, "..", "public", "firmware");
const manifestTs = resolve(opt("--manifest", join(here, "..", "src", "amplifire", "firmwareManifest.ts")));

const KERNEL_LEN = 0x600;
/** The AmpliFIRE 3's boot flash (an M25P20 on each DSP; the 12's and the 6's: 1 MB). */
const FLASH_AF3 = 1 << 18;
const KERNEL_SHA256 = "dfb754fb9f84a7300f04093a4a9436afb2177bbbc6b178844e62cc775569e766";
const sha = (b) => createHash("sha256").update(b).digest("hex");
function fail(why) {
  console.error(`${where}: ${why}`);
  process.exit(1);
}

const sums = new Map();
if (!existsSync(join(source, "SHA256SUMS"))) fail("no SHA256SUMS beside the files");
for (const line of readFileSync(join(source, "SHA256SUMS"), "utf8").split("\n")) {
  const m = /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(line.trim());
  if (m) sums.set(m[2], m[1]);
}

const files = [];
for (const name of readdirSync(source).filter((n) => n.endsWith(".ldr")).sort()) {
  const m = /^(namplifire|atomic)-(\d+\.\d+\.\d+)-dsp([12])(?:-(400|425|af3))?\.ldr$/.exec(name);
  if (!m) fail(`${name}: a name this script does not know (namplifire|atomic-<version>-dsp<1|2>[-400|-425|-af3].ldr)`);
  const [, who, version, dsp, mhz] = m;
  const af3 = mhz === "af3";
  if (who === "atomic" && mhz && !(af3 && dsp === "1")) fail(`${name}: Atomic's images come in one build (and the AmpliFIRE 3's main DSP image, -dsp1-af3)`);
  if (who === "namplifire" && af3) fail(`${name}: the NAM images are the same for every model`);
  if (who === "namplifire" && dsp === "1" && !mhz) fail(`${name}: the NAM main DSP's image names its clock (-400 or -425)`);
  const bytes = readFileSync(join(source, name));
  const hash = sha(bytes);
  if (sums.get(name) !== hash) fail(`${name}: its SHA-256 is not the one SHA256SUMS gives`);
  if (bytes.length <= KERNEL_LEN || bytes.length > 1 << 20) fail(`${name}: ${bytes.length} bytes, not a DSP image`);
  if (af3 && bytes.length > FLASH_AF3) fail(`${name}: ${bytes.length} bytes, more than the AmpliFIRE 3's boot flash holds (${FLASH_AF3})`);
  if (sha(bytes.subarray(0, KERNEL_LEN)) !== KERNEL_SHA256) fail(`${name}: does not start with the stock boot kernel`);
  files.push({
    id: who === "atomic" ? `atomic-dsp${dsp}${af3 ? "-af3" : ""}` : dsp === "1" ? `nam-dsp1-${mhz === "425" ? "fast" : "standard"}` : mhz === "425" ? "nam-dsp2-fast" : "nam-dsp2",
    name,
    whose: who === "atomic" ? "atomic" : "nam",
    version,
    dsp: Number(dsp),
    build: who === "atomic" || (dsp === "2" && mhz !== "425") ? null : mhz === "425" ? "fast" : "standard",
    size: bytes.length,
    sha256: hash,
  });
}
const need = ["nam-dsp1-standard", "nam-dsp1-fast", "nam-dsp2", "nam-dsp2-fast", "atomic-dsp1", "atomic-dsp1-af3", "atomic-dsp2"];
for (const id of need) if (!files.some((f) => f.id === id)) fail(`no file for ${id}`);
const namVersion = files.find((f) => f.id === "nam-dsp1-standard").version;
if (files.some((f) => f.whose === "nam" && f.version !== namVersion)) fail("the NAM images are of different versions");

for (const dir of [out, outApp]) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // (no SHA256SUMS beside them: the page lists and links no file, the owner 2026-12-08; the
  // hashes the installer checks are in the manifest)
  for (const f of files) copyFileSync(join(source, f.name), join(dir, f.name));
}

const ts = `// Generated by scripts/copy-amplifire-firmware.mjs from ${basename(source)}: do not edit by hand.
// The firmware files the editor's Firmware section offers (the files themselves are in
// public-namplifire/firmware/, git-ignored, served beside the page as firmware/<name>). The page
// checks each file it fetches against its size and SHA-256 here before anything is erased.

export interface FirmwareFile {
  id: "nam-dsp1-standard" | "nam-dsp1-fast" | "nam-dsp2" | "nam-dsp2-fast" | "atomic-dsp1" | "atomic-dsp1-af3" | "atomic-dsp2";
  name: string;
  whose: "nam" | "atomic";
  version: string;
  /** 1: the main DSP; 2: the amp DSP. */
  dsp: 1 | 2;
  /** The NAM firmware's two builds: Standard (400 MHz, the stock clock) and Fast (425 MHz; the amp
   * DSP's Fast image since 1.5.0, the plain amp DSP image null). */
  build: "standard" | "fast" | null;
  size: number;
  sha256: string;
}

export const FIRMWARE_FILES: FirmwareFile[] = ${JSON.stringify(files, null, 2)};

/** The NAM firmware these files are. */
export const NAM_VERSION = ${JSON.stringify(namVersion)};
/** What the NAM amp DSP's program reports (the diagnostics' DSP 2 program): an older one is
 * written again on update. */
export const NAM_AMP_PROGRAM = ${JSON.stringify(ampProgram)};
/** Atomic's DSP firmware these files are. */
export const ATOMIC_VERSION = ${JSON.stringify(files.find((f) => f.id === "atomic-dsp1").version)};
`;
writeFileSync(manifestTs, ts);
for (const f of files) console.log(`${f.name}: ${f.size} bytes, ${f.sha256}`);
console.log(`copied to ${out}; manifest ${manifestTs} (NAM ${namVersion}, amp program ${ampProgram})`);
