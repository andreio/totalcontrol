// The AmpliFIRE protocol client (src/amplifire/client.ts, protocol.ts, backup.ts) against the
// stand-in pedal of fakePedal.ts on a virtual clock (VirtualTransport), built from the app's
// own schema (src/amplifire/schema.json). What amplifire-nam docs/protocol.md asks of a host:
// the frames byte for byte as its examples, connecting (and refusing Atomic's firmware before
// a frame of ours is sent), one request at a time, the repeat after 150 ms (3 s for the slow
// requests) with the same sequence number, reports that are not the reply skipped, every
// request run once on the pedal whatever is lost, repeated or damaged on the way; then the
// requests themselves: parameters, presets and their records, cabinets and NAM models, POLL,
// METERS, backup and restore.
//
//   node --test tests/amplifire/client.test.ts            (from the app root; Node 24)
//
// tests/amplifire/sim.test.ts runs the same client against the firmware in the simulator.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Schema } from "../../src/amplifire/schema.ts";
import type { SchemaJson, SchemaParam } from "../../src/amplifire/schema.ts";
import { Pedal, SLOW_MS, TIMEOUT_MS } from "../../src/amplifire/client.ts";
import {
  LinkTimeout,
  ProtocolError,
  Refused,
  bigCheck,
  buildBig,
  buildRecord,
  crc8,
  parseBig,
  parseRecord,
  recordCheck,
  requestFrame,
} from "../../src/amplifire/protocol.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import type { FakeOptions, Fault } from "../../src/amplifire/fakePedal.ts";
import { ReportQueue } from "../../src/amplifire/transport.ts";
import type { Transport } from "../../src/amplifire/transport.ts";
import { backup, restore } from "../../src/amplifire/backup.ts";
import type { BackupFile } from "../../src/amplifire/backup.ts";
import { cabFromRecordBody, cabRecord, prepare } from "../../src/amplifire/irprep.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const JSON_TEXT = readFileSync(join(HERE, "../../src/amplifire/schema.json"), "utf8");
const schema = Schema.parse(JSON_TEXT);

// ------------------------------------------------------------------ helpers

/** "BE 03 00 01 37" -> bytes */
const hex = (s: string) => Uint8Array.from(s.trim().split(/\s+/), (x) => parseInt(x, 16));
const bytesOf = (r: Uint8Array) => Array.from(r);

/** A deterministic PRNG (mulberry32): the same faults and values on every run. */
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

const f32 = (x: number) => {
  const v = new DataView(new ArrayBuffer(4));
  v.setFloat32(0, x, true);
  return v.getUint32(0, true);
};

const clamp = (p: SchemaParam, raw: number) => Math.min(p.max, Math.max(p.min, raw));
/** The parameter the link's tests set and read: the gate's threshold (-200 .. -40), by its key (it
 * was index 1 until firmware 1.5 put the Drop in front of the gate). */
const T = schema.param("gate.thresh")!.index;
/** And the gate's decay (5 .. 1000 ms; index 5 until then). */
const D = schema.param("gate.decay")!.index;
/** What SETN leaves in the parameters: looper.cmd (firmware 1.5) is an action, taken and None again. */
const asSet = (values: number[]) => values.map((x, i) => (schema.params[i].key === "looper.cmd" ? 0 : x));
/** What fits a raw value's 16 bits. */
const int16 = (x: number) => Math.min(32767, Math.max(-32768, x));

function rig(opts: FakeOptions = {}, s: Schema = schema) {
  const fake = new FakePedal(schema, opts);
  const t = new VirtualTransport(fake);
  const p = new Pedal(t, s);
  return { fake, t, p };
}

async function connected(opts: FakeOptions = {}) {
  const r = rig(opts);
  const c = await r.p.connect();
  assert.equal(c.schemaMatches, true);
  return r;
}

/** Faults for the writes from now on: list[0] for the next report written, and so on. */
function faults(t: VirtualTransport, list: (Fault | undefined)[]) {
  const base = t.written.length;
  t.fault = (_r, n) => list[n - base];
}

/** The time of every report written from now on (the gaps are the time-outs). */
function writeTimes(t: VirtualTransport, list: (Fault | undefined)[] = []) {
  const base = t.written.length;
  const times: number[] = [];
  t.fault = (_r, n) => {
    times.push(t.now());
    return list[n - base];
  };
  return times;
}

/** A reply frame with a correct CRC, as a 64-byte report. */
function replyReport(seq: number, op: number, status: number, data: number[] = []) {
  const f = [schema.proto.frame.reply, 4 + data.length, seq, op, status, ...data];
  f.push(crc8(f));
  const r = new Uint8Array(64);
  r.set(f);
  return r;
}

const pad64 = (b: number[] | Uint8Array) => {
  const r = new Uint8Array(64);
  r.set(b);
  return r;
};

/** A transport that answers from a script: request bytes (hex) -> reply bytes (hex). */
class ScriptTransport implements Transport {
  readonly label = "script";
  written: Uint8Array[] = [];
  onGone: ((why: string) => void) | null = null;
  private readonly script: Map<string, string>;
  private inbox: Uint8Array[] = [];
  private time = 0;
  constructor(script: [string, string][]) {
    this.script = new Map(script.map(([q, a]) => [bytesOf(hex(q)).join(","), a]));
  }
  async write(report: Uint8Array) {
    this.written.push(report.slice());
    const a = this.script.get(bytesOf(report).join(","));
    if (a) this.inbox.push(pad64(hex(a)));
  }
  async read(timeoutMs: number) {
    const r = this.inbox.shift();
    if (r) return r;
    this.time += timeoutMs;
    return null;
  }
  now() {
    return this.time;
  }
  async sleep(ms: number) {
    this.time += ms;
  }
  async close() {}
}

// ------------------------------------------------------------------ frames

