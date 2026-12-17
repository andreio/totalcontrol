// A stand-in for the AmpliFIRE with our firmware, built from a schema: the PIC's own answers
// (B4, B5) and DSP 1's side of the editor protocol (amplifire-nam docs/protocol.md) as the
// firmware does them: sequence numbers and repeats, every request, the stored records with
// their checks, the staging records, events for POLL. For the protocol client's tests (with
// lost, repeated and damaged frames scripted in), and for the pane's "try without a pedal".
// It is not the firmware: tests/amplifire also runs the client against the real one in the
// simulator.

import {
  PIC_ACK,
  PIC_NACK,
  PIC_PING,
  PIC_VERSION,
  REPORT,
  bigCheck,
  buildRecord,
  crc8,
  parseRecord,
  recordCheck,
} from "./protocol.ts";
import type { Schema, SchemaParam } from "./schema.ts";
import type { Transport } from "./transport.ts";
import { ROOM_TAPS, SIDE_MAGIC, SIDE_WORDS, roomSide, sideLength } from "./room.ts";
import { NO_SUMMARY_SCHEMAS } from "./roomSummary.ts";
import { playedPeaks, type Amp, type FakeGuitar, type OutStage } from "./fakePlayer.ts";
import { LoopMachine, encodeLooper, geometryOf, looperOf, type LoopCommand, type LooperParams } from "./looper.ts";

export interface FakeOptions {
  /** DSP 1's version as the PIC reports it ([3, ...] and up is Atomic's firmware). */
  firmware?: [number, number, number];
  /** The schema hash the pedal reports (another one: a pedal built from another schema). */
  schemaHash?: number;
  /** DSP 1 has not sent the PIC its version: B4 and B5 are refused. */
  silent?: boolean;
  /** The flash chip's state: "ok" (default), "none", "foreign", "newer", "failed". */
  flash?: string;
  /** DSP 2 runs an image without the looper's engine: LOOPER answers with both words 0. */
  noLooperEngine?: boolean;
}

const M16 = 0xffff;

export class FakePedal {
  readonly schema: Schema;
  readonly opts: FakeOptions;
  values: Int16Array;
  name = "New preset  ";
  preset = 0;
  counter = 0;
  events: [number, number][] = [];
  overflow = false;
  edited = false;
  settingsChanged = false;
  panelTest = false;
  /** The pedal asking on its display which control is which (PANEL 2). */
  learning = false;
  /** The expression inputs' raw values (0-1023), null for one that never reported. */
  expr: [number | null, number | null] = [null, null];
  rawEvents = false;
  presets: Uint16Array[];
  settings: Uint16Array;
  staging: Uint16Array;
  big: { cab: Uint32Array[]; nam: Uint32Array[] };
  bigStaging: Uint32Array;
  flashState: string;
  /** The last request run (its seq and CRC) and the reply it got. */
  private last: { seq: number; crc: number; reply: Uint8Array } | null = null;
  private lastReport = new Uint8Array(REPORT);
  /** For tests: requests run (repeats answered from memory are not counted). */
  executed = 0;
  /** Meter words the next METERS gives (a demo fills these as it likes). */
  meterWords: number[];
  /** What TUNER answers while tuner.on is 1 (a demo or a test sets it). */
  tuner = { word: 0, hz: 0 };
  /** What ACCOUNT answers, by word name (a demo or a test sets it). */
  account: Record<string, number> = {};
  /** For tests: BIG_RENAMEs that renamed something. */
  renames = 0;
  /** The transport's clock (ms): the virtual one in the tests, the page's in the demo. */
  clock: () => number = () => 0;
  /** A guitar played into it (fakePlayer.ts): METERS then gives the input's and the output's
   * peaks since the read before, by the clock, through the amp of the preset in use (by its
   * nam.model slot: `amps`) and the output stage (out.level, LEVEL, the main level, the tuner's
   * mute, the guitar's pan). `fromLoad`: he plays the same from the start on each preset loaded (the guitar's time
   * starts again at each load), as the owner plays the same on each when he matches them. Null:
   * the meter words are what a test or the demo puts there. */
  player: { guitar: FakeGuitar; amps: Record<number, Amp>; fromLoad?: boolean } | null = null;
  /** The looper (firmware 1.5; looper.ts LoopMachine), where the schema has it: driven by
   * looper.cmd and the looper's settings, read by the request LOOPER, by the clock. */
  readonly loop: LoopMachine | null;
  private readonly loopParams: LooperParams | null;
  private meterAt: number | null = null;
  private loadedAt = 0;

  constructor(schema: Schema, opts: FakeOptions = {}) {
    this.schema = schema;
    this.opts = opts;
    this.values = Int16Array.from(schema.params, (p) => p.default);
    const s = schema.sizes;
    const erased16 = () => new Uint16Array(s.record_words).fill(schema.proto.record.erased);
    this.presets = Array.from({ length: s.presets }, erased16);
    this.settings = erased16();
    this.staging = erased16();
    const erased32 = (n: number) => new Uint32Array(n).fill(schema.proto.bank.erased >>> 0);
    this.big = {
      cab: Array.from({ length: s.cabs }, () => erased32(s.cab_words)),
      nam: Array.from({ length: s.nams }, () => erased32(s.nam_words)),
    };
    this.bigStaging = erased32(Math.max(s.nam_words, s.cab_words));
    this.flashState = opts.flash ?? "ok";
    this.meterWords = new Array(Math.max(12, 1 + Math.max(...Object.values(schema.proto.meter)))).fill(0);
    this.loopParams = looperOf(schema);
    this.loop = this.loopParams ? new LoopMachine() : null;
    this.loopConfigure();
  }

