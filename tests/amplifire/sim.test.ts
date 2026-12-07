// The AmpliFIRE protocol client (src/amplifire/client.ts, backup.ts) end to end against the
// firmware itself: amplifire-nam's control-plane test program running in its SHARC simulator,
// with the model of the front-panel PIC in front (the PIC's 127-byte ring, its one reply
// buffer, USB polled every millisecond, the UART's pace), served by sim_bridge.py next to
// this. The client's clock is the simulator's (now(), sleep(), the time-outs of read()), so
// its 150 ms are simulated milliseconds.
//
//   node --test tests/amplifire/sim.test.ts               (from the app root; Node 24)
//
// The program runs the tests' own schema (amplifire-nam tests/ctl_schema), which the bridge
// generates into a temp directory; the pedal's real schema (src/amplifire/schema.json) is not
// what it runs. About 75 s; the simulator runs about 8 times slower than the pedal.
//
// AMPLIFIRE_NAM: the amplifire-nam checkout (default ~/projects/amplifire-nam); its simulator
// is build/ext/hx-stomp-nam (tools/get_sasm.sh fetches it). Skipped, saying why, without
// python3, the checkout or the simulator, or with AMPLIFIRE_SIM=0.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Schema } from "../../src/amplifire/schema.ts";
import type { SchemaParam } from "../../src/amplifire/schema.ts";
import { Pedal } from "../../src/amplifire/client.ts";
import { Refused, buildRecord, parseBig, parseRecord } from "../../src/amplifire/protocol.ts";
import type { Transport } from "../../src/amplifire/transport.ts";
import { backup, restore } from "../../src/amplifire/backup.ts";
import type { BackupFile } from "../../src/amplifire/backup.ts";
import { cabFromRecordBody, cabRecord, prepare } from "../../src/amplifire/irprep.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const BRIDGE = join(HERE, "sim_bridge.py");
const NAM_ROOT = process.env.AMPLIFIRE_NAM || join(homedir(), "projects", "amplifire-nam");
const FRAMES_PER_MS = 48;

function skipReason(): string | false {
  if (process.env.AMPLIFIRE_SIM === "0") return "AMPLIFIRE_SIM=0";
  const py = spawnSync("python3", ["-B", "-c", "import sys; sys.exit(sys.version_info < (3, 8))"]);
  if (py.error || py.status !== 0) return "no python3 (3.8 or later) on the PATH";
  if (!existsSync(join(NAM_ROOT, "tests", "simctl.py")))
    return `no amplifire-nam checkout at ${NAM_ROOT} (set AMPLIFIRE_NAM)`;
  for (const f of ["sasm.py", "ssim.py"]) {
    if (!existsSync(join(NAM_ROOT, "build", "ext", "hx-stomp-nam", "tools", "sharc", f)))
      return `no SHARC simulator in ${NAM_ROOT}/build/ext/hx-stomp-nam (amplifire-nam tools/get_sasm.sh fetches it)`;
  }
  return false;
}

const SKIP = skipReason();
if (SKIP) console.log(`sim: skipped: ${SKIP}`);

/** sim_bridge.py as a transport: one command line out, one answer line in; every answer ends
 * with the simulated time (48 kHz frames), which is this transport's clock. */
class Bridge implements Transport {
  readonly label = "simulated pedal (firmware)";
  onGone: ((why: string) => void) | null = null;
  readonly child: ChildProcessWithoutNullStreams;
  private frames = 0;
  private lines: string[] = [];
  private waiter: ((line: string | null) => void) | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private stderr = "";
  private ended = false;
  /** Bridge commands sent (for the timing line). */
  commands = 0;