describe("frames, as docs/protocol.md section 3 shows them", () => {
  test('crc8("123456789") is 0xFB; the same as the text\'s own TypeScript', () => {
    assert.equal(crc8(new TextEncoder().encode("123456789")), 0xfb);
    const docCrc8 = (bytes: Uint8Array) => {
      let crc = 0xff;
      for (const x of bytes) {
        crc ^= x;
        for (let b = 0; b < 8; b++) crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
      }
      return crc;
    };
    const rnd = prng(7);
    for (let n = 0; n < 200; n++) {
      const b = Uint8Array.from({ length: Math.floor(rnd() * 70) }, () => Math.floor(rnd() * 256));
      assert.equal(crc8(b), docCrc8(b));
    }
  });

  test("ping, versions, HELLO, GET, SET and a refused GET: the exact bytes", async () => {
    const t = new ScriptTransport([
      ["B4 00", "C0 01 B4"],
      ["B5 00", "C0 08 B5 03 04 01 00 01 00 01"],
      [
        "BE 03 00 01 37",
        "CE 22 00 01 00 01 00 01 00 01 00 DC 46 8F 81 96 00 53 00 10 80 0C 00 04 0C 10 01 01 01 40 22 04 20 00 40 E5",
      ],
      ["BE 05 01 03 02 00 33", "CE 06 01 03 00 38 FF A1"],
      ["BE 07 02 04 02 00 0B FF 49", "CE 06 02 04 00 0B FF A3"],
      ["BE 07 03 04 02 00 E8 03 E6", "CE 06 03 04 00 00 00 A5"],
      ["BE 05 05 03 0F 27 77", "CE 04 05 03 03 9A"],
    ]);
    const p = new Pedal(t, schema);
    assert.equal(await p.ping(), true);
    assert.deepEqual(await p.versions(), { system: [3, 4, 1], dsp: [0, 1, 0], model: 1 });
    const h = await p.readHello();
    assert.deepEqual(h, {
      protocol: 1,
      firmware: [0, 1, 0],
      schemaVersion: 1,
      schemaHash: 0x818f46dc,
      params: 150,
      presetParams: 83,
      blocks: 16,
      presets: 128,
      nameLen: 12,
      recordWords: 1024,
      meters: 12,
      events: 16,
      storeLayout: 1,
      recordFormat: 1,
      bigFormat: 1,
      cabs: 64,
      cabWords: 1058,
      nams: 32,
      namWords: 16384,
    });
    assert.equal(await p.get(2), -200);
    assert.equal(await p.set(2, -245), -245);
    assert.equal(await p.set(2, 1000), 0, "held to 0");
    p.seq = 4; // (the text's example 4 is another request)
    await assert.rejects(p.get(9999), (e: unknown) => e instanceof Refused && e.statusName === "bad_arg");
    assert.deepEqual(t.written.map(bytesOf), [
      "B4 00",
      "B5 00",
      "BE 03 00 01 37",
      "BE 05 01 03 02 00 33",
      "BE 07 02 04 02 00 0B FF 49",
      "BE 07 03 04 02 00 E8 03 E6",
      "BE 05 05 03 0F 27 77",
    ].map((x) => bytesOf(hex(x))));
    assert.deepEqual(bytesOf(requestFrame(schema.proto, 0, schema.proto.op.hello, new Uint8Array())), bytesOf(hex("BE 03 00 01 37")));
    assert.throws(() => requestFrame(schema.proto, 1, 3, new Uint8Array(60)), ProtocolError, "60 bytes of arguments do not fit");
  });
});

// ------------------------------------------------------------------ connecting

describe("connect", () => {
  test("ping, versions, HELLO; the schema matches", async () => {
    const { t, p } = rig();
    const c = await p.connect();
    assert.equal(c.schemaMatches, true);
    assert.deepEqual(c.versions, { system: [3, 4, 1], dsp: [0, 1, 0], model: 1 });
    assert.equal(c.hello.protocol, schema.proto.version);
    assert.equal(c.hello.schemaHash, schema.hash);
    assert.equal(c.hello.params, schema.params.length);
    assert.equal(c.hello.presetParams, schema.nPreset);
    assert.equal(c.hello.presets, schema.sizes.presets);
    assert.equal(c.hello.cabWords, schema.sizes.cab_words);
    assert.equal(c.hello.namWords, schema.sizes.nam_words);
    assert.deepEqual(t.written.map((r) => [r[0], r[1]]), [[0xb4, 0], [0xb5, 0], [0xbe, 3]]);
    assert.equal(t.written[2][2], 0, "HELLO goes with sequence number 0");
    assert.equal(p.seq, 0, "and takes none of the host's");
  });

  test("a pedal built from another schema: schemaMatches false", async () => {
    const { p } = rig({ schemaHash: (schema.hash ^ 0x5a5a) >>> 0 });
    const c = await p.connect();
    assert.equal(c.schemaMatches, false);
    assert.equal(c.hello.schemaHash, (schema.hash ^ 0x5a5a) >>> 0);
  });

  for (const fw of [[3, 0, 0], [3, 4, 1], [7, 1, 2]] as [number, number, number][]) {
    test(`Atomic's firmware (DSP ${fw.join(".")}) is refused: nothing but B4 and B5 sent`, async () => {
      const { t, p, fake } = rig({ firmware: fw });
      await assert.rejects(p.connect(), (e: unknown) => e instanceof ProtocolError && /Atomic/.test(e.message));
      assert.deepEqual(t.written.map((r) => r[0]), [0xb4, 0xb5]);
      assert.equal(fake.executed, 0);
    });
  }

  test("a DSP that stays silent: an error, and only pings were sent", async () => {
    const { t, p } = rig({ silent: true });
    await assert.rejects(p.connect(), (e: unknown) => e instanceof ProtocolError && /silent/.test(e.message));
    assert.ok(t.written.length >= 1);
    assert.ok(t.written.every((r) => r[0] === 0xb4));
  });

  test("a DSP still starting: pinged again until it answers", async () => {
    const { t, p, fake } = rig({ silent: true });
    t.fault = (_r, n) => {
      if (n === 2) fake.opts.silent = false;
      return undefined;
    };
    const c = await p.connect();
    assert.equal(c.schemaMatches, true);
    assert.deepEqual(t.written.map((r) => r[0]), [0xb4, 0xb4, 0xb4, 0xb5, 0xbe]);
  });

  test("another protocol version is refused", async () => {
    const json = JSON.parse(JSON_TEXT) as SchemaJson;
    json.protocol.version += 1;
    const { p } = rig({}, new Schema(json));
    await assert.rejects(p.connect(), (e: unknown) => e instanceof ProtocolError && /protocol version/.test(e.message));
  });
});