  // ------------------------------------------------------------ the looper
  /** The looper's configuration from the values in use (a change of geometry clears the loop). */
  private loopConfigure() {
    const lp = this.loopParams;
    if (lp && this.loop) this.loop.configure(this.values[lp.on.index] !== 0, geometryOf(lp, this.values), this.clock());
  }

  /** A parameter was set (by the editor, a load, the pedal): the looper's are acted on. Returns
   * the value it has now (looper.cmd is taken and is None again, as the firmware does: an event
   * says so, and the settings count as changed). */
  private looperSet(index: number, now: number): number {
    const lp = this.loopParams;
    if (!lp || !this.loop) return now;
    if (index === lp.cmd.index) {
      if (now > 0) {
        this.loop.command(lp.cmd.values[now] as LoopCommand, this.clock());
        this.values[index] = 0;
        this.settingsChanged = true;
        this.event(this.schema.proto.event.param, index, 0);
      }
      return 0;
    }
    if ([lp.on.index, lp.pos.index, lp.rate.index, lp.mono.index].includes(index)) this.loopConfigure();
    // entering the footswitch mode Looper switches the looper on (fx_looper.asm's slow work)
    const mode = this.schema.param("panel.fs_mode");
    if (mode && index === mode.index && mode.values[now] === "Looper" && this.values[lp.on.index] === 0) {
      this.values[lp.on.index] = 1;
      this.settingsChanged = true;
      this.event(this.schema.proto.event.param, lp.on.index, 1);
      this.loopConfigure();
    }
    return now;
  }

  /** The looper's two words at the clock's time. */
  looperWords(): [number, number] {
    if (!this.loop || this.opts.noLooperEngine) return [0, 0];
    return encodeLooper(this.loop.reading(this.clock()));
  }

  // ------------------------------------------------------------ what happens on the pedal
  /** A knob or footswitch changed a parameter on the pedal. */
  turn(index: number, raw: number) {
    const p = this.schema.params[index];
    if (clamp(p, raw) !== this.values[index]) this.slotChosen(index);
    this.values[index] = clamp(p, raw);
    this.noteEdit(index);
    this.event(this.schema.proto.event.param, index, this.values[index]);
    this.looperSet(index, this.values[index]);
  }

  /** A preset was loaded on the pedal (footswitch, MIDI). An empty slot becomes the current one
   * with nothing loaded, as the firmware does since 2026-12-05 (docs/firmware.md, ctl_jl_no):
   * the values and the name in use stay, `edited` is set, the editor gets the event `preset`. */
  pedalLoad(k: number) {
    if (this.loadRecord(k) === 0) {
      this.event(this.schema.proto.event.preset, 0, k);
    } else if (k < this.schema.sizes.presets && this.presets[k][0] === this.schema.proto.record.erased) {
      this.preset = k;
      this.edited = true;
      this.event(this.schema.proto.event.preset, 0, k);
    }
  }

  /** SAVE on the pedal: the current state into the current slot (an empty one included). */
  pedalSave() {
    this.storeRecord(this.preset);
  }

  /** The guitar into the input's two channels: their peaks (full scale 1.0) as METERS words 0 and
   * 1 give them, kept until a read clears them (as the firmware's are), and the clip flag's bit 0
   * for a channel at its full scale. Its meaning changed with the hand-over's settings
   * (in.blend: 0xa8aba9ca on): the headroom channel's alone; before, either channel's, so that the
   * quiet channel at its top (ordinary playing) lit it. */
  playInput(headroom: number, quiet: number) {
    const m = this.schema.proto.meter;
    const f = new DataView(new ArrayBuffer(4));
    const peak = (k: number, x: number) => {
      f.setUint32(0, this.meterWords[k] >>> 0, true);
      f.setFloat32(0, Math.max(x, f.getFloat32(0, true)), true);
      this.meterWords[k] = f.getUint32(0, true);
    };
    peak(m.in_lo, headroom);
    peak(m.in_hi, quiet);
    const handOver = this.schema.param("in.blend") !== undefined;
    if (headroom >= 1 || (!handOver && quiet >= 1)) this.meterWords[m.clip] |= 1;
  }

  /** The output stage the meters sit behind, from the values in use. */
  outStage(): OutStage {
    const v = (k: string, d = 0) => {
      const p = this.schema.param(k);
      return p ? this.values[p.index] * p.step : d;
    };
    const tunerOn = this.schema.param("tuner.on");
    const mute = tunerOn !== undefined && this.values[tunerOn.index] !== 0 && v("tuner.out", 1) === 0;
    return { levelDb: v("out.level") + v("out_set.main"), knob: v("out_set.level", 5), muted: mute, pan: v("out.pan") };
  }

  /** The amp of the preset in use (its nam.model slot's), for the player. */
  amp(): Amp {
    const slot = this.schema.param("nam.model");
    return this.player?.amps[slot ? this.values[slot.index] : 0] ?? { gainDb: -6, drive: 0 };
  }

