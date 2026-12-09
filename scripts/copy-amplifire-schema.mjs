#!/usr/bin/env node
// Copies the AmpliFIRE's parameter schema into the app: the AmpliFIRE pane's forms, the
// protocol's numbers and the schema hash the pane compares with the pedal's all come from
// src/amplifire/schema.json. The schema is generated in the firmware's repository by
// tools/gen_params.py (build/gen/schema.json); this only copies it, after a look that it is
// one (it has a hash, blocks, parameters and the protocol's numbers).
//
//   node scripts/copy-amplifire-schema.mjs [path/to/schema.json] [--no-keep]
//   node scripts/copy-amplifire-schema.mjs [path/to/schema.json] --check
//
// --check compares the full schema without writing anything. Display metadata can change
// without changing the protocol hash, so comparing only hashes would miss a stale editor.
//
// The schema it replaces is kept as src/amplifire/schemas/schema-<hash>.json (unless
// --no-keep): the editor still serves a pedal that runs the image before, by its hash. Delete a
// kept file when no pedal runs that image any more.
//
// Default source: $AMPLIFIRE_NAM/build/gen/schema.json, AMPLIFIRE_NAM defaulting to
// ~/projects/amplifire-nam. Run it when the firmware's schema has changed (the pedal then
// reports another hash and the pane refuses to edit it until the app has the same schema),
// then rebuild the app.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const repo = process.env.AMPLIFIRE_NAM || join(homedir(), "projects", "amplifire-nam");
const args = process.argv.slice(2);
const keep = !args.includes("--no-keep");
const check = args.includes("--check");
const source = resolve(args.find((a) => !a.startsWith("--")) || join(repo, "build", "gen", "schema.json"));
const target = join(here, "..", "src", "amplifire", "schema.json");
const keptDir = join(here, "..", "src", "amplifire", "schemas");

const text = readFileSync(source, "utf8");
const doc = JSON.parse(text);
for (const key of ["hash", "schema_version", "blocks", "params", "protocol", "sizes"]) {
  if (!(key in doc)) {
    console.error(`${source}: no "${key}": not a schema.json of tools/gen_params.py`);
    process.exit(1);
  }
}
let before = null;
let beforeText = null;
let beforeDoc = null;
try {
  beforeText = readFileSync(target, "utf8");
  beforeDoc = JSON.parse(beforeText);
  before = beforeDoc.hash;
} catch {
  // no schema in the app yet
}
const hex = (h) => "0x" + (h >>> 0).toString(16).padStart(8, "0");
const unchanged = isDeepStrictEqual(beforeDoc, doc);
if (check) {
  if (!unchanged) {
    console.error(`${target}: stale or missing schema; run scripts/copy-amplifire-schema.mjs with ${source}, then rebuild the editor.`);
    process.exit(1);
  }
  console.log(`${target}: matches ${source} (hash ${hex(doc.hash)})`);
  process.exit(0);
}
if (keep && beforeText !== null && before !== doc.hash) {
  mkdirSync(keptDir, { recursive: true });
  const kept = join(keptDir, `schema-${hex(before).slice(2)}.json`);
  if (!existsSync(kept)) writeFileSync(kept, beforeText);
  console.log(`kept the schema it replaces: ${kept}`);
}
writeFileSync(target, text);
console.log(
  `${target}: schema version ${doc.schema_version}, hash ${hex(doc.hash)}` +
    (before === null ? "" : unchanged ? " (unchanged)" : before === doc.hash ? " (metadata updated)" : ` (was ${hex(before)})`) +
    `: ${doc.params.length} parameters in ${doc.blocks.length} blocks`
);