// ------------------------------------------------------------------ the link

describe("the link: one request at a time, repeats, skipping", () => {
  test("a lost request: sent again after 150 ms with the same sequence number, run once", async () => {
    const { t, p, fake } = await connected();
    const ex = fake.executed;
    const w = t.written.length;
    const times = writeTimes(t, [{ dropRequest: true }]);
    assert.equal(await p.set(T, -100), -100);
    const sent = t.written.slice(w);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
    assert.equal(times[1] - times[0], TIMEOUT_MS);
    assert.equal(fake.executed - ex, 1);
    assert.equal(p.stats.repeats, 1);
  });

  test("a lost reply: the repeat is answered from the pedal's memory, not run twice", async () => {
    const { t, p, fake } = await connected();
    const ex = fake.executed;
    const w = t.written.length;
    faults(t, [{ dropReply: true }]);
    assert.equal(await p.set(T, -90), -90);
    const sent = t.written.slice(w);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
    assert.equal(fake.executed - ex, 1);
  });

  test("a duplicated reply: the second copy is skipped by the next request", async () => {
    const { t, p, fake } = await connected();
    const ex = fake.executed;
    const w = t.written.length;
    faults(t, [{ duplicateReply: true }]);
    assert.equal(await p.set(T, -80), -80);
    assert.equal(await p.get(T), -80);
    assert.equal(t.written.length - w, 2, "no repeat");
    assert.equal(p.stats.skipped, 1);
    assert.equal(fake.executed - ex, 2);
  });

  test("a damaged reply: skipped (its CRC fails), the request sent again, run once", async () => {
    const { t, p, fake } = await connected();
    const ex = fake.executed;
    const w = t.written.length;
    faults(t, [{ corruptReply: true }]);
    assert.equal(await p.set(T, -70), -70);
    const sent = t.written.slice(w);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
    assert.equal(p.stats.skipped, 1);
    assert.equal(fake.executed - ex, 1);
  });

  test("stray reports before the reply: the PIC's C0/C1, an old reply, another request's, garbage", async () => {
    const { t, p, fake } = await connected();
    await p.get(0);
    const seq = p.seq + 1;
    const op = schema.proto.op.set;
    const strays = [
      pad64([0xc0, 1, 0xb4]),
      pad64([0xc1, 1, 0xb5]),
      replyReport(seq - 1, op, 0, [0x9c, 0xff]), // an earlier request's reply, CRC good
      replyReport(seq, schema.proto.op.get, 0, [0x9c, 0xff]), // this seq, another request
      replyReport(seq, op, 0, [0x9c, 0xff]).map((x, i) => (i === 7 ? x ^ 1 : x)), // CRC wrong
      pad64([0xce, 0x50, seq, op, 0]), // a length that cannot be
      pad64([0x00]),
    ];
    const ex = fake.executed;
    const w = t.written.length;
    faults(t, [{ strayBefore: strays }]);
    assert.equal(await p.set(T, -60), -60);
    assert.equal(t.written.length - w, 1, "no repeat");
    assert.equal(p.stats.skipped, strays.length);
    assert.equal(fake.executed - ex, 1);
  });

  test("a reply later than the time-out: the repeat goes with the same seq, run once, the late one skipped", async () => {
    const { t, p, fake } = await connected();
    const ex = fake.executed;
    const w = t.written.length;
    faults(t, [{ delayMs: 200 }]);
    assert.equal(await p.set(T, -50), -50);
    const sent = t.written.slice(w);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
    assert.equal(fake.executed - ex, 1);
    await t.sleep(100); // the late reply comes in meanwhile
    assert.equal(await p.get(T), -50);
    assert.equal(p.stats.skipped, 1, "the second reply to the SET, skipped by the GET");
    assert.equal(fake.executed - ex, 2);
  });

  test("a reply late but within the time-out: no repeat", async () => {
    const { t, p } = await connected();
    const w = t.written.length;
    faults(t, [{ delayMs: TIMEOUT_MS - 10 }]);
    assert.equal(await p.set(T, -55), -55);
    assert.equal(t.written.length - w, 1);
    assert.equal(p.stats.repeats, 0);
  });

  test("three losses: the fourth try is answered", async () => {
    const { t, p, fake } = await connected();
    const ex = fake.executed;
    const w = t.written.length;
    faults(t, [{ dropRequest: true }, { dropReply: true }, { corruptReply: true }]);
    assert.equal(await p.set(T, -45), -45);
    assert.equal(t.written.length - w, 4);
    assert.equal(fake.executed - ex, 1);
  });

  test("four losses in a row: LinkTimeout after exactly 4 writes; the link goes on after", async () => {
    const { t, p } = await connected();
    const w = t.written.length;
    const times = writeTimes(t, [{ dropRequest: true }, { dropReply: true }, { dropRequest: true }, { dropReply: true }]);
    const t0 = t.now();
    await assert.rejects(p.get(T), LinkTimeout);
    assert.equal(t.written.length - w, 4);
    assert.deepEqual(times.map((x) => x - t0), [0, 150, 300, 450]);
    assert.equal(t.now() - t0, 4 * TIMEOUT_MS);
    assert.equal(p.stats.timeouts, 1);
    assert.equal(await p.get(T), schema.params[T].default);
    assert.equal(t.written.length - w, 5);
  });

  test("every fault mixed, 400 SETs: every value right, every request run exactly once", async () => {
    const { t, p, fake } = await connected();
    const rnd = prng(12345);
    const pick = (n: number) => Math.floor(rnd() * n);
    let last: Uint8Array | null = null;
    let attempt = 0;
    t.fault = (r) => {
      attempt = last && bytesOf(last).join() === bytesOf(r).join() ? attempt + 1 : 0;
      last = r;
      if (attempt >= 2 || rnd() > 0.4) return undefined; // the third and fourth tries go through
      const seq = r[2];
      const f: Fault = {};
      const kinds = 1 + pick(2);
      for (let k = 0; k < kinds; k++) {
        switch (pick(7)) {
          case 0:
            f.dropRequest = true;
            break;
          case 1:
            f.dropReply = true;
            break;
          case 2:
            f.duplicateReply = true;
            break;
          case 3:
            f.corruptReply = true;
            break;
          case 4:
            f.delayMs = 100 + pick(500);
            break;
          case 5:
            f.strayBefore = [pad64([0xc0, 1, 0xb4]), replyReport(seq === 1 ? 255 : seq - 1, r[3], 0, [1, 2])];
            break;
          default:
            f.delayMs = pick(140);
        }
      }
      return f;
    };
    const want = Int16Array.from(fake.values);
    const ex = fake.executed;
    const req = p.stats.requests;
    for (let n = 0; n < 400; n++) {
      const i = pick(schema.params.length);
      const prm = schema.params[i];
      const raw = int16(prm.min - 20 + pick(prm.max - prm.min + 41));
      want[i] = clamp(prm, raw);
      assert.equal(await p.set(i, raw), want[i], `SET ${i} = ${raw}`);
    }
    t.fault = null;
    assert.deepEqual(await p.state(), want);
    assert.deepEqual(fake.values, want);
    assert.equal(fake.executed - ex, p.stats.requests - req, "each request run once, repeats answered from memory");
    assert.ok(p.stats.repeats > 50 && p.stats.skipped > 50, `repeats ${p.stats.repeats}, skipped ${p.stats.skipped}`);
  });

  test("sequence numbers: 1 .. 255, then 1 again; 0 only for HELLO", async () => {
    const { t, p } = await connected();
    const w = t.written.length;
    for (let n = 0; n < 600; n++) await p.get(n % 10);
    const seqs = t.written.slice(w).map((r) => r[2]);
    assert.deepEqual(seqs, Array.from({ length: 600 }, (_, n) => (n % 255) + 1));
    await p.readHello();
    await p.get(0);
    const tail = t.written.slice(w + 600).map((r) => [r[2], r[3]]);
    assert.deepEqual(tail, [[0, schema.proto.op.hello], [91, schema.proto.op.get]]);
  });

  test("slow requests wait 3 s, the others 150 ms", async () => {
    const { t, p } = await connected();
    await p.store(1);
    const cases: [string, () => Promise<unknown>, number][] = [
      ["store", () => p.store(2), SLOW_MS],
      ["load", () => p.load(1), SLOW_MS],
      ["blob_commit", () => p.request("blob_commit", Uint8Array.of(3)), SLOW_MS],
      ["big_commit", () => p.request("big_commit", Uint8Array.of(0, 3)), SLOW_MS],
      ["big_erase", () => p.bigErase("cab", 3), SLOW_MS],
      ["erase", () => p.erase(2), TIMEOUT_MS],
      ["get", () => p.get(0), TIMEOUT_MS],
      ["set", () => p.set(0, 1), TIMEOUT_MS],
      ["getn", () => p.getn(0, 3), TIMEOUT_MS],
      ["name_get", () => p.name(), TIMEOUT_MS],
      ["list", () => p.list(0, 4), TIMEOUT_MS],
      ["blob_read", () => p.blobRead(1), TIMEOUT_MS],
      ["big_read", () => p.bigWords("cab", 0, 0, 3), TIMEOUT_MS],
      ["big_list", () => p.bigList("nam", 0, 4), TIMEOUT_MS],
      ["poll", () => p.poll(), TIMEOUT_MS],
      ["meters", () => p.meters(), TIMEOUT_MS],
    ];
    for (const [what, run, wait] of cases) {
      const times = writeTimes(t, [{ dropRequest: true }]);
      try {
        await run();
      } catch (e) {
        if (!(e instanceof Refused)) throw e; // (the commits of empty staging records)
      }
      assert.equal(times[1] - times[0], wait, what);
    }
    // a slow request answered after 2 s: no repeat
    const w = t.written.length;
    faults(t, [{ delayMs: 2000 }]);
    await p.store(4);
    assert.equal(t.written.length - w, 1);
  });

  test("requests from everywhere at once go one at a time, an error in between harms none", async () => {
    const { fake, t } = await connected();
    let busy = false;
    let overlaps = 0;
    const watch: Transport = {
      label: "watch",
      async write(r) {
        if (busy) overlaps++;
        await t.write(r);
      },
      async read(ms) {
        busy = true;
        await new Promise((res) => setTimeout(res, 0));
        const x = await t.read(ms);
        busy = false;
        return x;
      },
      now: () => t.now(),
      sleep: (ms) => t.sleep(ms),
      close: () => t.close(),
    };
    const p = new Pedal(watch, schema);
    for (let i = 0; i < 10; i++) fake.values[i] = clamp(schema.params[i], schema.params[i].min + i);
    const all = await Promise.allSettled([
      ...Array.from({ length: 5 }, (_, i) => p.get(i)),
      p.get(9999),
      ...Array.from({ length: 5 }, (_, i) => p.get(5 + i)),
    ]);
    assert.equal(overlaps, 0);
    assert.equal(all[5].status, "rejected");
    const got = all.filter((x) => x.status === "fulfilled").map((x) => (x as PromiseFulfilledResult<number>).value);
    assert.deepEqual(got, Array.from(fake.values.slice(0, 10)));
  });

  test("Refused carries the status name", async () => {
    const { p } = await connected();
    await assert.rejects(p.get(9999), (e: unknown) => {
      assert.ok(e instanceof Refused);
      assert.equal(e.statusName, "bad_arg");
      assert.equal(e.status, schema.proto.status.bad_arg);
      assert.equal(e.op, "get");
      return true;
    });
    await assert.rejects(p.load(40), (e: unknown) => e instanceof Refused && e.statusName === "empty" && e.op === "load");
    await assert.rejects(p.request("getn", Uint8Array.of(0)), (e: unknown) => e instanceof Refused && e.statusName === "bad_len");
    await assert.rejects(p.request("no_such_request"), ProtocolError);
  });
});