  /** The player's peaks since the last METERS, into the meter words (the clip flags as this
   * schema's firmware sets them: playInput). */
  private playMeters() {
    const now = this.clock();
    const from = this.meterAt ?? now - 35;
    this.meterAt = now;
    if (!(now > from)) return;
    const at = this.player!.fromLoad ? this.loadedAt : 0;
    const pk = playedPeaks(this.player!.guitar, from - at, now - at, this.amp(), this.outStage());
    const m = this.schema.proto.meter;
    const f = new DataView(new ArrayBuffer(4));
    const put = (k: number, x: number) => {
      f.setFloat32(0, x, true);
      this.meterWords[k] = f.getUint32(0, true);
    };
    put(m.in_lo, pk.inLo);
    put(m.in_hi, pk.inHi);
    put(m.out_l, pk.outL);
    put(m.out_r, pk.outR);
    const handOver = this.schema.param("in.blend") !== undefined;
    // The player owns only input and output clipping, not picking, rotor angles or amp flags.
    const flags = (pk.inLo >= 1 || (!handOver && pk.inHi >= 1) ? 1 : 0) | (pk.clip & 8);
    this.meterWords[m.clip] = ((this.meterWords[m.clip] & ~0b1001) | flags) >>> 0;
  }

  /** A raw panel event (knob, switch ...), sent only while the host asked for them. It is
   * no change made on the pedal: POLL's counter does not count it (as on the firmware). */
  raw(kind: string, index: number, value: number) {
    if (this.rawEvents) this.event(this.schema.proto.event[kind], index, value, false);
  }

  private event(kind: number, index: number, value: number, counts = true) {
    if (counts) this.counter = (this.counter + 1) & M16;
    if (this.events.length >= 16) {
      this.overflow = true;
      return;
    }
    this.events.push([(kind << 12) | (index & 0xfff), value & M16]);
  }

  private noteEdit(index: number) {
    if (index < this.schema.nPreset) this.edited = true;
    else this.settingsChanged = true;
  }

  // ------------------------------------------------------------ the USB side
  /** One output report in; the input report it gives (null: none). */
  handle(report: Uint8Array): Uint8Array | null {
    const cmd = report[0];
    if (cmd === PIC_PING) {
      return this.out([this.opts.silent ? PIC_NACK : PIC_ACK, 1, PIC_PING]);
    }
    if (cmd === PIC_VERSION) {
      if (this.opts.silent) return this.out([PIC_NACK, 1, PIC_VERSION]);
      const fw = this.opts.firmware ?? [0, 1, 0];
      return this.out([PIC_ACK, 8, PIC_VERSION, 3, 4, 1, fw[0], fw[1], fw[2], 1]);
    }
    if (cmd !== this.schema.proto.frame.request || this.opts.silent) {
      return null; // passed on to a DSP that has nothing to say to it
    }
    const len = report[1];
    if (len < 3 || len > this.schema.proto.frame.max_payload) return null;
    const n = 2 + len;
    if (crc8(report, n - 1, this.schema.proto.frame.crc_init) !== report[n - 1]) return null;
    const seq = report[2];
    const op = report[3];
    const crc = report[n - 1];
    if (seq !== 0 && this.last && this.last.seq === seq && this.last.crc === crc) {
      return this.out(Array.from(this.last.reply)); // a repeat: the same reply, not run again
    }
    const args = report.slice(4, n - 1);
    this.executed++;
    const [status, data] = this.run(op, args, seq);
    const frame = [this.schema.proto.frame.reply, 4 + data.length, seq, op, status, ...data];
    frame.push(crc8(frame, frame.length, this.schema.proto.frame.crc_init));
    const reply = Uint8Array.from(frame);
    this.last = seq === 0 && op === this.schema.proto.op.hello ? null : { seq, crc, reply };
    return this.out(frame);
  }

  /** An input report: these bytes, the rest left over from the reports before (as the PIC does). */
  private out(bytes: ArrayLike<number>): Uint8Array {
    const r = this.lastReport.slice();
    r.set(Array.from(bytes).slice(0, REPORT));
    this.lastReport = r;
    return r.slice();
  }