  constructor(out: string) {
    this.child = spawn("python3", ["-B", BRIDGE, out], {
      cwd: out,
      env: { ...process.env, AMPLIFIRE_NAM: NAM_ROOT, PYTHONDONTWRITEBYTECODE: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    createInterface({ input: this.child.stdout }).on("line", (l) => this.push(l));
    this.child.stderr.on("data", (d: Buffer) => {
      this.stderr = (this.stderr + d.toString()).slice(-6000);
    });
    this.child.on("close", () => {
      this.ended = true;
      this.push(null);
    });
    this.child.on("error", (e) => {
      this.stderr += `\n${e.message}`;
      this.ended = true;
      this.push(null);
    });
  }

  private push(line: string | null) {
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      w(line);
    } else if (line !== null) {
      this.lines.push(line);
    }
  }

  private nextLine(): Promise<string> {
    const l = this.lines.shift();
    if (l !== undefined) return Promise.resolve(l);
    const gone = () => new Error(`the simulator has ended:\n${this.stderr}`);
    if (this.ended) return Promise.reject(gone());
    return new Promise((resolve, reject) => {
      this.waiter = (x) => (x === null ? reject(gone()) : resolve(x));
    });
  }

  /** The first line: the path of the schema it runs, or why it cannot run. */
  async ready(): Promise<{ schema: string } | { skip: string }> {
    const words = (await this.nextLine()).split(" ");
    if (words[0] === "skip") return { skip: words.slice(1).join(" ") };
    if (words[0] !== "ready") throw new Error(`simulator: ${words.join(" ")}\n${this.stderr}`);
    this.frames = Number(words[words.length - 1]);
    return { schema: words.slice(1, -1).join(" ") };
  }

  /** One command; its answer's words (the last, the clock, is taken). One at a time. */
  cmd(line: string): Promise<string[]> {
    const run = this.chain.then(async () => {
      this.commands++;
      this.child.stdin.write(line + "\n");
      const answer = await this.nextLine();
      const words = answer.split(" ");
      if (words[0] === "error") throw new Error(`simulator: ${answer}\n${this.stderr}`);
      this.frames = Number(words[words.length - 1]);
      return words;
    });
    this.chain = run.catch(() => undefined);
    return run;
  }

  async write(report: Uint8Array) {
    const r = new Uint8Array(64);
    r.set(report.subarray(0, 64));
    await this.cmd("W " + Buffer.from(r).toString("hex"));
  }

  async read(timeoutMs: number) {
    const [x] = await this.cmd(`R ${Math.max(0, timeoutMs).toFixed(4)}`);
    return x === "-" ? null : Uint8Array.from(Buffer.from(x, "hex"));
  }

  now() {
    return this.frames / FRAMES_PER_MS;
  }

  async sleep(ms: number) {
    await this.cmd(`S ${Math.max(0, ms).toFixed(4)}`);
  }

  async close() {
    if (!this.ended) {
      await this.cmd("Q").catch(() => undefined);
      this.child.stdin.end();
    }
  }
}

const int16 = (x: number) => Math.min(32767, Math.max(-32768, x));
const clamp = (p: SchemaParam, raw: number) => Math.min(p.max, Math.max(p.min, raw));

function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function synthIr(n: number, seed: number) {
  const rnd = prng(seed);
  return Float64Array.from({ length: n }, (_, i) => (rnd() * 2 - 1) * Math.exp(-i / 250) * (i < 3 ? 0 : 1));
}

/** A simulator started in a directory of its own; its schema; a Pedal on it. */
async function startSim(dir: string) {
  mkdirSync(dir, { recursive: true });
  const br = new Bridge(dir);
  const r = await br.ready();
  if ("skip" in r) return { skip: r.skip } as const;
  const schema = Schema.parse(readFileSync(r.schema, "utf8"));
  const p = new Pedal(br, schema);
  return { br, schema, p } as const;
}

describe("the client against the firmware in the simulator", { skip: SKIP, concurrency: 1 }, () => {
  let dir = "";
  let br: Bridge;
  let schema: Schema;
  let p: Pedal;
  let skipWhy = "";
  const wall0 = performance.now();
  const bridges: Bridge[] = [];

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "amplifire-sim-"));
    const s = await startSim(join(dir, "a"));
    if ("skip" in s) {
      skipWhy = s.skip ?? "";
      return;
    }
    ({ br, schema, p } = s);
    bridges.push(br);
  });

  after(async () => {
    for (const b of bridges) await b.close();
    if (br) {
      console.log(
        `sim: ${((performance.now() - wall0) / 1000).toFixed(1)} s real for ${(br.now() / 1000).toFixed(2)} s ` +
          `simulated (first pedal), ${p.stats.requests} requests, ${p.stats.repeats} repeats, ${p.stats.skipped} reports skipped`
      );
    }
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** Steps share the one simulated pedal, in order. */
  const step = (name: string, fn: () => Promise<void>) =>
    test(name, async (t) => {
      if (skipWhy) {
        t.skip(skipWhy);
        return;
      }
      const real = performance.now();
      const sim = br.now();
      await fn();
      t.diagnostic(`${((performance.now() - real) / 1000).toFixed(1)} s real, ${((br.now() - sim) / 1000).toFixed(3)} s simulated`);
    });

  step("connect: ping, versions, HELLO; the schema is the one the program was built from", async () => {
    const c = await p.connect();
    assert.equal(c.schemaMatches, true);
    assert.equal(c.versions?.dsp[0], 0, "our firmware reports 0.x.y");
    assert.equal(c.hello.params, schema.params.length);
    assert.equal(c.hello.presetParams, schema.nPreset);
    assert.equal(c.hello.cabWords, schema.sizes.cab_words);
    assert.equal(c.hello.namWords, schema.sizes.nam_words);
    // the app's own schema is another one: an editor built from it may not edit by index here
    const app = Schema.parse(readFileSync(join(HERE, "../../src/amplifire/schema.json"), "utf8"));
    assert.equal((await new Pedal(br, app).connect()).schemaMatches, false);
    assert.deepEqual(Array.from(await p.state()), schema.params.map((x) => x.default), "it starts with the defaults");
  });

  step("GET and SET, held to the range; GET of an index that does not exist: bad_arg", async () => {
    const some = schema.params
      .filter((x) => x.index < schema.nPreset && x.type === "value" && x.max > x.min && x.max < 32767 && x.min > -32768)
      .slice(0, 6);
    assert.ok(some.length >= 3);
    for (const prm of some) {
      assert.equal(await p.set(prm.index, prm.max + 5), prm.max, prm.key);
      assert.equal(await p.get(prm.index), prm.max);
      assert.equal(await p.set(prm.index, prm.min - 5), prm.min, prm.key);
      assert.equal(await p.set(prm.index, prm.default), prm.default);
    }
    await assert.rejects(p.get(9999), (e: unknown) => e instanceof Refused && e.statusName === "bad_arg");
    await assert.rejects(p.get(schema.params.length), (e: unknown) => e instanceof Refused && e.statusName === "bad_arg");
  });

  step("the whole state: SETN over the preset's values (some out of range), GETN back", async () => {
    const rnd = prng(31);
    const pre = schema.params.slice(0, schema.nPreset);
    const want = pre.map((x) => (x.type === "ref" ? x.default : x.min + Math.floor(rnd() * (x.max - x.min + 1))));
    await p.setn(0, want);
    assert.deepEqual(Array.from(await p.state(false)), want);
    const wild = want.map((v, i) => (pre[i].type === "ref" || i % 3 ? v : int16(i % 2 ? pre[i].max + 9 : pre[i].min - 9)));
    await p.setn(0, wild);
    const all = await p.state();
    assert.equal(all.length, schema.params.length);
    assert.deepEqual(Array.from(all.subarray(0, schema.nPreset)), wild.map((v, i) => clamp(pre[i], v)));
    assert.ok((await p.poll()).flags.has("edited"));
  });

  step("name, STORE, LIST, LOAD; LOAD of an empty slot: empty", async () => {
    await p.setName("Sim Test");
    assert.equal(await p.name(), "Sim Test    ");
    const stored = await p.state(false);
    await p.store(7);
    const slots = await p.list(4, 8);
    assert.deepEqual(slots[3], { state: "ok", name: "Sim Test    " });
    assert.ok(slots.every((s, i) => i === 3 || s.state === "empty"));
    let poll = await p.poll();
    assert.equal(poll.preset, 7);
    assert.ok(!poll.flags.has("edited"));
    const prm = schema.params.find((x) => x.index < schema.nPreset && x.type === "value" && stored[x.index] !== x.max)!;
    await p.set(prm.index, prm.max);
    await p.setName("Changed");
    await p.load(7);
    assert.deepEqual(await p.state(false), stored);
    assert.equal(await p.name(), "Sim Test    ");
    poll = await p.poll();
    assert.ok(!poll.flags.has("edited"));
    await assert.rejects(p.load(40), (e: unknown) => e instanceof Refused && e.statusName === "empty");
    assert.deepEqual(await p.state(false), stored, "a refused LOAD leaves the state alone");
  });

  step("records: BLOB_READ, changed, BLOB_WRITE and BLOB_COMMIT; a damaged one refused, the slot as it was", async () => {
    const words = await p.blobRead(7);
    assert.ok(words);
    const rec = parseRecord(schema, words);
    assert.ok(rec);
    assert.equal(rec.kind, "preset");
    assert.equal(rec.name, "Sim Test    ");
    assert.equal(rec.values.size, schema.nPreset);
    const prm = schema.params.find((x) => x.index < schema.nPreset && x.type === "value" && x.max > x.min)!;
    const id = prm.id16 & 0xffff;
    const other = rec.values.get(id) === prm.max ? prm.min : prm.max;
    rec.values.set(id, other);
    const copy = buildRecord(schema, { ...rec, name: "Sim Copy" });
    await p.blobWrite(copy, 9);
    assert.deepEqual((await p.list(9, 1))[0], { state: "ok", name: "Sim Copy    " });
    assert.deepEqual(Array.from((await p.blobRead(9))!), Array.from(copy));
    await p.load(9);
    assert.equal(await p.get(prm.index), other);
    assert.equal(await p.name(), "Sim Copy    ");
    const damaged = copy.slice();
    damaged[23] ^= 0x0100;
    await assert.rejects(p.blobWrite(damaged, 9), (e: unknown) => e instanceof Refused && e.statusName === "invalid");
    assert.deepEqual(Array.from((await p.blobRead(9))!), Array.from(copy));
    assert.equal(await p.settingsState(), "empty");
    await p.store("settings");
    assert.equal(await p.settingsState(), "ok");
    assert.equal(parseRecord(schema, (await p.blobRead("settings"))!)?.kind, "settings");
  });

  step("a cabinet from irprep: uploaded, read back, listed; cab_missing as the firmware sets it", async () => {
    const { cab } = prepare(synthIr(3000, 5), 48000, "Sim Cab");
    const body = cabRecord(cab);
    const sent = await p.cabPut(3, "Sim Cab", body);
    assert.equal(sent.length, schema.sizes.cab_words);
    const got = await p.bigGet("cab", 3);
    assert.ok(got);
    assert.equal(got.name, "Sim Cab     ");
    assert.deepEqual(Array.from(got.body), Array.from(body));
    assert.deepEqual(cabFromRecordBody(got.body).taps, cab.taps);
    const list = await p.bigList("cab", 0, 8);
    assert.deepEqual(list[3], { state: "ok", name: "Sim Cab     " });
    assert.ok(list.every((s, k) => k === 3 || s.state === "empty"));
    // a preset names the cabinet in use; one that names a cabinet no slot holds
    const ir = schema.param("cab.ir")!;
    await p.set(ir.index, 3);
    await p.store(8);
    const rec = parseRecord(schema, (await p.blobRead(8))!)!;
    assert.equal(rec.cab, "Sim Cab     ");
    assert.ok(!(await p.poll()).flags.has("cab_missing"), "no flag at start or for a cabinet that is there");
    await p.blobWrite(buildRecord(schema, { ...rec, cab: "Gone Cab" }), 8);
    await p.load(8);
    assert.ok((await p.poll()).flags.has("cab_missing"));
    assert.equal(await p.get(ir.index), 3, "the number stands");
    await p.set(ir.index, 4);
    assert.ok(!(await p.poll()).flags.has("cab_missing"), "cleared when another slot is chosen");
    await p.set(ir.index, 3);
    await p.blobWrite(buildRecord(schema, rec), 8);
  });

  step("a NAM model of A2-Lite size (1,886 words): uploaded, read back", async () => {
    const rnd = prng(4);
    const model = Uint32Array.from({ length: 1886 }, () => Math.floor(rnd() * 4294967296));
    const sent = await p.namPut(2, "Sim Lite", model);
    const words = await p.bigRead("nam", 2);
    assert.ok(words);
    assert.deepEqual(Array.from(words), Array.from(sent));
    const rec = parseBig(schema, words);
    assert.equal(rec?.name, "Sim Lite    ");
    assert.deepEqual(rec?.body, model);
    assert.deepEqual((await p.bigList("nam", 0, 4))[2], { state: "ok", name: "Sim Lite    " });
    await p.bigErase("nam", 2);
    assert.equal((await p.bigList("nam", 2, 1))[0].state, "empty");
    assert.equal(await p.bigRead("nam", 2), null);
  });

  step("POLL: a MIDI program change loads a preset; raw MIDI events only while asked for", async () => {
    await p.poll(true);
    const c0 = (await p.poll()).counter;
    await br.cmd("PC 9");
    let poll = await p.poll();
    assert.deepEqual(poll.events, [
      { kind: "midi_pc", index: 0, value: 9 },
      { kind: "preset", index: 0, value: 9 },
    ]);
    assert.equal(poll.preset, 9);
    assert.equal(poll.counter, (c0 + 1) & 0xffff, "the load counts, the raw event does not");
    assert.equal(await p.name(), "Sim Copy    ");
    await br.cmd("CC 1 2");
    assert.deepEqual((await p.poll()).events, [{ kind: "midi_cc", index: 1, value: 2 }]);
    await p.poll(false);
    await br.cmd("CC 3 4");
    poll = await p.poll();
    assert.deepEqual(poll.events, []);
  });

  step("a lost request and a damaged reply: sent again, answered once, nothing lost or doubled", async () => {
    await p.poll(true);
    const r0 = p.stats.repeats;
    const s0 = p.stats.skipped;
    await br.cmd("CC 5 6");
    await br.cmd("LOSE");
    assert.deepEqual((await p.poll()).events, [{ kind: "midi_cc", index: 5, value: 6 }]);
    assert.equal(p.stats.repeats, r0 + 1);
    assert.deepEqual((await p.poll()).events, []);
    await br.cmd("CC 7 8");
    await br.cmd("DAMAGE");
    assert.deepEqual((await p.poll()).events, [{ kind: "midi_cc", index: 7, value: 8 }]);
    assert.equal(p.stats.repeats, r0 + 2);
    assert.equal(p.stats.skipped, s0 + 1, "the damaged reply, by its CRC");
    assert.deepEqual((await p.poll(false)).events, []);
    const prm = schema.params.find((x) => x.index < schema.nPreset && x.type === "value" && x.max > x.min)!;
    await br.cmd("LOSE");
    assert.equal(await p.set(prm.index, prm.min), prm.min);
    await br.cmd("DAMAGE");
    assert.equal(await p.get(prm.index), prm.min);
    assert.equal(p.stats.repeats, r0 + 4);
  });

  step("METERS, PEEK, FLASH", async () => {
    const m1 = await p.meters();
    const m2 = await p.meters();
    assert.ok(m2.frames > m1.frames, `frames ${m1.frames} -> ${m2.frames}`);
    assert.equal(typeof m1.in_lo, "number");
    assert.ok(m1.cost > 0 && m1.cost < 8333, `cost ${m1.cost}`);
    const [addr] = await br.cmd("SYM ctl_val");
    const words = await p.peek(Number(addr), 20);
    assert.deepEqual(Array.from(words), Array.from((await p.state()).subarray(0, 20), (v) => v >>> 0));
    const f = await p.flash();
    assert.equal(f.state, "none", "the simulated board has no flash chip");
    assert.ok((await p.poll()).flags.has("flash_off"));
  });

  step("backup, then restore into a fresh pedal: the same slots", async () => {
    const data = JSON.parse(JSON.stringify(await backup(p))) as BackupFile;
    assert.equal(data.schema_hash, schema.hash);
    assert.deepEqual(Object.keys(data.presets), ["7", "8", "9"]);
    assert.deepEqual(Object.keys(data.cabs), ["3"]);
    assert.deepEqual(Object.keys(data.nams), []);
    assert.ok(data.settings);
    const fresh = await startSim(join(dir, "b"));
    if ("skip" in fresh) throw new Error(`the second simulator: ${fresh.skip}`);
    const q = fresh.p;
    bridges.push(fresh.br);
    assert.equal((await q.connect()).schemaMatches, true);
    assert.deepEqual(await restore(q, data), []);
    for (const k of [7, 8, 9]) assert.deepEqual(Array.from((await q.blobRead(k))!), data.presets[String(k)], `preset ${k}`);
    assert.deepEqual(Array.from((await q.blobRead("settings"))!), data.settings);
    assert.deepEqual(await q.list(4, 8), await p.list(4, 8));
    assert.deepEqual(Array.from((await q.bigRead("cab", 3))!), data.cabs["3"]);
    assert.deepEqual(Array.from(await q.state(true)).slice(schema.nPreset), Array.from(await p.state(true)).slice(schema.nPreset), "the settings loaded");
  });

  step("sequence numbers went round (1 .. 255, then 1) and every request was answered", async () => {
    assert.ok(p.stats.requests > 255, `${p.stats.requests} requests`);
    assert.equal(p.stats.timeouts, 0);
    assert.equal(p.stats.repeats, 4, "only the four the faults asked for");
  });
});