// ------------------------------------------------------------------ parameters

describe("parameters", () => {
  test("SET is held to the range and answers what the value is now", async () => {
    const { p, fake } = await connected();
    const values = schema.params.filter((x) => x.type === "value" && x.max > x.min && x.max < 32767 && x.min > -32768).slice(0, 12);
    for (const prm of values) {
      assert.equal(await p.set(prm.index, prm.max + 1), prm.max, prm.key);
      assert.equal(await p.get(prm.index), prm.max);
      assert.equal(await p.set(prm.index, prm.min - 1), prm.min, prm.key);
      assert.equal(await p.set(prm.index, -32768), prm.min);
      assert.equal(fake.values[prm.index], prm.min);
      const mid = Math.round((prm.min + prm.max) / 2);
      assert.equal(await p.set(prm.index, mid), mid);
    }
    const sw = schema.params.find((x) => x.type === "switch")!;
    assert.equal(await p.set(sw.index, 5), 1);
  });

  test("SETN and GETN over the whole state", async () => {
    const { t, p, fake } = await connected();
    const rnd = prng(99);
    const all = schema.params.map((x) => x.min + Math.floor(rnd() * (x.max - x.min + 1)));
    const w = t.written.length;
    await p.setn(0, all);
    assert.equal(t.written.length - w, Math.ceil(all.length / 28));
    assert.deepEqual(Array.from(fake.values), asSet(all));
    const seen: number[] = [];
    const st = await p.state(true, (d, n) => seen.push(d, n));
    assert.equal(t.written.length - w, Math.ceil(all.length / 28) + Math.ceil(all.length / 29));
    assert.deepEqual(Array.from(st), asSet(all));
    assert.deepEqual(seen.slice(-2), [all.length, all.length]);
    assert.deepEqual(Array.from(await p.state(false)), all.slice(0, schema.nPreset));
    assert.deepEqual(Array.from(await p.getn(100, 3)), all.slice(100, 103));
    // out of range: held, each to its own
    const wild = schema.params.map((x, i) => int16(i % 2 ? x.max + 7 : x.min - 7));
    await p.setn(0, wild);
    assert.deepEqual(Array.from(await p.state()), asSet(schema.params.map((x, i) => clamp(x, wild[i]))));
  });
});