  // ------------------------------------------------------------ the DSP's side
  private run(op: number, a: Uint8Array, seq: number): [number, number[]] {
    const S = this.schema.proto.status;
    const O = this.schema.proto.op;
    const v = new DataView(a.buffer, a.byteOffset, a.byteLength);
    const u16 = (i: number) => v.getUint16(i, true);
    const s16 = (i: number) => v.getInt16(i, true);
    const P = this.schema.params.length;
    const out: number[] = [];
    const w16 = (x: number) => out.push(x & 0xff, (x >> 8) & 0xff);
    const w32 = (x: number) => out.push(x & 0xff, (x >>> 8) & 0xff, (x >>> 16) & 0xff, (x >>> 24) & 0xff);
    const need = (n: number) => a.length === n;
    switch (op) {
      case O.hello: {
        if (!need(0)) return [S.bad_len, []];
        if (seq === 0) {
          this.events = [];
          this.overflow = false;
          this.last = null;
        }
        const z = this.schema.sizes;
        const fw = this.opts.firmware ?? [0, 1, 0];
        out.push(this.schema.proto.version, fw[0], fw[1], fw[2]);
        w16(this.schema.version);
        w32(this.opts.schemaHash ?? this.schema.hash);
        w16(P);
        w16(this.schema.nPreset);
        out.push(this.schema.blocks.length, z.presets, z.name_len);
        w16(z.record_words);
        out.push(this.meterWords.length, 16, this.schema.proto.store.layout, 1, 1, z.cabs);
        w16(z.cab_words);
        out.push(z.nams);
        w16(z.nam_words);
        return [S.ok, out];
      }
      case O.poll: {
        if (a.length > 1) return [S.bad_len, []];
        if (a.length === 1) this.rawEvents = (a[0] & 1) === 1;
        const F = this.schema.proto.flag;
        let flags = 0;
        if (this.edited) flags |= F.edited;
        if (this.overflow) flags |= F.overflow;
        if (this.panelTest) flags |= F.panel_test;
        if (this.learning && F.learn !== undefined) flags |= F.learn;
        if (this.settingsChanged) flags |= F.settings;
        if (this.flashState !== "ok") flags |= F.flash_off;
        if (this.missing("cab")) flags |= F.cab_missing;
        if (this.missing("nam")) flags |= F.nam_missing;
        const ev = this.events.splice(0, 12);
        this.overflow = false;
        w16(flags);
        out.push(this.preset);
        w16(this.counter);
        out.push(ev.length);
        for (const [w0, val] of ev) {
          w16(w0);
          w16(val);
        }
        return [S.ok, out];
      }
      case O.get: {
        if (!need(2)) return [S.bad_len, []];
        if (u16(0) >= P) return [S.bad_arg, []];
        w16(this.values[u16(0)]);
        return [S.ok, out];
      }
      case O.set: {
        if (!need(4)) return [S.bad_len, []];
        const i = u16(0);
        if (i >= P) return [S.bad_arg, []];
        const now = clamp(this.schema.params[i], s16(2));
        if (now !== this.values[i]) {
          this.noteEdit(i);
          this.slotChosen(i);
        }
        this.values[i] = now;
        w16(this.looperSet(i, now));
        return [S.ok, out];
      }
      case O.getn: {
        if (!need(3)) return [S.bad_len, []];
        const i = u16(0);
        const n = a[2];
        if (n < 1 || n > 29 || i + n > P) return [S.bad_arg, []];
        for (let k = 0; k < n; k++) w16(this.values[i + k]);
        return [S.ok, out];
      }
      case O.setn: {
        if (a.length < 3) return [S.bad_len, []];
        const i = u16(0);
        const n = a[2];
        if (a.length !== 3 + 2 * n) return [S.bad_len, []];
        if (n < 1 || n > 28 || i + n > P) return [S.bad_arg, []];
        for (let k = 0; k < n; k++) {
          const now = clamp(this.schema.params[i + k], s16(3 + 2 * k));
          if (now !== this.values[i + k]) {
            this.noteEdit(i + k);
            this.slotChosen(i + k);
          }
          this.values[i + k] = now;
          this.looperSet(i + k, now);
        }
        return [S.ok, out];
      }
      case O.load: {
        if (!need(1)) return [S.bad_len, []];
        return [this.loadRecord(a[0]), []];
      }
      case O.store: {
        if (!need(1)) return [S.bad_len, []];
        return [this.storeRecord(a[0]), []];
      }
      case O.erase: {
        if (!need(1)) return [S.bad_len, []];
        const slot = this.slot(a[0]);
        if (!slot || a[0] === this.schema.proto.record.staging) return [S.bad_arg, []];
        slot.fill(this.schema.proto.record.erased);
        return [S.ok, []];
      }
      case O.name_get: {
        if (!need(0)) return [S.bad_len, []];
        for (let i = 0; i < this.schema.sizes.name_len; i++) out.push(this.name.charCodeAt(i) || 0x20);
        return [S.ok, out];
      }
      case O.name_set: {
        if (!need(this.schema.sizes.name_len)) return [S.bad_len, []];
        this.name = String.fromCharCode(...Array.from(a, (c) => (c >= 0x20 && c < 0x7f ? c : 0x20)));
        this.edited = true;
        return [S.ok, []];
      }
      case O.list: {
        if (!need(2)) return [S.bad_len, []];
        const first = a[0];
        const n = a[1];
        if (n < 1 || n > 4 || first + n > this.schema.sizes.presets) return [S.bad_arg, []];
        for (let k = first; k < first + n; k++) {
          const st = this.recordState(this.presets[k], k);
          out.push(st.state);
          const name = st.name ?? "";
          for (let i = 0; i < this.schema.sizes.name_len; i++) out.push(name.charCodeAt(i) || 0x20);
        }
        return [S.ok, out];
      }
      case O.blob_read: {
        if (!need(4)) return [S.bad_len, []];
        const slot = this.slot(a[0]);
        const off = u16(1);
        const n = a[3];
        if (!slot || n < 1 || n > 29 || off + n > slot.length) return [S.bad_arg, []];
        for (let k = 0; k < n; k++) w16(slot[off + k]);
        return [S.ok, out];
      }
      case O.blob_write: {
        if (a.length < 3) return [S.bad_len, []];
        const off = u16(0);
        const n = a[2];
        if (a.length !== 3 + 2 * n) return [S.bad_len, []];
        if (n < 1 || n > 28 || off + n > this.staging.length) return [S.bad_arg, []];
        for (let k = 0; k < n; k++) this.staging[off + k] = u16(3 + 2 * k);
        return [S.ok, []];
      }
      case O.blob_commit: {
        if (!need(1)) return [S.bad_len, []];
        const k = a[0];
        const slot = this.slot(k);
        const R = this.schema.proto.record;
        if (!slot || k === R.staging) return [S.bad_arg, []];
        const st = this.staging;
        if (st[0] === R.erased) return [S.empty, []];
        const want = k === R.settings ? R.magic_settings : R.magic_preset;
        if (st[0] !== want) return [S.invalid, []];
        if (st[1] > 1) return [S.newer, []];
        if (!parseRecord(this.schema, st)) return [S.invalid, []];
        slot.set(st.subarray(0, st[2])); // the words in use, as the firmware copies (ctl_jb_copy)
        return [S.ok, []];
      }
      case O.meters: {
        if (!need(0)) return [S.bad_len, []];
        if (this.player) this.playMeters();
        for (const w of this.meterWords) w32(w >>> 0);
        return [S.ok, out];
      }
      case O.peek: {
        if (!need(5)) return [S.bad_len, []];
        const n = a[4];
        if (n < 1 || n > 14) return [S.bad_arg, []];
        const addr = v.getUint32(0, true);
        for (let k = 0; k < n; k++) w32(this.peek(addr + k));
        return [S.ok, out];
      }
      case O.poke: {
        if (!need(10)) return [S.bad_len, []];
        return [u16(8) === 0x5afe ? S.ok : S.refused, []];
      }
      case O.panel: {
        if (!need(1)) return [S.bad_len, []];
        this.panelTest = a[0] === 1;
        this.learning = a[0] === 2 && this.schema.proto.flag.learn !== undefined;
        return [S.ok, []];
      }
      case O.expr: {
        // tools/afctl.py expr / expr_set (a request newer than docs/protocol.md)
        if (a.length === 0) {
          w16(this.expr[0] ?? 0);
          w16(this.expr[1] ?? 0);
          out.push((this.expr[0] !== null ? 1 : 0) | (this.expr[1] !== null ? 2 : 0));
          return [S.ok, out];
        }
        if (!need(3)) return [S.bad_len, []];
        if (a[0] > 1) return [S.bad_arg, []];
        return [S.ok, []];
      }
      case O.account: {
        // the schema step after the tuner (the load owner's ACCOUNT): its words in the order
        // of the schema's [account] table; pre_most is cleared when read
        if (!need(0)) return [S.bad_len, []];
        const names = Object.entries(this.schema.proto.account ?? {}).sort((x, y) => x[1] - y[1]);
        for (const [name] of names) w32((this.account[name] ?? 0) >>> 0);
        if ("pre_most" in this.account) this.account.pre_most = 0;
        return [S.ok, out];
      }
      case O.tuner: {
        // the next image's request (docs/protocol.md TUNER): the word and the frequency, all 0
        // while tuner.on is 0
        if (!need(0)) return [S.bad_len, []];
        const on = this.schema.param("tuner.on");
        const running = on !== undefined && this.values[on.index] !== 0;
        w32(running ? this.tuner.word >>> 0 : 0);
        const f = new DataView(new ArrayBuffer(4));
        f.setFloat32(0, running ? this.tuner.hz : 0, true);
        w32(f.getUint32(0, true));
        return [S.ok, out];
      }
      case O.looper: {
        // firmware 1.5 (docs/protocol.md LOOPER): the state word and the position word
        if (!need(0)) return [S.bad_len, []];
        if (!this.loop) return [S.bad_op, []];
        const [sw, pw] = this.looperWords();
        w32(sw);
        w32(pw);
        return [S.ok, out];
      }
      case O.pic: {
        if (a.length < 1) return [S.bad_len, []];
        return [a[0] >= 0xc0 && a[0] <= 0xcf ? S.refused : S.ok, []];
      }
      case O.big_read: {
        if (!need(5)) return [S.bad_len, []];
        const slot = this.bigSlot(a[0], a[1]);
        const off = u16(2);
        const n = a[4];
        if (!slot || n < 1 || n > 14 || off + n > slot.length) return [S.bad_arg, []];
        for (let k = 0; k < n; k++) w32(slot[off + k]);
        return [S.ok, out];
      }
      case O.big_write: {
        if (a.length < 3) return [S.bad_len, []];
        const off = u16(0);
        const n = a[2];
        if (a.length !== 3 + 4 * n) return [S.bad_len, []];
        if (n < 1 || n > 14 || off + n > this.bigStaging.length) return [S.bad_arg, []];
        for (let k = 0; k < n; k++) this.bigStaging[off + k] = v.getUint32(3 + 4 * k, true);
        return [S.ok, []];
      }
      case O.big_commit: {
        if (!need(2)) return [S.bad_len, []];
        const B = this.schema.proto.bank;
        const slot = this.bigSlot(a[0], a[1]);
        if (!slot || a[1] === B.staging) return [S.bad_arg, []];
        const st = this.bigStaging;
        if (st[0] === B.erased >>> 0) return [S.empty, []];
        const magic = a[0] === B.cab ? B.magic_cab : B.magic_nam;
        const side = this.isRoom(a[0], st[0]);
        if (st[0] !== magic >>> 0 && !side) return [S.invalid, []];
        if (st[1] > 1) return [S.newer, []];
        const n = st[2];
        if (n < B.header + 3 || n > slot.length) return [S.invalid, []];
        const [ca, cb] = bigCheck(st, n - 2);
        if (ca !== st[n - 2] || cb !== st[n - 1]) return [S.invalid, []];
        if (a[0] === B.cab && st[B.header] !== this.schema.sizes.cab_taps) return [S.invalid, []];
        // a room response's side: only in a slot of its own side from 80 up, with exactly the
        // side's length and its header's words 0, 1 and 3 (docs/protocol.md 8)
        if (side && !this.sideFits(st, a[1])) return [S.invalid, []];
        slot.fill(B.erased >>> 0);
        slot.set(st.subarray(0, n));
        this.slotRewritten(a[0], a[1]);
        return [S.ok, []];
      }
      case O.big_erase: {
        if (!need(2)) return [S.bad_len, []];
        const slot = this.bigSlot(a[0], a[1]);
        if (!slot || a[1] === this.schema.proto.bank.staging) return [S.bad_arg, []];
        slot.fill(this.schema.proto.bank.erased >>> 0);
        this.slotRewritten(a[0], a[1]);
        return [S.ok, []];
      }
      case O.big_rename: {
        // BIG_RENAME (2026-12-05): kind, slot, 12 characters; a Room side's other side with it
        if (O.big_rename === undefined) return [S.bad_op, []];
        if (!need(14)) return [S.bad_len, []];
        const B = this.schema.proto.bank;
        const bank = a[0] === B.cab ? this.big.cab : a[0] === B.nam ? this.big.nam : null;
        if (!bank || a[1] >= bank.length) return [S.bad_arg, []];
        const st = this.bigState(a[0], bank[a[1]], a[1]).state;
        if (st === this.schema.proto.state.empty) return [S.empty, []];
        if (st !== this.schema.proto.state.ok && st !== this.schema.proto.state.room) return [S.invalid, []];
        if (this.flashState === "newer") return [S.locked, []];
        const slots = [a[1]];
        const partner = a[1] ^ 1;
        if (st === this.schema.proto.state.room && this.bigState(a[0], bank[partner], partner).state === this.schema.proto.state.room) slots.push(partner);
        for (const k of slots) {
          const w = bank[k];
          for (let i = 0; i < 12; i++) w[4 + i] = a[2 + i];
          const n = w[2];
          const [ca, cb] = bigCheck(w, n - 2);
          w[n - 2] = ca;
          w[n - 1] = cb;
        }
        this.renames++;
        return [S.ok, []];
      }
      case O.big_list: {
        if (!need(3)) return [S.bad_len, []];
        const bank = a[0] === this.schema.proto.bank.cab ? this.big.cab : a[0] === this.schema.proto.bank.nam ? this.big.nam : null;
        const first = a[1];
        const n = a[2];
        if (!bank || n < 1 || n > 4 || first + n > bank.length) return [S.bad_arg, []];
        for (let k = first; k < first + n; k++) {
          const st = this.bigState(a[0], bank[k], k);
          out.push(st.state);
          const named = st.state === this.schema.proto.state.ok || st.state === this.schema.proto.state.room;
          for (let i = 0; i < 12; i++) out.push(named ? bank[k][4 + i] & 0xff : 0x20);
        }
        return [S.ok, out];
      }
      case O.flash: {
        if (a.length === 0) {
          out.push(this.schema.proto.flash[this.flashState] ?? 0, 0, 0, 127, 0xff, 1);
          for (const x of [0xc2, 0x227e, 0x220c, 0x2201, 1, 0, 0, 3, 0]) w16(x);
          w32(42);
          return [S.ok, out];
        }
        if (!need(2)) return [S.bad_len, []];
        for (let k = 0; k < a[1]; k++) {
          w16(0);
          w16(0);
          out.push(0);
        }
        return [S.ok, out];
      }
      case O.flash_format: {
        if (!need(3)) return [S.bad_len, []];
        if (u16(0) !== this.schema.proto.store.format_key) return [S.refused, []];
        if (this.flashState === "foreign" || (this.flashState === "newer" && a[2] === 1)) {
          this.flashState = "ok";
          return [S.ok, []];
        }
        return [S.refused, []];
      }
      default:
        return [S.bad_op, []];
    }
  }

