import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("schema sync detects stale metadata, preserves the older pedal's schema, and checks without writing", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "namplifire-schema-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = join(dir, "scripts", "copy-amplifire-schema.mjs");
  const schemaDir = join(dir, "src", "amplifire");
  mkdirSync(join(dir, "scripts"));
  mkdirSync(schemaDir, { recursive: true });
  copyFileSync(new URL("../../scripts/copy-amplifire-schema.mjs", import.meta.url), script);
  const target = join(schemaDir, "schema.json");
  const source = join(dir, "generated.json");
  const archived = join(schemaDir, "schemas", "schema-920b634d.json");
  const current = readFileSync(new URL("../../src/amplifire/schema.json", import.meta.url), "utf8");
  const old = readFileSync(new URL("../../src/amplifire/schemas/schema-920b634d.json", import.meta.url), "utf8");
  const run = (...args: string[]) => spawnSync(process.execPath, [script, source, ...args], { encoding: "utf8" });
  writeFileSync(source, current);
  writeFileSync(target, old);

  const stale = run("--check");
  assert.equal(stale.status, 1, stale.stderr);
  assert.match(stale.stderr, /stale or missing schema/);
  assert.equal(readFileSync(target, "utf8"), old, "a check cannot update the editor");
  assert.equal(existsSync(archived), false, "a check cannot create an archive");

  const copied = run();
  assert.equal(copied.status, 0, copied.stderr);
  assert.equal(readFileSync(target, "utf8"), current);
  assert.equal(readFileSync(archived, "utf8"), old, "the older pedal keeps its original metadata");
  // Whitespace does not affect the schema; display metadata does, even with the same hash.
  writeFileSync(source, JSON.stringify(JSON.parse(current)));
  const matched = run("--check");
  assert.equal(matched.status, 0, matched.stderr);
  assert.equal(readFileSync(target, "utf8"), current);
  const bad = JSON.parse(current);
  bad.blocks.find((block: { id: string }) => block.id === "cab").path = "mono";
  const staleMetadata = JSON.stringify(bad);
  writeFileSync(target, staleMetadata);
  const metadataCheck = run("--check");
  assert.equal(metadataCheck.status, 1, metadataCheck.stderr);
  assert.equal(readFileSync(target, "utf8"), staleMetadata);

  const refreshed = run();
  assert.equal(refreshed.status, 0, refreshed.stderr);
  assert.match(refreshed.stdout, /metadata updated/);
  assert.deepEqual(JSON.parse(readFileSync(target, "utf8")), JSON.parse(current));
  assert.equal(readFileSync(archived, "utf8"), old);
});