// ------------------------------------------------------------------ presets

describe("presets and the settings", () => {
  test("name, store, list, load, erase", async () => {
    const { p, fake } = await connected();
    await p.setName("Crunch");
    assert.equal(await p.name(), "Crunch      ");
    await p.setName("Ünïcode name that is long");
    assert.equal(await p.name(), " n code name");
    await p.setName("Crunch");
    await p.set(T, -120);
    await p.set(D, 300);
    await p.store(5);
    const slots = await p.list(0, 8);
    assert.equal(slots.length, 8);
    assert.deepEqual(slots[5], { state: "ok", name: "Crunch      " });
    assert.ok(slots.every((s, k) => k === 5 || s.state === "empty"));
    assert.equal((await p.list()).length, schema.sizes.presets);
    let poll = await p.poll();
    assert.equal(poll.preset, 5);
    assert.ok(!poll.flags.has("edited"));
    await p.set(T, -60);
    await p.setName("Other");
    assert.ok((await p.poll()).flags.has("edited"));
    await p.load(5);
    assert.equal(await p.get(T), -120);
    assert.equal(await p.get(D), 300);
    assert.equal(await p.name(), "Crunch      ");
    poll = await p.poll();
    assert.ok(!poll.flags.has("edited"));
    await p.erase(5);
    assert.deepEqual((await p.list(5, 1))[0].state, "empty");
    await assert.rejects(p.load(5), (e: unknown) => e instanceof Refused && e.statusName === "empty");
    assert.equal(fake.values[T], -120, "a refused LOAD leaves the state alone");
  });

  test("a record read, changed, written and committed; a damaged one refused, the slot unchanged", async () => {
    const { p, fake } = await connected();
    await p.setName("Lead");
    await p.set(T, -100);
    await p.store(5);
    const words = await p.blobRead(5);
    assert.ok(words);
    assert.equal(words.length, words[2]);
    assert.deepEqual(Array.from(words), Array.from(fake.presets[5].subarray(0, words.length)));
    const rec = parseRecord(schema, words);
    assert.ok(rec);
    assert.equal(rec.kind, "preset");
    assert.equal(rec.name, "Lead        ");
    assert.equal(rec.values.get(schema.params[T].id16 & 0xffff), -100);
    assert.equal(rec.values.size, schema.nPreset);
    // changed: another value, another name, into slot 9
    rec.values.set(schema.params[T].id16 & 0xffff, -77);
    const changed = buildRecord(schema, { ...rec, name: "Lead 2" });
    await p.blobWrite(changed, 9);
    assert.deepEqual(Array.from(fake.presets[9].subarray(0, changed.length)), Array.from(changed));
    assert.deepEqual((await p.list(9, 1))[0], { state: "ok", name: "Lead 2      " });
    await p.load(9);
    assert.equal(await p.get(T), -77);
    assert.equal(await p.name(), "Lead 2      ");
    // damaged: one word changed, the check words not
    const before = fake.presets[9].slice();
    const damaged = changed.slice();
    damaged[25] ^= 0x0101;
    await assert.rejects(p.blobWrite(damaged, 9), (e: unknown) => e instanceof Refused && e.statusName === "invalid");
    assert.deepEqual(fake.presets[9], before);
    // a settings record into a preset slot; a newer format; an empty staging record
    const settingsRec = buildRecord(schema, { ...rec, kind: "settings" });
    await assert.rejects(p.blobWrite(settingsRec, 9), (e: unknown) => e instanceof Refused && e.statusName === "invalid");
    const newer = changed.slice();
    newer[1] = 2;
    FakePedal.fixCheck(newer);
    await assert.rejects(p.blobWrite(newer, 9), (e: unknown) => e instanceof Refused && e.statusName === "newer");
    assert.deepEqual(fake.presets[9], before);
    // the check words: as the text's example
    const ex = hex("AF01 0001 001C 0001 7845 6D61 6C70 2065 2020 2020 6C50 7865 2069 2020 2020 2020 2020 2020 2020 2020 2020 2020 BD39 0001 B2C0 FFC4".replace(/(\w\w)(\w\w)/g, "$1 $2"));
    const ex16 = Array.from({ length: ex.length / 2 }, (_, i) => (ex[2 * i] << 8) | ex[2 * i + 1]);
    assert.deepEqual(recordCheck(ex16), [0xf7d6, 0x7960]);
  });

  test("empty slots, the whole slot, the staging record, the settings' state", async () => {
    const { p, fake } = await connected();
    assert.equal(await p.blobRead(12), null);
    const whole = await p.blobRead(12, true);
    assert.ok(whole);
    assert.equal(whole.length, schema.sizes.record_words);
    assert.ok(whole.every((w) => w === schema.proto.record.erased));
    assert.equal(await p.settingsState(), "empty");
    await p.set(schema.nPreset, schema.params[schema.nPreset].max);
    await p.store("settings");
    assert.equal(await p.settingsState(), "ok");
    const s = await p.blobRead("settings");
    assert.equal(parseRecord(schema, s!)?.kind, "settings");
    fake.settings[30] ^= 1;
    assert.equal(await p.settingsState(), "damaged");
    await p.setName("Try");
    await p.store("staging");
    assert.equal(parseRecord(schema, (await p.blobRead("staging"))!)?.name, "Try         ");
    await p.setName("Else");
    await p.load("staging");
    assert.equal(await p.name(), "Try         ");
  });
});