  /** DSP 1's memory as PEEK sees it: zeros, unless a demo set `memory`. */
  memory = new Map<number, number>();
  private peek(addr: number) {
    return this.memory.get(addr) ?? 0;
  }

  private slot(k: number): Uint16Array | undefined {
    const R = this.schema.proto.record;
    if (k === R.settings) return this.settings;
    if (k === R.staging) return this.staging;
    return k < this.schema.sizes.presets ? this.presets[k] : undefined;
  }

  private bigSlot(kind: number, k: number): Uint32Array | undefined {
    const B = this.schema.proto.bank;
    const bank = kind === B.cab ? this.big.cab : kind === B.nam ? this.big.nam : undefined;
    if (!bank) return undefined;
    if (k === B.staging) return this.bigStaging;
    return bank[k];
  }

  private recordState(words: Uint16Array, k: number): { state: number; name?: string } {
    const st = this.schema.proto.state;
    const R = this.schema.proto.record;
    if (words[0] === R.erased) return { state: st.empty };
    const want = k === R.settings ? R.magic_settings : R.magic_preset;
    if (words[0] !== want) return { state: st.unknown };
    if (words[1] > 1) return { state: st.newer };
    const rec = parseRecord(this.schema, words);
    return rec ? { state: st.ok, name: rec.name } : { state: st.damaged };
  }

  private bigState(kind: number, words: Uint32Array, k = -1): { state: number } {
    const st = this.schema.proto.state;
    const B = this.schema.proto.bank;
    if (words[0] === B.erased >>> 0) return { state: st.empty };
    const side = this.isRoom(kind, words[0]);
    if (words[0] !== (kind === B.cab ? B.magic_cab : B.magic_nam) >>> 0 && !side) return { state: st.unknown };
    if (words[1] > 1) return { state: st.newer };
    const n = words[2];
    if (n < B.header + 3 || n > words.length) return { state: st.damaged };
    const [ca, cb] = bigCheck(words, n - 2);
    if (ca !== words[n - 2] || cb !== words[n - 1]) return { state: st.damaged };
    if (side) return { state: this.sideFits(words, k) ? st.room : st.unknown };
    return { state: st.ok };
  }

  /** Whether a record with this magic is a room response's side, in a schema that has them. */
  private isRoom(kind: number, magic: number): boolean {
    const B = this.schema.proto.bank;
    return kind === B.nam && B.magic_room !== undefined && magic === B.magic_room >>> 0;
  }

  /** A side whose length and header are a side's, in a slot of its own side (80-95). The Room's
   * first image takes exactly a side; the firmware after it up to 256 words of summary more,
   * which it stores and does not look at. */
  private sideFits(w: Uint32Array, k: number): boolean {
    const B = this.schema.proto.bank;
    const at = roomSide(this.schema, k);
    const h = B.header;
    const body = w[2] - h - 2;
    const length = NO_SUMMARY_SCHEMAS.includes(this.schema.hash) ? body === SIDE_WORDS : sideLength(body);
    return !!at && length && w[h] === SIDE_MAGIC && w[h + 1] === at.side && w[h + 3] === ROOM_TAPS;
  }