// ------------------------------------------------------------------ large records

/** Faults on every fifth report written, each kind in turn: never two tries of one request. */
function everyFewExchanges(t: VirtualTransport) {
  const kinds: ((r: Uint8Array) => Fault)[] = [
    () => ({ dropRequest: true }),
    () => ({ dropReply: true }),
    () => ({ duplicateReply: true }),
    () => ({ corruptReply: true }),
    () => ({ delayMs: 400 }),
    (r) => ({ strayBefore: [pad64([0xc1, 1, 0xb4]), replyReport(r[2] === 1 ? 255 : r[2] - 1, r[3], 0)] }),
  ];
  let k = 0;
  t.fault = (r, n) => (n % 5 === 2 ? kinds[k++ % kinds.length](r) : undefined);
}

function synthIr(n: number, seed: number) {
  const rnd = prng(seed);
  return Float64Array.from({ length: n }, (_, i) => (rnd() * 2 - 1) * Math.exp(-i / 250) * (i < 3 ? 0 : 1));
}

describe("cabinets and NAM models", () => {
  test("a cabinet from irprep into a slot and back, with a fault every few exchanges", async () => {
    const { t, p, fake } = await connected();
    const { cab } = prepare(synthIr(3000, 5), 48000, "Synth Cab");
    const body = cabRecord(cab);
    assert.equal(body.length, 1040);
    everyFewExchanges(t);
    const ex = fake.executed;
    const req = p.stats.requests;
    const seen: number[] = [];
    const sent = await p.cabPut(3, cab.name, body, (d, n) => seen.push(d, n));
    assert.equal(sent.length, schema.sizes.cab_words);
    assert.deepEqual(seen.slice(-2), [1058, 1058]);
    assert.equal(p.stats.requests - req, Math.ceil(1058 / 14) + 1);
    const got = await p.bigGet("cab", 3);
    t.fault = null;
    assert.ok(got);
    assert.equal(got.magic, schema.proto.bank.magic_cab);
    assert.equal(got.name, "Synth Cab   ");
    assert.deepEqual(Array.from(got.body), Array.from(body));
    const back = cabFromRecordBody(got.body);
    assert.deepEqual(back.taps, cab.taps);
    assert.equal(back.gain, Math.fround(cab.gain));
    assert.deepEqual(Array.from(fake.big.cab[3].subarray(0, 1058)), Array.from(sent));
    assert.equal(fake.executed - ex, p.stats.requests - req, "every request run once");
    assert.ok(p.stats.repeats > 10 && p.stats.skipped > 10);
    const list = await p.bigList("cab", 0, 8);
    assert.deepEqual(list[3], { state: "ok", name: "Synth Cab   " });
    assert.ok(list.every((s, k) => k === 3 || s.state === "empty"));
    assert.equal((await p.bigList("cab")).length, schema.sizes.cabs);
  });

  test("a NAM model of A2-Full size (12,088 words) into a slot and back, with faults", async () => {
    const { t, p, fake } = await connected();
    const rnd = prng(2024);
    const model = Uint32Array.from({ length: 12088 }, () => Math.floor(rnd() * 4294967296));
    everyFewExchanges(t);
    const ex = fake.executed;
    const req = p.stats.requests;
    const sent = await p.namPut(7, "Synth A2", model);
    assert.equal(sent.length, 16 + 12088 + 2);
    const words = await p.bigRead("nam", 7);
    t.fault = null;
    assert.ok(words);
    assert.deepEqual(Array.from(words), Array.from(sent));
    const rec = parseBig(schema, words);
    assert.ok(rec);
    assert.equal(rec.magic, schema.proto.bank.magic_nam);
    assert.equal(rec.name, "Synth A2    ");
    assert.deepEqual(rec.body, model);
    assert.equal(fake.executed - ex, p.stats.requests - req);
    assert.deepEqual((await p.bigList("nam", 4, 4))[3], { state: "ok", name: "Synth A2    " });
    // the whole slot, as it is
    const whole = await p.bigRead("nam", 7, true);
    assert.equal(whole?.length, schema.sizes.nam_words);
    assert.ok(whole!.subarray(sent.length).every((w) => w === 0xffffffff));
  });

  test("too big for a slot: refused before anything is sent", async () => {
    const { t, p } = await connected();
    const w = t.written.length;
    await assert.rejects(p.namPut(1, "Huge", new Uint32Array(16359)), ProtocolError);
    await assert.rejects(p.cabPut(1, "Huge", new Uint32Array(1041)), ProtocolError);
    assert.equal(t.written.length, w);
  });

  test("a damaged or wrong large record is refused, the slot keeps what it had; erase", async () => {
    const { p, fake } = await connected();
    const body = new Uint32Array(1040);
    body[0] = 1024;
    await p.cabPut(2, "Keep", body);
    const keep = fake.big.cab[2].slice();
    const rec = buildBig(schema, schema.proto.bank.magic_cab, "Broken", body);
    const damaged = rec.slice();
    damaged[100] ^= 1;
    await assert.rejects(p.bigWrite(damaged, "cab", 2), (e: unknown) => e instanceof Refused && e.statusName === "invalid");
    const taps = body.slice();
    taps[0] = 512;
    await assert.rejects(p.cabPut(2, "Short", taps), (e: unknown) => e instanceof Refused && e.statusName === "invalid");
    const nam = buildBig(schema, schema.proto.bank.magic_nam, "Not a cab", body);
    await assert.rejects(p.bigWrite(nam, "cab", 2), (e: unknown) => e instanceof Refused && e.statusName === "invalid");
    assert.deepEqual(fake.big.cab[2], keep);
    const [a, b] = bigCheck(rec, rec.length - 2);
    assert.deepEqual([a, b], [rec[rec.length - 2], rec[rec.length - 1]]);
    await p.bigErase("cab", 2);
    assert.equal((await p.bigList("cab", 2, 1))[0].state, "empty");
    assert.equal(await p.bigRead("cab", 2), null);
    assert.equal(await p.bigGet("cab", 2), null);
  });
});

// ------------------------------------------------------------------ what goes on

describe("POLL and METERS", () => {
  test("events from the pedal: a parameter, a preset; the counter; HELLO empties the queue", async () => {
    const { p, fake } = await connected();
    let poll = await p.poll();
    assert.deepEqual(poll.events, []);
    assert.deepEqual([...poll.flags], [], "a fresh pedal: no flag");
    fake.turn(T, -130);
    poll = await p.poll();
    assert.deepEqual(poll.events, [{ kind: "param", index: T, value: -130 }]);
    assert.ok(poll.flags.has("edited"));
    assert.equal(poll.counter, 1);
    await p.setName("Pedal side");
    await p.store(3);
    await p.set(T, -100);
    fake.pedalLoad(3);
    poll = await p.poll();
    assert.deepEqual(poll.events, [{ kind: "preset", index: 0, value: 3 }]);
    assert.equal(poll.preset, 3);
    assert.ok(!poll.flags.has("edited"));
    assert.equal(await p.get(T), -130);
    fake.turn(T, -140);
    await p.readHello();
    assert.deepEqual((await p.poll()).events, []);
  });

  test("more events than the pedal keeps: overflow, then the rest", async () => {
    const { p, fake } = await connected();
    for (let i = 0; i < 20; i++) fake.turn(T, -200 + i);
    let poll = await p.poll();
    assert.equal(poll.events.length, 12);
    assert.ok(poll.flags.has("overflow"));
    assert.equal(poll.counter, 20);
    assert.deepEqual(poll.events.map((e) => e.value), Array.from({ length: 12 }, (_, i) => -200 + i));
    poll = await p.poll();
    assert.equal(poll.events.length, 4);
    assert.ok(!poll.flags.has("overflow"));
    poll = await p.poll();
    assert.equal(poll.events.length, 0);
  });

  test("raw panel events only while asked for", async () => {
    const { p, fake } = await connected();
    fake.raw("knob", 2, 700);
    assert.deepEqual((await p.poll(true)).events, []);
    fake.raw("knob", 2, 700);
    fake.raw("midi_cc", 7, 127);
    fake.raw("encoder", 0, -3);
    const poll = await p.poll();
    assert.deepEqual(poll.events, [
      { kind: "knob", index: 2, value: 700 },
      { kind: "midi_cc", index: 7, value: 127 },
      { kind: "encoder", index: 0, value: -3 },
    ]);
    assert.equal(poll.counter, 0, "raw events are no changes made on the pedal: not counted");
    await p.poll(false);
    fake.raw("knob", 2, 1);
    assert.deepEqual((await p.poll()).events, []);
  });

  test("cab_missing: a preset that names a cabinet no slot holds", async () => {
    const { p } = await connected();
    const body = new Uint32Array(1040);
    body[0] = 1024;
    await p.cabPut(4, "Named", body);
    const ir = schema.param("cab.ir")!;
    await p.set(ir.index, 4);
    await p.store(6);
    assert.equal(parseRecord(schema, (await p.blobRead(6))!)?.cab, "Named       ");
    assert.ok(!(await p.poll()).flags.has("cab_missing"));
    await p.bigErase("cab", 4);
    await p.load(6);
    assert.ok((await p.poll()).flags.has("cab_missing"));
    await p.set(ir.index, 5);
    assert.ok(!(await p.poll()).flags.has("cab_missing"), "cleared when another slot is chosen");
  });

  test("METERS: floats for the peaks, 32-bit integers for the rest", async () => {
    const { p, fake } = await connected();
    const m = schema.proto.meter;
    fake.meterWords[m.in_lo] = f32(0.5);
    fake.meterWords[m.in_hi] = f32(0.25);
    fake.meterWords[m.out_l] = f32(1);
    fake.meterWords[m.out_r] = f32(-0.125);
    fake.meterWords[m.clip] = 3;
    fake.meterWords[m.cost] = 8333;
    fake.meterWords[m.frames] = 0xfffffffe;
    fake.meterWords[m.rx_bad] = 7;
    fake.meterWords[m.quality] = 0x21312;
    // the tuner's word (the schema since the tuner landed): 32 bits as they are
    if (m.tuner !== undefined) fake.meterWords[m.tuner] = 0xc0040b5b;
    const got = await p.meters();
    assert.deepEqual(got, {
      in_lo: 0.5,
      in_hi: 0.25,
      out_l: 1,
      out_r: -0.125,
      clip: 3,
      cost: 8333,
      cost_max: 0,
      dsp2: 0,
      frames: 0xfffffffe,
      rx_bad: 7,
      spare0: 0,
      spare1: 0,
      quality: 0x21312,
      ...(m.tuner !== undefined ? { tuner: 0xc0040b5b } : {}),
    });
    // every word the schema names, and no other
    assert.deepEqual(Object.keys(got).sort(), Object.keys(m).sort());
  });

  test("PEEK and FLASH decode", async () => {
    const { p, fake } = await connected();
    for (let i = 0; i < 20; i++) fake.memory.set(0x1000 + i, (0x80000000 + i * 3) >>> 0);
    assert.deepEqual(Array.from(await p.peek(0x1000, 20)), Array.from({ length: 20 }, (_, i) => (0x80000000 + i * 3) >>> 0));
    const f = await p.flash();
    assert.equal(f.state, "ok");
    assert.equal(f.sectors, 127);
    assert.equal(f.head, null);
    assert.deepEqual(f.id, [0xc2, 0x227e, 0x220c, 0x2201]);
    assert.equal(f.sequence, 42);
  });
});