  /** The name of the record in slot `k` of a bank, or "" for none. */
  bigName(bank: "cab" | "nam", k: number): string {
    const words = this.big[bank][k];
    if (!words || this.bigState(this.schema.proto.bank[bank], words).state !== this.schema.proto.state.ok) return "";
    return String.fromCharCode(...Array.from(words.subarray(4, 16), (w) => w & 0xff));
  }

  private slotParam(bank: "cab" | "nam"): SchemaParam | undefined {
    return this.schema.param(bank === "cab" ? "cab.ir" : "nam.model");
  }

  /** POLL's cab_missing / nam_missing, as the firmware's ctl_bk_miss: set when the preset
   * loaded last names a cabinet / model that no slot holds; cleared when the slot in use
   * changes (another slot chosen, that slot written or erased) or a preset is loaded that
   * names none or one that is there. An empty slot chosen by number is not "missing". */
  private miss = { cab: false, nam: false };

  private missing(bank: "cab" | "nam") {
    return this.miss[bank];
  }

  /** Parameter `index` changed: if it chooses the cabinet or the model, that is no longer missing. */
  private slotChosen(index: number) {
    for (const bank of ["cab", "nam"] as const) {
      if (this.slotParam(bank)?.index === index) this.miss[bank] = false;
    }
  }

  /** A large slot was written or erased: if it is the one in use, the missing flag goes. */
  private slotRewritten(kind: number, k: number) {
    const bank = kind === this.schema.proto.bank.cab ? "cab" : "nam";
    const p = this.slotParam(bank);
    if (p && this.values[p.index] === k) this.miss[bank] = false;
  }

  private loadRecord(k: number): number {
    const S = this.schema.proto.status;
    const R = this.schema.proto.record;
    const slot = this.slot(k);
    if (!slot) return S.bad_arg;
    if (slot[0] === R.erased) return S.empty;
    const want = k === R.settings ? R.magic_settings : R.magic_preset;
    if (slot[0] !== want) return S.invalid;
    if (slot[1] > 1) return S.newer;
    const rec = parseRecord(this.schema, slot);
    if (!rec) return S.invalid;
    const global = k === R.settings;
    for (const p of this.schema.params) {
      if ((p.index >= this.schema.nPreset) !== global) continue;
      const raw = rec.values.get(p.id16 & M16);
      this.values[p.index] = raw === undefined ? p.default : clamp(p, raw);
    }
    if (global) {
      this.settingsChanged = false;
      this.loopConfigure();
      return S.ok;
    }
    this.name = rec.name;
    for (const bank of ["cab", "nam"] as const) {
      const want = (bank === "cab" ? rec.cab : rec.nam).trim();
      const p = this.slotParam(bank);
      if (!p) continue;
      this.miss[bank] = false;
      if (!want) continue;
      const first = this.values[p.index];
      if (this.bigName(bank, first).trim() === want) continue;
      const found = this.big[bank].findIndex((_, i) => this.bigName(bank, i).trim() === want);
      if (found >= 0) this.values[p.index] = found;
      else this.miss[bank] = true;
    }
    if (k !== R.staging) this.preset = k;
    this.edited = false;
    this.loadedAt = this.clock();
    return S.ok;
  }

  private storeRecord(k: number): number {
    const S = this.schema.proto.status;
    const R = this.schema.proto.record;
    const slot = this.slot(k);
    if (!slot) return S.bad_arg;
    if (this.flashState === "newer") return S.locked;
    const global = k === R.settings;
    const values = new Map<number, number>();
    for (const p of this.schema.params) {
      if ((p.index >= this.schema.nPreset) === global) values.set(p.id16 & M16, this.values[p.index]);
    }
    const cab = this.slotParam("cab");
    const nam = this.slotParam("nam");
    const words = buildRecord(this.schema, {
      kind: global ? "settings" : "preset",
      version: this.schema.version,
      name: global ? "" : this.name,
      cab: global || !cab ? "" : this.bigName("cab", this.values[cab.index]),
      nam: global || !nam ? "" : this.bigName("nam", this.values[nam.index]),
      values,
    });
    slot.fill(R.erased);
    slot.set(words);
    if (global) this.settingsChanged = false;
    else if (k !== R.staging) {
      this.preset = k;
      this.edited = false;
    }
    return S.ok;
  }

  /** Puts a record straight into a preset slot (for a demo or a test). */
  putPreset(k: number, name: string, values: Map<number, number>, cab = "", nam = "") {
    const words = buildRecord(this.schema, { kind: "preset", version: this.schema.version, name, cab, nam, values });
    this.presets[k].fill(this.schema.proto.record.erased);
    this.presets[k].set(words);
  }

  /** Words that are no record at all, or a damaged one, into a slot (for tests). */
  putRawPreset(k: number, words: ArrayLike<number>) {
    this.presets[k].fill(this.schema.proto.record.erased);
    this.presets[k].set(Array.from(words, (w) => w & M16));
  }

  /** A record's check words made right after a test changed its words. */
  static fixCheck(words: Uint16Array) {
    const n = words[2];
    const [a, b] = recordCheck(words, n - 2);
    words[n - 2] = a;
    words[n - 1] = b;
  }
}

const clamp = (p: SchemaParam, raw: number) => Math.min(p.max, Math.max(p.min, raw));

// ------------------------------------------------------------------ transports onto it

/** What happens to one exchange on its way (tests script these). */
export interface Fault {
  /** The request never reaches the DSP (lost in the PIC's ring, a broken frame). */
  dropRequest?: boolean;
  /** The reply never reaches the host. */
  dropReply?: boolean;
  /** The reply arrives twice. */
  duplicateReply?: boolean;
  /** One byte of the reply is changed on the way (its CRC no longer holds). */
  corruptReply?: boolean;
  /** The reply arrives this much later than usual. */
  delayMs?: number;
  /** Reports that arrive before the reply (the PIC's own answers, an old reply ...). */
  strayBefore?: Uint8Array[];
}

/**
 * A transport onto a FakePedal on a clock of its own: time passes only when a read waits,
 * so a test with time-outs and repeats runs in no time and always the same way. A reply
 * comes `latencyMs` after its request (2.5 ms: what an exchange costs on the pedal).
 */
export class VirtualTransport implements Transport {
  readonly label = "simulated pedal";
  readonly pedal: FakePedal;
  latencyMs = 2.5;
  onGone: ((why: string) => void) | null = null;
  /** Called for every report written; may return what happens to it on the way. */
  fault: ((report: Uint8Array, n: number) => Fault | undefined) | null = null;
  written: Uint8Array[] = [];
  private time = 0;
  private inbox: { at: number; report: Uint8Array }[] = [];

  constructor(pedal: FakePedal) {
    this.pedal = pedal;
    pedal.clock = () => this.time;
  }

  async write(report: Uint8Array) {
    const r = new Uint8Array(REPORT);
    r.set(report.subarray(0, REPORT));
    this.written.push(r);
    const f = this.fault?.(r, this.written.length - 1) ?? {};
    for (const s of f.strayBefore ?? []) this.deliver(s, this.time + 0.5);
    if (f.dropRequest) return;
    let reply = this.pedal.handle(r);
    if (!reply || f.dropReply) return;
    if (f.corruptReply) {
      reply = reply.slice();
      reply[4] ^= 0x5a;
    }
    const at = this.time + this.latencyMs + (f.delayMs ?? 0);
    this.deliver(reply, at);
    if (f.duplicateReply) this.deliver(reply.slice(), at + 0.5);
  }

  private deliver(report: Uint8Array, at: number) {
    this.inbox.push({ at, report });
    this.inbox.sort((x, y) => x.at - y.at);
  }

  async read(timeoutMs: number) {
    const next = this.inbox[0];
    if (next && next.at <= this.time + timeoutMs) {
      this.inbox.shift();
      this.time = Math.max(this.time, next.at);
      return next.report;
    }
    this.time += Math.max(0, timeoutMs);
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

/** A transport onto a FakePedal in real time, for the pane's "try without a pedal". */
export class RealtimeFakeTransport implements Transport {
  readonly label = "simulated pedal";
  readonly pedal: FakePedal;
  latencyMs = 2.5;
  onGone: ((why: string) => void) | null = null;
  private waiting: ((r: Uint8Array | null) => void) | null = null;
  private inbox: Uint8Array[] = [];

  constructor(pedal: FakePedal) {
    this.pedal = pedal;
    pedal.clock = () => performance.now();
  }

  async write(report: Uint8Array) {
    const r = new Uint8Array(REPORT);
    r.set(report.subarray(0, REPORT));
    const reply = this.pedal.handle(r);
    if (!reply) return;
    setTimeout(() => {
      if (this.waiting) {
        const w = this.waiting;
        this.waiting = null;
        w(reply);
      } else {
        this.inbox.push(reply);
      }
    }, this.latencyMs);
  }

  read(timeoutMs: number): Promise<Uint8Array | null> {
    const r = this.inbox.shift();
    if (r) return Promise.resolve(r);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting = null;
        resolve(null);
      }, timeoutMs);
      this.waiting = (x) => {
        clearTimeout(timer);
        resolve(x);
      };
    });
  }

  now() {
    return performance.now();
  }

  sleep(ms: number) {
    return new Promise<void>((r) => setTimeout(r, ms));
  }

  async close() {}
}