// ------------------------------------------------------------------ backup

describe("backup and restore", () => {
  test("everything stored, into a fresh pedal: the same slots; what cannot be read is refused", async () => {
    const a = await connected();
    const rnd = prng(77);
    for (const [k, name] of [[0, "First"], [5, "Fifth"], [127, "Last"]] as [number, string][]) {
      await a.p.setn(0, schema.params.slice(0, schema.nPreset).map((x) => x.min + Math.floor(rnd() * (x.max - x.min + 1))));
      await a.p.setName(name);
      await a.p.store(k);
    }
    await a.p.set(schema.nPreset + 1, schema.params[schema.nPreset + 1].max);
    await a.p.store("settings");
    const cabBody = cabRecord(prepare(synthIr(2000, 9), 48000, "Backup Cab").cab);
    await a.p.cabPut(2, "Backup Cab", cabBody);
    await a.p.namPut(4, "Lite size", Uint32Array.from({ length: 1886 }, () => Math.floor(rnd() * 4294967296)));
    const dmg = a.fake.presets[0].slice();
    dmg[30] ^= 0x10;
    a.fake.putRawPreset(9, dmg.subarray(0, dmg[2]));
    a.fake.putRawPreset(10, [0x1234, 1, 30]);

    const steps: string[] = [];
    const data = JSON.parse(JSON.stringify(await backup(a.p, (what) => steps.push(what)))) as BackupFile;
    assert.equal(data.schema_hash, schema.hash);
    assert.deepEqual(Object.keys(data.presets).sort((x, y) => +x - +y), ["0", "5", "9", "10", "127"]);
    assert.equal(data.presets["5"].length, a.fake.presets[5][2], "a good record: its words in use");
    assert.equal(data.presets["9"].length, schema.sizes.record_words, "a damaged one: the whole slot");
    assert.deepEqual(Object.keys(data.cabs), ["2"]);
    assert.deepEqual(Object.keys(data.nams), ["4"]);
    assert.equal(data.nams["4"].length, 16 + 1886 + 2);
    assert.ok(data.settings);
    assert.equal(steps[steps.length - 1], "done");

    const b = await connected();
    const refused = await restore(b.p, data);
    assert.deepEqual(refused, [
      { what: "preset 10", why: "invalid" },
      { what: "preset 11", why: "invalid" },
    ]);
    for (const k of [0, 5, 127]) assert.deepEqual(b.fake.presets[k], a.fake.presets[k], `preset ${k}`);
    for (const k of [9, 10]) assert.ok(b.fake.presets[k].every((w) => w === schema.proto.record.erased));
    assert.deepEqual(b.fake.settings, a.fake.settings);
    assert.deepEqual(b.fake.big.cab[2], a.fake.big.cab[2]);
    assert.deepEqual(b.fake.big.nam[4], a.fake.big.nam[4]);
    assert.deepEqual(b.fake.values.slice(schema.nPreset), a.fake.values.slice(schema.nPreset), "the settings loaded");
    assert.deepEqual(await b.p.list(), await a.p.list().then((l) => l.map((s, k) => (k === 9 || k === 10 ? { state: "empty", name: "            " } : s))));
  });
});

// ------------------------------------------------------------------ the report queue

describe("ReportQueue (transport.ts)", () => {
  test("in order, a reader woken by a report, a time-out, the oldest dropped, close", async () => {
    const q = new ReportQueue(3);
    q.push(Uint8Array.of(1));
    q.push(Uint8Array.of(2));
    assert.deepEqual(await q.read(0), Uint8Array.of(1));
    assert.deepEqual(await q.read(1000), Uint8Array.of(2));
    const waiting = q.read(1000);
    q.push(Uint8Array.of(2, 2));
    assert.deepEqual(await waiting, Uint8Array.of(2, 2));
    assert.equal(await q.read(0), null);
    assert.equal(await q.read(5), null);
    for (let i = 0; i < 5; i++) q.push(Uint8Array.of(10 + i));
    assert.deepEqual([await q.read(0), await q.read(0), await q.read(0)], [Uint8Array.of(12), Uint8Array.of(13), Uint8Array.of(14)]);
    const gone = q.read(10000);
    q.close();
    assert.equal(await gone, null);
  });
});
