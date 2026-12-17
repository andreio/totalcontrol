// One connection to the pedal as the pane lives it: the values on screen and on the pedal,
// the presets, cabinets and models stored in it, the meters, and the work under way.
//
// Pacing (docs/protocol.md sections 4 and 10): one request at a time (the client's queue);
// an exchange costs 2-3 ms, a large record's piece about 8. A value moved on screen is sent
// at once, then at most every SET_GAP_MS while it keeps moving, always the latest value:
// nothing piles up behind a knob being turned. POLL runs 20 times a second, the meters 10,
// the diagnostics' table twice a second while it is shown. Long transfers (a model, a
// backup) share the link with these, a request at a time, so the pane stays live meanwhile.

import { Pedal, type FlashInfo, type Hello, type Poll, type Slot, type Versions } from "./client.ts";
import { Diag, summarize, type Dsp2, type Load, type MeterSummary } from "./diag.ts";
import { ACCOUNT_WORDS } from "./account.ts";
import {
  CLEARING_PAGES,
  Happenings,
  SinceConnect,
  ampGone,
  ampLateCount,
  brakeCount,
  diagSettings,
  lateCount,
  lateNow,
  lostCount,
  type Happened,
} from "./limits.ts";
import { plainError } from "./errors.ts";
import { OFF_READING, TUNER_MS, decodeTuner, tunerOf, type TunerParams, type TunerReading } from "./tuner.ts";
import { commandRaw, decodeLooper, looperOf, type LoopCommand, type LooperParams, type LooperReading } from "./looper.ts";
import { backup, restore, type BackupFile } from "./backup.ts";
import { LinkTimeout, ProtocolError, Refused, buildRecord, parseBig, parseRecord, type PresetRecord } from "./protocol.ts";
import type { Bank, Schema } from "./schema.ts";
import type { Transport } from "./transport.ts";
import { hasRoomStore, roomSlots, sideTaps, SIDE_WORDS, type RoomPlace } from "./room.ts";
import { decodeSummary, SUM_WORDS, type RoomSummary } from "./roomSummary.ts";
import { startOf } from "./startup.ts";
import { CLIP_FLAG_BITS, decodeRotors, type RotorReport } from "./rotors.ts";
import { cabRecords, cabFromRecordBody, joinCabRecords, type Cab } from "./irprep.ts";

export const POLL_MS = 50;
export const METER_MS = 100;
/** While a transfer runs (an upload, a backup: view.jobs) the background reads step back: the
 * link to DSP 1 is one serial line, a METERS reply alone takes 21 ms of it, and at their usual
 * pace these reads took more than a third of the line from the transfer (measured on the pedal,
 * 2026-12-05: a room IR in 39 s with them, 25 s alone; in the browser, with the diagnostics'
 * reads as well, 100 s). POLL twice a second still brings the pedal's events; the meters move
 * once a second; the account, the warnings and the diagnostics' table wait for the transfer. */
export const BUSY_POLL_MS = 500;
export const BUSY_METER_MS = 1000;
/** While a level measurement listens (levelRun.ts, listen()): METERS as fast as the link gives
 * them (about 21 ms a read on the pedal), POLL at the transfers' pace, nothing else. The lease
 * runs out by itself this long after it was last renewed: however a measurement ends (a stop, a
 * closed view, an error), the usual pace comes back. */
export const LISTEN_LEASE_MS = 1500;

/** The pedal's settings save themselves: stored this long after the last change of one (a run
 * of changes stores once). */
export const SETTINGS_SAVE_MS = 2000;

/** Settings the firmware does not keep over a restart (forced off at power-up whatever is
 * stored) or that are actions: a change of one stores nothing. */
export const NOT_KEPT_SETTINGS = ["sys_diag.page", "sys_diag.act", "tuner.on", "looper.cmd"];

/** The looper's state (request LOOPER, firmware 1.5) while a view shows it: ten times a second
 * while it is on, so that a press on the pedal shows within a tenth of a second (the view moves
 * the position by itself between readings: looper.ts LooperDisplay); once a second while it is
 * off (the loop is kept meanwhile) or only Setup's looper settings show it (whether there is a
 * loop to ask about); twice a second while a transfer runs. A reply of 8 bytes, as TUNER's: some
 * 2 % of the line at the live pace. */
export const LOOPER_MS = 100;
export const LOOPER_OFF_MS = 1000;
export const BUSY_LOOPER_MS = 500;
/** The settings flag a command raises (the firmware marks the settings changed for looper.cmd as
 * for any setting) is taken as the command's for this long after it was sent. */
const COMMAND_FLAG_MS = 1000;

/** One read of METERS as a measurement sees it: when it came (the transport's clock, ms), the
 * output's two peaks, the headroom input channel's peak, the clip flags. */
export interface MeterReadEvent {
  t: number;
  outL: number;
  outR: number;
  inLo: number;
  inHi: number;
  clip: number;
}

/** A turn of the event loop without the browsers' 4 ms floor for nested timers (a message on a
 * channel), so that a stand-in transport that answers at once cannot starve the page's timers
 * while METERS is read back to back. */
const nextTurn = () =>
  new Promise<void>((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(0);
  });

/** The meter words that hold their most since the read before (and the clip flags, set since). */
const PEAK_WORDS = ["in_lo", "in_hi", "out_l", "out_r", "cost_max"];

/** Two reads of METERS as one: the peaks' most, the clip flags of either, the rest the later's (word 4's bits
 * 15-31 too, the rotary's rotors: rotors.ts, never OR-ed). */
export function heldTogether(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const m = { ...b };
  for (const k of PEAK_WORDS) if (a[k] !== undefined) m[k] = Math.max(a[k], b[k] ?? 0);
  if (a.clip !== undefined) m.clip = ((a.clip & CLIP_FLAG_BITS) | (b.clip ?? 0)) >>> 0;
  return m;
}
export const DIAG_MS = 500;
/** The load account's words (request ACCOUNT, where the pedal has it): twice a second. */
export const ACCOUNT_MS = 500;
/** The pedal's warnings word (all fifteen: DRIVE GUARD and BRAKE are not in meter word 11),
 * through the diagnostics table: once a second, one PEEK. */
export const WARN_MS = 1000;
export const SET_GAP_MS = 15;
/** (Until 2026-12-04 the frame's worst cost was held this long for showing; it is now held
 * until it is cleared, clearWorst. Kept for what imports it.) */
export const HOLD_MS = 2000;
/** What a large record's piece takes on the link when it is written, and when it is read: the
 * first estimate of a transfer, before it measures itself. Measured on the pedal (2026-12-05,
 * 400 pieces each): 11.0 ms written (a 65-byte request, a short reply), 22.0 ms read (the long
 * reply comes through the PIC at about a third of the line's pace). The simulator's link had
 * said 8 ms for both. */
export const PIECE_MS = 11;
export const READ_PIECE_MS = 22;
/** What tells that the sound breaks, as it stands (limits.ts Happenings): happening now
 * (samples reached the amp DSP late, the amp DSP itself was late, it was lost or is gone, the
 * account's brake stepped a block down), and what happened in the last half minute and is
 * over (`was`, with how long ago, to the second): nothing needs a click to go away. */
export interface Alarms {
  late: boolean;
  ampLate: boolean;
  lost: boolean;
  brake: boolean;
  /** The drive's output guard put out silence; the account gave up waiting for a block. */
  guard: boolean;
  wait: boolean;
  was: Record<"late" | "ampLate" | "lost" | "clip" | "brake" | "guard" | "wait", Happened | null>;
}
const NO_ALARMS: Alarms = {
  late: false,
  ampLate: false,
  lost: false,
  brake: false,
  guard: false,
  wait: false,
  was: { late: null, ampLate: null, lost: null, clip: null, brake: null, guard: null, wait: null },
};

export type Phase = "idle" | "connecting" | "connected" | "mismatch" | "refused" | "lost";

export interface Job {
  id: number;
  label: string;
  detail: string;
  done: number;
  total: number;
  startedAt: number;
  /** Time left, in ms, as far as can be told. */
  leftMs: number | null;
}

export interface Notice {
  kind: "error" | "info";
  text: string;
  at: number;
}

export interface SessionView {
  phase: Phase;
  /** Why it is not connected (refused, lost), or what it is doing (connecting). */
  message: string;
  transport: string;
  hello: Hello | null;
  /** The controller's version reply (B5): kept when the pedal is refused too (Atomic's firmware,
   * another protocol), for the Firmware section. */
  versions: Versions | null;
  /** DSP 1 did not answer the controller when connecting: no firmware runs. */
  dspSilent: boolean;
  /** The settings saving themselves: as stored ("saved"), a change waiting ("waiting"), being
   * stored ("saving"), or the store refused ("failed"). */
  settingsSave: "saved" | "waiting" | "saving" | "failed";
  /** The values on screen are the pedal's (read after connecting and after a preset change). */
  ready: boolean;
  preset: number;
  /** A Library save destination. USB LOAD cannot select an empty slot. */
  emptyTarget: number | null;
  presetBusy: boolean;
  presetName: string;
  flags: ReadonlySet<string>;
  presets: Slot[] | null;
  cabs: Slot[] | null;
  nams: Slot[] | null;
  /** The Room IR's eight places (room.ts), where the pedal's store keeps responses. */
  rooms: RoomPlace[] | null;
  settingsStored: "ok" | "empty" | "damaged" | null;
  /** The current preset as stored in its slot (to show what differs), or null if it is not
   * stored or could not be read. */
  stored: PresetRecord | null;
  /** The current slot holds no stored preset: the pedal's own controls landed on an empty slot
   * (the firmware since 2026-12-05). The values and the name in use are another preset's until
   * something is stored there. */
  currentEmpty: boolean;
  flash: FlashInfo | null;
  jobs: Job[];
  notice: Notice | null;
}

const EMPTY: SessionView = {
  phase: "idle",
  message: "",
  transport: "",
  hello: null,
  versions: null,
  dspSilent: false,
  settingsSave: "saved",
  ready: false,
  preset: 0,
  emptyTarget: null,
  presetBusy: false,
  presetName: "",
  flags: new Set(),
  presets: null,
  cabs: null,
  nams: null,
  rooms: null,
  settingsStored: null,
  stored: null,
  currentEmpty: false,
  flash: null,
  jobs: [],
  notice: null,
};

type Listener = () => void;

export class Session {
  readonly schema: Schema;
  private view: SessionView = EMPTY;
  private readonly listeners = new Set<Listener>();
  /** Every parameter's raw value as shown (the pedal's, or what is on its way to it). */
  values: Int16Array;
  private readonly paramListeners = new Map<number, Set<Listener>>();
  private readonly valueListeners = new Set<Listener>();
  private valuesVersion = 0;
  private meters: MeterSummary | null = null;
  private readonly meterListeners = new Set<Listener>();
  private diagView: { load: Load | null; dsp2: Dsp2 | null; table: boolean } | null = null;
  private readonly diagListeners = new Set<Listener>();
  private diagWanted = 0;
  private alarms: Alarms = NO_ALARMS;
  private readonly happen = new Happenings();
  private readonly since = new SinceConnect();
  /** The pedal's warnings word and conditions (Diag.warnings), and the build's deadline and
   * frame in cycles (Diag.limits), where the pedal has the diagnostics table. */
  private pedalWarn: { latched: number; now: number } | null = null;
  private tableLimits: { limPre: number; limFrame: number } | null = null;
  private wasBusy = false;
  /** The listening lease: until when (performance.now()) METERS is read as fast as it comes. */
  private listenUntil = 0;
  private wasListening = false;
  /** A setting changed and not stored yet, and when it is stored (SETTINGS_SAVE_MS after the last). */
  private settingsDirty = false;
  private settingsDueAt = 0;
  /** A poll of this connection has been read (the settings flag at the first is the pedal's own). */
  private lastCounterSeen = false;
  /** Work that holds the store back (a level match): the settings wait for it. */
  private holds = 0;
  settingsSaveMs = SETTINGS_SAVE_MS;
  /** While listening: the reads not yet shown, held together, and when the meters were last shown. */
  private heldWords: Record<string, number> | null = null;
  private metersShownAt = 0;
  private readonly readListeners = new Set<(r: MeterReadEvent) => void>();
  private readonly rotorListeners = new Set<(r: RotorReport) => void>();
  private nextWarn = 0;
  /** The worst before the amp in recent reads (ACCOUNT's pre_most is cleared when read). */
  private preMost: { at: number; v: number }[] = [];
  /** ACCOUNT's words as last read; merged into the meter words by name. */
  private accountWords: Record<string, number> = {};
  private nextAccount = 0;

  /** The tuner (tuner.ts), if this schema has one: read while a view shows it and it is on. */
  readonly tunerParams: TunerParams | null;
  private tuner: TunerReading = OFF_READING;
  private readonly tunerListeners = new Set<Listener>();
  private tunerWanted = 0;
  private nextTuner = 0;

  /** The looper (looper.ts), if this schema has one: read while a view shows it. `looperFound`
   * false: the pedal refused the request (bad_op), so it is not asked again on this connection. */
  readonly looperParams: LooperParams | null;
  private looper: { reading: LooperReading; at: number } | null = null;
  private readonly looperListeners = new Set<Listener>();
  private looperWanted = 0;
  private looperLive = 0;
  private nextLooper = 0;
  private looperFound: boolean | null = null;
  /** Commands for the looper (looper.cmd's raw values), sent in order ahead of anything else. */
  private readonly commands: number[] = [];
  private lastCommandAt = -Infinity;
  /** POLL's settings flag stands for nothing to store: it rose with a command (an action, not a
   * setting) or with a change of a setting that is not kept. */
  private flagIsCommand = false;
  /** POLL's settings flag as last read (the view may leave it out: shownFlags). */
  private settingsFlag = false;
  /** Since when POLL's kept_off has held (performance.now()), null while it is clear. */
  private keptOffAt: number | null = null;

  private pedal: Pedal | null = null;
  private diag: Diag | null = null;
  private gen = 0;
  private readonly pending = new Map<number, number>();
  private readonly lastSent = new Map<number, number>();
  private readonly gestures = new Set<number>();
  private wakeUp: (() => void) | null = null;
  private nextPoll = 0;
  private nextMeters = 0;
  private nextDiag = 0;
  private lastCounter = -1;
  private reloadWanted = false;
  /** The current slot's stored record is to be read again (stored on the pedal). */
  private storedWanted = false;
  /** Room responses read from the pedal, by their pair number (the same taps: the same number). */
  private readonly roomCache = new Map<number, { name: string; left: Float32Array; right: Float32Array }>();
  private jobId = 0;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly cabCache = new Map<string, Uint32Array>();
  private rawWanted: boolean | undefined;
  private worst: { at: number; cost: number; clip: number }[] = [];
  /** Raw panel events (knobs, switches) for whoever listens: the expression calibration. */
  private readonly rawListeners = new Set<(e: { kind: string; index: number; value: number }) => void>();

  constructor(schema: Schema) {
    this.schema = schema;
    this.values = Int16Array.from(schema.params, (p) => p.default);
    this.tunerParams = tunerOf(schema);
    this.looperParams = looperOf(schema);
  }

  // ------------------------------------------------------------ subscriptions (React)
  subscribe = (fn: Listener) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getView = () => this.view;
  private update(patch: Partial<SessionView>) {
    const next = { ...this.view, ...patch };
    if (next.emptyTarget !== null && (next.phase !== "connected" || next.preset !== this.view.preset ||
        next.presets?.[next.emptyTarget]?.state !== "empty")) {
      next.emptyTarget = null;
    }
    this.view = next;
    for (const fn of this.listeners) fn();
  }

  subscribeParam(index: number, fn: Listener) {
    let set = this.paramListeners.get(index);
    if (!set) this.paramListeners.set(index, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }
  subscribeValues = (fn: Listener) => {
    this.valueListeners.add(fn);
    return () => this.valueListeners.delete(fn);
  };
  getValuesVersion = () => this.valuesVersion;
  private changed(indices: Iterable<number> | "all") {
    this.valuesVersion++;
    if (indices === "all") {
      for (const set of this.paramListeners.values()) for (const fn of set) fn();
    } else {
      for (const i of indices) for (const fn of this.paramListeners.get(i) ?? []) fn();
    }
    for (const fn of this.valueListeners) fn();
  }

  subscribeMeters = (fn: Listener) => {
    this.meterListeners.add(fn);
    return () => this.meterListeners.delete(fn);
  };
  getMeters = () => this.meters;

  /** The diagnostics' table is read while somebody shows it. */
  subscribeDiag = (fn: Listener) => {
    this.diagListeners.add(fn);
    this.diagWanted++;
    this.nextDiag = 0;
    this.wake();
    return () => {
      this.diagListeners.delete(fn);
      this.diagWanted--;
    };
  };
  getDiag = () => this.diagView;
  /** Changes with the meters or the table (subscribe to both). */
  getAlarms = () => this.alarms;
  /** Late words, the amp DSP's lateness and comings, output clips: since the editor connected
   * (null where not known). */
  /** The pedal's warnings: all its bits as it keeps them, and its conditions as they stand;
   * null before the first read (or without the table). */
  getPedalWarnings = () => this.pedalWarn;
  /** The deadline before the amp and the frame in cycles, from the table (null: not known). */
  getTableLimits = () => this.tableLimits;

  getSinceConnect = () => ({
    late: this.since.get("late"),
    ampLate: this.since.get("ampLate"),
    lost: this.since.get("lost"),
    clips: this.since.clips,
  });

  /** The tuner's readings, TUNER_MS apart while somebody shows them and the tuner is on
   * (docs/notes/tuner.md 9 (c): nothing is asked while it is off). */
  subscribeTuner = (fn: Listener) => {
    this.tunerListeners.add(fn);
    this.tunerWanted++;
    this.nextTuner = 0;
    this.wake();
    return () => {
      this.tunerListeners.delete(fn);
      this.tunerWanted--;
    };
  };
  getTuner = () => this.tuner;

  private tunerOn() {
    const t = this.tunerParams;
    return !!t && this.values[t.on.index] !== 0;
  }

  private setTuner(r: TunerReading) {
    this.tuner = r;
    for (const fn of this.tunerListeners) fn();
  }

  /** The looper's readings while somebody shows them: LOOPER_MS apart while it is on and a view
   * shows it live (its page), LOOPER_OFF_MS apart otherwise (`slow`: a view that only needs to know
   * whether there is a loop, the settings in Setup). */
  subscribeLooper = (fn: Listener, slow = false) => {
    this.looperListeners.add(fn);
    this.looperWanted++;
    if (!slow) this.looperLive++;
    this.nextLooper = 0;
    this.wake();
    return () => {
      this.looperListeners.delete(fn);
      this.looperWanted--;
      if (!slow) this.looperLive--;
    };
  };
  /** The last reading and when it came (performance.now()); null before the first, or where the
   * pedal does not report the looper (`looperReported`). */
  getLooper = () => this.looper;
  /** Whether the pedal reports the looper's state: false for a schema without the request, or a
   * firmware that refused it. */
  get looperReported() {
    return !!this.looperParams?.request && this.looperFound !== false;
  }

  private setLooper(reading: LooperReading | null) {
    this.looper = reading && { reading, at: performance.now() };
    for (const fn of this.looperListeners) fn();
  }

  /** A command for the looper (looper.cmd): sent ahead of everything else, in order, each once
   * (Press and Release one after the other are both sent, as a footswitch's down and up). */
  looperCommand(c: LoopCommand) {
    const lp = this.looperParams;
    const raw = lp ? commandRaw(lp, c) : -1;
    if (!this.editable || raw < 0) return;
    this.commands.push(raw);
    this.wake();
  }

  /** How long POLL's kept_off has held (ms), null while it is clear (account.ts unlistedKept). */
  keptOffFor(now = performance.now()): number | null {
    return this.keptOffAt === null ? null : now - this.keptOffAt;
  }

  private trackAlarms(now: number) {
    const d = this.diagView?.dsp2 ?? null;
    const m = this.meters;
    const h = this.happen;
    const counts = { late: lateCount(m, d), ampLate: ampLateCount(d), lost: lostCount(m, d) };
    for (const [k, v] of Object.entries(counts) as [keyof typeof counts, number | null][]) {
      h.count(k, now, v);
      this.since.see(k, v);
    }
    h.count("brake", now, brakeCount(m));
    // the bits 0-11 from meter word 11 (ten times a second), the rest from the table's word:
    // each bit from one source only, so that a bit does not seem to rise between them
    if (m?.mainProgram) h.latched((m.warningBits & 0xfff) | ((this.pedalWarn?.latched ?? 0) & ~0xfff), now);
    const gone = ampGone(m, this.view.flags);
    // to the second, so that the same state read again is no change
    const sec = (x: Happened | null) => x && { ago: Math.floor(x.ago / 1000) * 1000, before: x.before };
    const next: Alarms = {
      late: h.now("late", now),
      ampLate: h.now("ampLate", now),
      lost: h.now("lost", now) || gone,
      brake: h.now("brake", now),
      guard: h.now("guard", now),
      wait: h.now("wait", now),
      was: {
        late: sec(h.was("late", now)),
        ampLate: sec(h.was("ampLate", now)),
        lost: gone ? null : sec(h.was("lost", now)),
        clip: sec(h.was("clip", now)),
        brake: sec(h.was("brake", now)),
        guard: sec(h.was("guard", now)),
        wait: sec(h.was("wait", now)),
      },
    };
    if (JSON.stringify(next) !== JSON.stringify(this.alarms)) this.alarms = next;
  }

  /** METERS read as fast as the link gives them for `ms` from now (a level measurement: renew it
   * as reads come); returns what ends it at once. Ends by itself when not renewed, and with the
   * connection. */
  listen(ms = LISTEN_LEASE_MS): () => void {
    this.listenUntil = Math.max(this.listenUntil, performance.now() + ms);
    this.wake();
    return () => {
      this.listenUntil = 0;
      this.wake();
    };
  }

  /** Whether METERS is being read as fast as it comes (a measurement listens). */
  get listening() {
    return this.listenUntil > performance.now();
  }

  /** Every read of METERS, with its time on the transport's clock. */
  onMeterRead(fn: (r: MeterReadEvent) => void) {
    this.readListeners.add(fn);
    return () => this.readListeners.delete(fn);
  }

  /** Every read of METERS as the rotary's picture follows it (rotors.ts): when it was asked and came (ms,
   * performance.now()), the pedal's frame count, the rotors (null where the pedal does not report them). */
  onRotors(fn: (r: RotorReport) => void) {
    this.rotorListeners.add(fn);
    return () => this.rotorListeners.delete(fn);
  }

  onRaw(fn: (e: { kind: string; index: number; value: number }) => void) {
    this.rawListeners.add(fn);
    return () => this.rawListeners.delete(fn);
  }

  get editable() {
    return this.view.phase === "connected" && this.view.ready;
  }

  /** Whether the chain's figures need the diagnostics table (PEEK): not where the pedal has
   * the request ACCOUNT. */
  get needsTable() {
    return !this.has("account");
  }

  get linkStats() {
    return this.pedal?.stats ?? null;
  }

  // ------------------------------------------------------------ connecting
  /** Talks to the pedal through `t`: who is there, the whole state, what is stored. */
  async connect(t: Transport) {
    await this.disconnect();
    const gen = ++this.gen;
    const p = new Pedal(t, this.schema);
    this.pedal = p;
    this.diag = new Diag(p);
    this.diagView = null;
    this.alarms = NO_ALARMS;
    this.happen.reset();
    this.since.reset();
    this.pedalWarn = null;
    this.tableLimits = null;
    this.nextWarn = 0;
    this.preMost = [];
    this.worst = [];
    this.accountWords = {};
    this.nextAccount = 0;
    this.looper = null;
    this.looperFound = null;
    this.nextLooper = 0;
    this.commands.length = 0;
    this.flagIsCommand = false;
    this.settingsFlag = false;
    this.keptOffAt = null;
    this.listenUntil = 0;
    this.heldWords = null;
    this.settingsDirty = false;
    this.lastCounterSeen = false;
    this.cabCache.clear();
    this.lastCounter = -1;
    t.onGone = (why) => {
      if (this.gen === gen) this.lose(friendly(why));
    };
    this.update({ ...EMPTY, phase: "connecting", message: "Asking who is there", transport: t.label });
    try {
      const { hello, versions, schemaMatches } = await p.connect();
      if (this.gen !== gen) return;
      this.update({ hello, versions });
      if (!schemaMatches) {
        this.update({
          phase: "mismatch",
          message:
            "This pedal runs a firmware this editor does not know, so its sound cannot be edited here. Presets, cabinets and amp models can still be listed and backed up.",
        });
      } else {
        this.update({ message: "Reading the pedal's state" });
        await this.readState(p);
        if (this.gen !== gen) return;
        this.update({ phase: "connected", message: "" });
      }
      this.loop(gen);
      // what is stored, behind the live traffic; and whether the pedal renames a record by a
      // request of its own (asked once a connection: one request that changes nothing)
      void this.refreshLibraries().then(() => this.guarded("Asking the pedal", (q) => q.probeRename()));
    } catch (e) {
      if (this.gen !== gen) return;
      const why = e instanceof Error ? e.message : String(e);
      await t.close();
      this.pedal = null;
      this.update({ phase: e instanceof LinkTimeout ? "lost" : "refused", message: friendly(why), versions: p.versionsSeen ?? null, dspSilent: p.silentSeen });
    }
  }

  async disconnect() {
    // a setting changed and not stored yet is stored before letting go (a firmware write, another pedal)
    if (this.settingsDirty && this.pedal && this.view.phase === "connected") {
      const p = this.pedal;
      this.settingsDirty = false;
      try {
        await this.saveSettings(p);
      } catch {
        // gone meanwhile: nothing to do
      }
    }
    this.gen++;
    this.listenUntil = 0;
    const p = this.pedal;
    this.pedal = null;
    this.wake();
    if (p) await p.t.close();
    this.pending.clear();
    this.gestures.clear();
    this.update({ ...EMPTY });
  }

  private lose(why: string) {
    this.gen++;
    this.listenUntil = 0;
    const p = this.pedal;
    this.pedal = null;
    this.pending.clear();
    this.wake();
    void p?.t.close();
    this.update({ phase: "lost", message: why, ready: false, jobs: [] });
  }

  private async readState(p: Pedal) {
    const values = await p.state(true);
    const name = await p.name();
    const st = await p.poll();
    this.values.set(values);
    for (const [i, raw] of this.pending) this.values[i] = raw; // what is on its way stays shown
    this.lastCounter = st.counter;
    this.changed("all");
    this.settingsFlag = st.flags.has("settings");
    this.update({ ready: true, presetName: name, preset: st.preset, flags: this.shownFlags(st.flags) });
    await this.readStored(p, st.preset);
  }

  /** The current preset's stored record, to show what on screen differs from it; and whether
   * the current slot is empty (the pedal landed there: nothing is stored to differ from). The
   * slot's line in the presets' list is brought up to date on the way (a SAVE on the pedal). */
  private async readStored(p: Pedal, k: number) {
    let stored: PresetRecord | null = null;
    let empty = false;
    try {
      const [entry] = await p.list(k, 1);
      empty = entry.state === "empty";
      const presets = this.view.presets;
      if (presets && (presets[k]?.state !== entry.state || presets[k]?.name !== entry.name)) {
        this.update({ presets: presets.map((x, i) => (i === k ? entry : x)) });
      }
      if (entry.state === "ok") {
        const words = await p.blobRead(k);
        const rec = words ? parseRecord(this.schema, words) : undefined;
        stored = rec && rec.kind === "preset" ? rec : null;
      }
    } catch (e) {
      if (e instanceof LinkTimeout) throw e;
    }
    this.update({ stored, currentEmpty: empty });
  }

  // ------------------------------------------------------------ the live loop
  private wake() {
    const w = this.wakeUp;
    this.wakeUp = null;
    w?.();
  }

  private sleep(ms: number) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.wakeUp = null;
        resolve();
      }, ms);
      this.wakeUp = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  private async loop(gen: number) {
    while (this.gen === gen && this.pedal) {
      const p = this.pedal;
      const now = performance.now();
      // a transfer has the line: the background reads step back (BUSY_POLL_MS), and come back at once after it
      const listening = this.listenUntil > now;
      const busy = this.view.jobs.length > 0 || listening;
      if (!busy && this.wasBusy) this.nextPoll = this.nextMeters = now;
      this.wasBusy = busy;
      // a measurement listens: the meters back to back (the lease renewed on each read)
      if (listening) this.nextMeters = Math.min(this.nextMeters, now);
      else if (this.wasListening) this.nextMeters = now;
      this.wasListening = listening;
      try {
        // the looper's commands first, in order: a press and its release keep their timing
        const lp = this.looperParams;
        if (this.commands.length && lp && this.view.phase === "connected") {
          const raw = this.commands.shift()!;
          this.lastCommandAt = performance.now();
          await p.set(lp.cmd.index, raw);
          // its effect read back soon (the pedal's slow work looks every 2 ms)
          this.nextLooper = Math.min(this.nextLooper, performance.now() + 30);
          continue;
        }
        const idx = this.nextPending(now);
        if (idx !== undefined) {
          await this.sendSet(p, idx);
          continue;
        }
        if (this.reloadWanted && this.view.phase === "connected") {
          this.reloadWanted = false;
          this.storedWanted = false;
          await this.readState(p);
          continue;
        }
        if (this.storedWanted && this.view.phase === "connected") {
          this.storedWanted = false;
          await this.readStored(p, this.view.preset);
          continue;
        }
        // the settings save themselves, after the last change, when nothing else holds the link
        const saving = this.settingsDirty && this.view.phase === "connected" && this.view.ready && !busy && this.holds === 0;
        if (saving && now >= this.settingsDueAt) {
          this.settingsDirty = false;
          await this.saveSettings(p);
          continue;
        }
        if (now >= this.nextPoll) {
          this.nextPoll = now + (busy ? BUSY_POLL_MS : POLL_MS);
          await this.doPoll(p);
          continue;
        }
        // (a pedal of another schema is asked nothing of this one's newer requests)
        const accounting = !busy && this.has("account") && this.view.phase === "connected";
        if (accounting && now >= this.nextAccount) {
          this.nextAccount = now + ACCOUNT_MS;
          await this.readAccount(p, now);
          continue;
        }
        // the pedal's warnings word, once a second (and the build's limits, once)
        const warning = !busy && this.view.phase === "connected" && !!this.meters?.mainProgram && !!this.diag;
        if (warning && now >= this.nextWarn) {
          this.nextWarn = now + WARN_MS;
          this.tableLimits ??= await this.diag!.limits();
          this.pedalWarn = await this.diag!.warnings();
          this.trackAlarms(now);
          for (const fn of this.meterListeners) fn();
          continue;
        }
        const tuning = this.tunerWanted > 0 && this.tunerOn() && this.view.phase === "connected";
        if (this.tunerWanted > 0 && !tuning && this.tuner.state !== 0) this.setTuner(OFF_READING);
        if (tuning && this.tunerParams?.by === "request" && now >= this.nextTuner) {
          this.nextTuner = now + TUNER_MS;
          const r = await p.tuner();
          if (this.tunerOn()) this.setTuner(decodeTuner(r.word, r.hz));
          continue;
        }
        const looping = this.looperWanted > 0 && this.looperReported && this.view.phase === "connected";
        if (looping && lp) {
          const live = this.values[lp.on.index] !== 0 && this.looperLive > 0;
          // switched on (here or on the pedal): read at once, not when the slow pace comes round
          if (live && !busy && this.nextLooper - now > LOOPER_MS) this.nextLooper = now;
          if (now >= this.nextLooper) {
            this.nextLooper = now + (busy ? BUSY_LOOPER_MS : live ? LOOPER_MS : LOOPER_OFF_MS);
            try {
              const r = await p.looper();
              this.setLooper(decodeLooper(r.state, r.position));
            } catch (e) {
              if (!(e instanceof Refused) || e.statusName !== "bad_op") throw e;
              // a firmware without the request: an older pedal is not asked again
              this.looperFound = false;
              this.setLooper(null);
            }
            continue;
          }
        }
        if (now >= this.nextMeters) {
          this.nextMeters = now + (listening ? 0 : busy ? BUSY_METER_MS : METER_MS);
          const sent = performance.now();
          let words = await p.meters();
          if (this.rotorListeners.size) {
            const r: RotorReport = { sent, got: performance.now(), frames: words.frames ?? null, rotors: decodeRotors(words.clip ?? 0) };
            for (const fn of this.rotorListeners) fn(r);
          }
          if (this.readListeners.size) {
            const at = p.t.now();
            const r: MeterReadEvent = { t: at, outL: words.out_l ?? 0, outR: words.out_r ?? 0, inLo: words.in_lo ?? 0, inHi: words.in_hi ?? 0, clip: words.clip ?? 0 };
            for (const fn of this.readListeners) fn(r);
          }
          // while a measurement listens, the meters on screen keep their pace: the reads between
          // held together (their peaks' most), shown every METER_MS
          if (this.heldWords) words = heldTogether(this.heldWords, words);
          this.heldWords = null;
          if (listening && now - this.metersShownAt < METER_MS) {
            this.heldWords = words;
            await nextTurn();
            continue;
          }
          this.metersShownAt = now;
          const m = summarize(words);
          // what is cleared when read is held here: the worst stays at its most until it is
          // cleared (clearWorst) or the pedal is connected anew (the user, 2026-12-04: a worst
          // that fell back after two seconds "doesn't stay at max")
          this.worst.push({ at: now, cost: m.costMax, clip: m.clipBits });
          const top = Math.max(...this.worst.map((x) => x.cost));
          this.worst = [{ at: now, cost: top, clip: m.clipBits }];
          m.costMax = top;
          m.words = { ...m.words, ...this.accountWords };
          if (m.clipBits & 8) {
            this.happen.event("clip", now);
            this.since.clips++;
          }
          this.meters = m;
          this.trackAlarms(now);
          for (const fn of this.meterListeners) fn();
          // a pedal with the tuner's meter word and no TUNER request: the meters carry it
          if (this.tunerParams?.by === "meter" && this.tunerWanted > 0 && this.tunerOn()) this.setTuner(decodeTuner(m.words.tuner ?? 0));
          if (listening) await nextTurn();
          continue;
        }
        const diagnosing = !busy && this.diagWanted > 0 && !!this.diag;
        if (diagnosing && now >= this.nextDiag && this.diag) {
          this.nextDiag = now + DIAG_MS;
          const table = !!(await this.diag.table());
          const load = table ? await this.diag.load(this.meters) : null;
          const dsp2 = table ? await this.diag.dsp2() : null;
          this.diagView = { load, dsp2, table };
          this.trackAlarms(now);
          for (const fn of this.diagListeners) fn();
          continue;
        }
        const due = Math.min(
          this.nextPoll,
          this.nextMeters,
          accounting ? this.nextAccount : Infinity,
          warning ? this.nextWarn : Infinity,
          diagnosing ? this.nextDiag : Infinity,
          tuning && this.tunerParams?.by === "request" ? this.nextTuner : Infinity,
          looping ? this.nextLooper : Infinity,
          saving ? this.settingsDueAt : Infinity,
          this.pendingDue()
        );
        await this.sleep(Math.max(1, due - performance.now()));
      } catch (e) {
        if (this.gen !== gen) return;
        if (e instanceof LinkTimeout) {
          this.lose(friendly("The pedal stopped answering (no reply after 4 tries)."));
          return;
        }
        this.notify("error", e instanceof Error ? e.message : String(e));
        await this.sleep(200);
      }
    }
  }

  /** The load account's words (ACCOUNT): its worst before the amp held a while (it is cleared
   * when read), merged into the meter words, the alarms looked at again. */
  private async readAccount(p: Pedal, now: number) {
    const w = await p.account();
    const most = w[ACCOUNT_WORDS.preMost];
    if (most !== undefined) {
      this.preMost.push({ at: now, v: most });
      const top = Math.max(...this.preMost.map((x) => x.v));
      this.preMost = [{ at: now, v: top }];       // (held until cleared, as the frame's worst)
      w[ACCOUNT_WORDS.preMost] = top;
    }
    this.accountWords = w;
    if (this.meters) this.meters = { ...this.meters, words: { ...this.meters.words, ...w } };
    this.trackAlarms(now);
    for (const fn of this.meterListeners) fn();
  }

  private nextPending(now: number): number | undefined {
    let best: number | undefined;
    let bestAt = Infinity;
    for (const i of this.pending.keys()) {
      const at = (this.lastSent.get(i) ?? -Infinity) + SET_GAP_MS;
      if (at <= now && at < bestAt) {
        best = i;
        bestAt = at;
      }
    }
    return best;
  }

  private pendingDue() {
    let due = Infinity;
    for (const i of this.pending.keys()) due = Math.min(due, (this.lastSent.get(i) ?? 0) + SET_GAP_MS);
    return due;
  }

  private async sendSet(p: Pedal, index: number) {
    const raw = this.pending.get(index)!;
    this.pending.delete(index);
    this.lastSent.set(index, performance.now());
    const now = await p.set(index, raw);
    // the pedal holds a value to its range: show what it has, unless a newer one is on its way
    if (!this.pending.has(index) && now !== this.values[index]) {
      this.values[index] = now;
      this.changed([index]);
    }
  }

  private async doPoll(p: Pedal) {
    const st: Poll = await p.poll(this.rawWanted);
    this.rawWanted = undefined;
    const touched: number[] = [];
    let counted = 0;
    let presetChanged = false;
    let settingEvents = 0;
    let keptEvents = 0;
    for (const ev of st.events) {
      if (ev.kind === "param") {
        counted++;
        const i = ev.index;
        // a setting changed on the pedal (a knob, a footswitch, a gesture): saved as the editor's are
        if (i >= this.schema.nPreset && i < this.values.length) {
          settingEvents++;
          if (!NOT_KEPT_SETTINGS.includes(this.schema.params[i].key)) keptEvents++;
          this.markSettings(i);
        }
        if (i < this.values.length && !this.pending.has(i) && !this.gestures.has(i)) {
          this.values[i] = ev.value;
          touched.push(i);
        }
      } else if (ev.kind === "preset") {
        counted++;
        presetChanged = true;
      } else {
        for (const fn of this.rawListeners) fn(ev);
      }
    }
    if (touched.length) this.changed(touched);
    const moved = this.lastCounter < 0 ? 0 : (st.counter - this.lastCounter) & 0xffff;
    this.lastCounter = st.counter;
    if (presetChanged || st.flags.has("overflow") || moved > counted) {
      this.reloadWanted = true;
    }
    const v = this.view;
    // stored on the pedal (SAVE: `edited` went, or another slot is the current one without a
    // preset event): what the current slot holds is read again
    if (!presetChanged && (v.preset !== st.preset || (v.flags.has("edited") && !st.flags.has("edited")))) {
      this.storedWanted = true;
    }
    // the settings flag raised by a looper command, or by a setting that is not kept, stands for
    // nothing to store (the firmware marks every setting but tuner.on): not shown, nothing stored
    const flag = st.flags.has("settings");
    const rose = flag && !this.settingsFlag;
    this.settingsFlag = flag;
    if (!flag || keptEvents) this.flagIsCommand = false;
    else if (rose && (settingEvents > 0 || performance.now() - this.lastCommandAt < COMMAND_FLAG_MS)) this.flagIsCommand = true;
    // the pedal says its settings are not stored, and no event said which: saved too (the cause
    // unknown; not at the first poll of a connection, whatever the pedal held before)
    if (rose && !settingEvents && !this.flagIsCommand && this.lastCounterSeen) this.markSettings(-1);
    this.lastCounterSeen = true;
    if (st.flags.has("kept_off")) this.keptOffAt ??= performance.now();
    else this.keptOffAt = null;
    const flags = this.shownFlags(st.flags);
    const same =
      v.preset === st.preset && v.flags.size === flags.size && [...flags].every((f) => v.flags.has(f));
    if (!same || presetChanged) {
      this.update({ preset: st.preset, flags, emptyTarget: presetChanged ? null : v.emptyTarget });
    }
    if (lateNow(st.flags)) this.happen.event("late", performance.now());
  }

  /** POLL's flags as the pane shows them: the settings flag left out while it stands for nothing
   * to store (doPoll). */
  private shownFlags(flags: ReadonlySet<string>): ReadonlySet<string> {
    return this.flagIsCommand && flags.has("settings") ? new Set([...flags].filter((f) => f !== "settings")) : flags;
  }

  // ------------------------------------------------------------ values
  /** A value set on screen: shown at once, sent at the link's pace. */
  setParam(index: number, raw: number) {
    if (!this.editable) return;
    const p = this.schema.params[index];
    const r = Math.min(p.max, Math.max(p.min, Math.round(raw)));
    if (this.values[index] === r && !this.pending.has(index)) return;
    this.values[index] = r;
    this.pending.set(index, r);
    this.changed([index]);
    if (index >= this.schema.nPreset) this.markSettings(index);
    this.wake();
  }

  /** A setting changed (index; -1: the pedal says so, not which): the settings are stored
   * SETTINGS_SAVE_MS after the last such change. One the firmware does not keep stores nothing. */
  private markSettings(index: number) {
    if (index >= 0 && NOT_KEPT_SETTINGS.includes(this.schema.params[index]?.key ?? "")) return;
    this.settingsDirty = true;
    this.settingsDueAt = performance.now() + this.settingsSaveMs;
    if (this.view.settingsSave !== "waiting") this.update({ settingsSave: "waiting" });
    this.wake();
  }

  /** Holds the settings' own store back while work runs that must have the link to itself (a
   * level match); returns the release. */
  holdSettings(): () => void {
    this.holds++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds--;
      this.wake();
    };
  }

  /** Stores the settings as they are (the values on their way first). With "Start on: Last used",
   * the preset the pedal remembered in its stored settings is kept: it is set in use first (the
   * pedal writes it into the stored settings alone, so the settings in use still have the older). */
  private async saveSettings(p: Pedal) {
    this.update({ settingsSave: "saving" });
    try {
      await this.flush(p);
      await this.keepRemembered(p);
      await p.store("settings");
      this.update({ settingsStored: "ok", settingsSave: this.settingsDirty ? "waiting" : "saved" });
    } catch (e) {
      if (e instanceof LinkTimeout) throw e;
      this.update({ settingsSave: "failed" });
      this.notify("error", `The settings could not be saved on the pedal: ${e instanceof Refused ? refusedText(e.statusName) : e instanceof Error ? e.message : String(e)}`);
    }
  }

  private async keepRemembered(p: Pedal) {
    const st = startOf(this.schema);
    if (!st || this.values[st.last.index] !== st.lastUsed) return;
    const words = await p.blobRead("settings");
    const rec = words ? parseRecord(this.schema, words) : undefined;
    const kept = rec?.kind === "settings" ? rec.values.get(st.start.id16 & 0xffff) : undefined;
    if (kept === undefined || kept === this.values[st.start.index]) return;
    this.values[st.start.index] = await p.set(st.start.index, kept);
    this.changed([st.start.index]);
  }

  /** While a control is held, what the pedal reports for it does not move it. */
  beginGesture(index: number) {
    this.gestures.add(index);
  }
  endGesture(index: number) {
    this.gestures.delete(index);
  }

  /** Asks for the raw panel events (knobs, switches) from the next POLL on, or no longer. */
  wantRawEvents(on: boolean) {
    this.rawWanted = on;
  }

  // ------------------------------------------------------------ messages and jobs
  notify(kind: Notice["kind"], text: string) {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.update({ notice: { kind, text, at: Date.now() } });
    this.noticeTimer = setTimeout(() => this.update({ notice: null }), kind === "error" ? 9000 : 5000);
  }

  dismissNotice() {
    this.update({ notice: null });
  }

  /**
   * Work that takes a while (an upload, a backup), with its progress. `estimateMs`: what it
   * should take by the link's numbers, shown until the work has measured itself.
   */
  async job<T>(
    label: string,
    estimateMs: number | null,
    fn: (progress: (done: number, total: number, detail?: string) => void, p: Pedal) => Promise<T>
  ): Promise<T> {
    const p = this.pedal;
    if (!p) throw new ProtocolError("The pedal is not connected.");
    const id = ++this.jobId;
    const startedAt = performance.now();
    const put = (j: Partial<Job>) =>
      this.update({ jobs: this.view.jobs.map((x) => (x.id === id ? { ...x, ...j } : x)) });
    this.update({
      jobs: [...this.view.jobs, { id, label, detail: "", done: 0, total: 1, startedAt, leftMs: estimateMs }],
    });
    let lastPut = 0;
    // the link's pace while the work runs, shown under the bar: every request on the wire in that time
    // (the work's own and the few background reads), so that a slow transfer says where the time goes
    const req0 = p.stats.requests;
    const rep0 = p.stats.repeats;
    const pace = (spent: number) => {
      const n = p.stats.requests - req0;
      const again = p.stats.repeats - rep0;
      return n < 20 ? "" : `${(spent / n).toFixed(1)} ms a request${again ? `, ${again} sent again` : ""}`;
    };
    try {
      return await fn((done, total, detail) => {
        const now = performance.now();
        if (now - lastPut < 60 && done < total) return; // a frame or so apart is plenty
        lastPut = now;
        const spent = now - startedAt;
        const share = total ? done / total : 0;
        const measured = share > 0.04 && spent > 250 ? (spent / share) * (1 - share) : null;
        const fromEstimate = estimateMs !== null ? Math.max(0, estimateMs - spent) : null;
        const speed = pace(spent);
        put({ done, total, detail: [detail, speed].filter(Boolean).join(" · "), leftMs: measured ?? fromEstimate });
      }, p);
    } finally {
      // (for whoever looks into a slow transfer: the whole of it, in the browser's console)
      const spent = performance.now() - startedAt;
      console.info(`[amplifire] ${label}: ${(spent / 1000).toFixed(1)} s, ${p.stats.requests - req0} requests, ${pace(spent) || "too few to say"}`);
      this.update({ jobs: this.view.jobs.filter((x) => x.id !== id) });
    }
  }

  private async guarded<T>(what: string, fn: (p: Pedal) => Promise<T>): Promise<T | undefined> {
    const p = this.pedal;
    if (!p) {
      this.notify("error", "The pedal is not connected.");
      return undefined;
    }
    try {
      return await fn(p);
    } catch (e) {
      if (e instanceof LinkTimeout) {
        this.lose(friendly("The pedal stopped answering (no reply after 4 tries)."));
      } else if (e instanceof Refused) {
        this.notify("error", `${what}: ${refusedText(e.statusName)}`);
      } else {
        this.notify("error", `${what}: ${e instanceof Error ? e.message : String(e)}`);
      }
      return undefined;
    }
  }

  // ------------------------------------------------------------ presets
  async refreshLibraries() {
    await this.guarded("Reading what is stored", async (p) => {
      const presets = await p.list();
      this.update({ presets });
      const cabs = await p.bigList("cab");
      this.update({ cabs });
      const nams = await p.bigList("nam");
      this.update({ nams });
      if (hasRoomStore(this.schema)) this.update({ rooms: await p.roomList(nams) });
      this.update({ settingsStored: await p.settingsState() });
      this.update({ flash: await p.flash() });
    });
  }

  async refreshPresets() {
    await this.guarded("Reading the presets", async (p) => this.update({ presets: await p.list() }));
  }

  async refreshBank(bank: Bank) {
    await this.guarded("Reading the slots", async (p) => {
      const list = await p.bigList(bank);
      this.update(bank === "cab" ? { cabs: list } : { nams: list });
      // the Room IR's places are model slots
      if (bank === "nam" && hasRoomStore(this.schema)) this.update({ rooms: await p.roomList(list) });
    });
  }

  async refreshFlash() {
    await this.guarded("Reading the store's state", async (p) => this.update({ flash: await p.flash() }));
  }

  /** Library selection, distinct from LOAD used by level matching and staging. */
  async selectPreset(k: number) {
    if (!this.editable || this.view.presetBusy) return;
    const slot = this.view.presets?.[k];
    if (slot?.state === "empty") {
      if (this.view.emptyTarget !== k) this.update({ emptyTarget: k });
      return;
    }
    if (slot?.state !== "ok") {
      this.notify("error", `Preset ${k + 1} cannot be loaded.`);
      return;
    }
    this.update({ presetBusy: true });
    try {
      await this.loadPreset(k);
    } finally {
      this.update({ presetBusy: false });
    }
  }

  /** Preset k becomes the current state (what is on screen is replaced). */
  async loadPreset(k: number | "staging") {
    await this.guarded(k === "staging" ? "Trying the preset" : `Loading preset ${Number(k) + 1}`, async (p) => {
      this.pending.clear();
      await p.load(k);
      this.update({ emptyTarget: null });
      await this.readState(p);
    });
  }

  /** The current values (and name) become preset k. */
  async storePreset(k: number, name?: string) {
    const expectEmpty = this.view.presets?.[k]?.state === "empty";
    const ok = await this.guarded(`Storing preset ${k + 1}`, async (p) => {
      await this.flush(p);
      if (expectEmpty) {
        const [entry] = await p.list(k, 1);
        if (entry.state !== "empty") {
          this.update({ presets: this.view.presets!.map((slot, i) => i === k ? entry : slot) });
          throw new ProtocolError(`Slot ${k + 1} is no longer empty. Nothing was stored.`);
        }
      }
      if (name !== undefined) {
        await p.setName(name);
        this.update({ presetName: name.padEnd(this.schema.sizes.name_len).slice(0, this.schema.sizes.name_len) });
      }
      await p.store(k);
      await this.readStored(p, k);
      this.update({ preset: k, emptyTarget: null });
      return true;
    });
    if (ok) {
      this.notify("info", `Stored as preset ${k + 1}.`);
      await this.refreshPresets();
    }
  }

  /** The current preset's name (shown at once; stored when the preset is stored). */
  async renameCurrent(name: string) {
    await this.guarded("Renaming", async (p) => {
      await p.setName(name);
      this.update({ presetName: await p.name() });
    });
  }

  /** A stored preset gets another name: its record is read, renamed and written back whole. */
  async renameStored(k: number, name: string) {
    const ok = await this.guarded(`Renaming preset ${k + 1}`, async (p) => {
      const words = await p.blobRead(k);
      const rec = words && parseRecord(this.schema, words);
      if (!rec) throw new ProtocolError("this slot holds no preset this firmware can read");
      await p.blobWrite(buildRecord(this.schema, { ...rec, name }), k);
      return true;
    });
    if (ok) await this.refreshPresets();
  }

  /** Preset `from`'s record copied whole into slot `to`. */
  async copyPreset(from: number, to: number) {
    const ok = await this.guarded(`Copying preset ${from + 1} to ${to + 1}`, async (p) => {
      const words = await p.blobRead(from);
      if (!words) throw new ProtocolError("there is no preset in that slot");
      await p.blobWrite(words, to);
      return true;
    });
    if (ok) {
      this.notify("info", `Preset ${from + 1} copied to slot ${to + 1}.`);
      await this.refreshPresets();
    }
  }

  async erasePreset(k: number) {
    const ok = await this.guarded(`Erasing preset ${k + 1}`, async (p) => {
      await p.erase(k);
      return true;
    });
    if (ok) await this.refreshPresets();
  }

  /** The settings as they are now become the stored settings. */
  async storeSettings() {
    const ok = await this.guarded("Storing the settings", async (p) => {
      this.settingsDirty = false;
      await this.flush(p);
      await this.keepRemembered(p);
      await p.store("settings");
      this.update({ settingsSave: "saved" });
      return true;
    });
    if (ok) {
      this.notify("info", "Settings stored.");
      this.update({ settingsStored: "ok" });
    }
  }

  /** The stored settings become the current ones again. */
  async revertSettings() {
    this.settingsDirty = false;
    await this.guarded("Loading the stored settings", async (p) => {
      this.pending.clear();
      await p.load("settings");
      await this.readState(p);
    });
  }

  /** Values still on their way are sent before something that stores them. */
  private async flush(p: Pedal) {
    for (const [i, raw] of [...this.pending]) {
      this.pending.delete(i);
      await p.set(i, raw);
    }
  }

  // ------------------------------------------------------------ cabinets and models
  /** A cabinet slot's record (cached by slot and name), or null if it holds none. */
  async readCab(slot: number, name: string): Promise<Uint32Array | null> {
    const key = `${slot}:${name}`;
    const hit = this.cabCache.get(key);
    if (hit) return hit;
    const body = await this.guarded("Reading the cabinet", async (p) => {
      const rec = await p.bigGet("cab", slot);
      return rec ? rec.body : null;
    });
    if (body) this.cabCache.set(key, body);
    return body ?? null;
  }

  /** The first words of a model slot: what kind of model it is and its levels. */
  async readNamHead(slot: number): Promise<Uint32Array | null> {
    const words = await this.guarded("Reading the model's header", async (p) => {
      const head = this.schema.proto.bank.header;
      return p.bigWords("nam", slot, 0, head + 14);
    });
    if (!words || words[0] !== this.schema.proto.bank.magic_nam >>> 0) return null;
    return words.subarray(this.schema.proto.bank.header);
  }

  /** A cabinet or a model into a slot. `overRoom`: the person said a room response's side in
   * that model slot may go (the client refuses it otherwise). */
  async uploadBig(bank: Bank, slot: number, name: string, body: ArrayLike<number>, opts: { overRoom?: boolean } = {}) {
    const words = this.schema.proto.bank.header + body.length + 2;
    const pieces = Math.ceil(words / 14) + 1;
    const what = bank === "cab" ? "cabinet" : "amp model";
    const ok = await this.guarded(`Uploading the ${what}`, (p) =>
      this.job(`Uploading ${what} "${name.trim()}" to slot ${slot + 1}`, pieces * PIECE_MS + 60, async (progress) => {
        const each = (d: number, t: number) => progress(d, t, `${d} of ${t} words`);
        if (bank === "cab") await p.cabPut(slot, name, body, each);
        else await p.namPut(slot, name, body, each, opts);
        return true;
      })
    );
    if (ok) {
      this.notify("info", `The ${what} "${name.trim()}" is in slot ${slot + 1}.`);
      for (const k of [...this.cabCache.keys()]) if (k.startsWith(`${slot}:`) && bank === "cab") this.cabCache.delete(k);
      await this.refreshBank(bank);
    }
    return !!ok;
  }

  async eraseBig(bank: Bank, slot: number) {
    const ok = await this.guarded("Erasing the slot", async (p) => {
      await p.bigErase(bank, slot);
      return true;
    });
    if (ok) await this.refreshBank(bank);
  }

  async uploadCab(slot: number, cab: Cab, replaceRight = false) {
    const records = cabRecords(cab);
    if (records.length === 1) return this.uploadBig("cab", slot, cab.name, records[0]);
    const ok = await this.guarded("Uploading the stereo cabinet", p =>
      this.job(`Uploading cabinet "${cab.name}" to slots ${slot + 1}–${slot + 2}`, 2 * 77 * PIECE_MS, async progress => {
        await p.cabPutPair(slot, cab.name, records[0], records[1], (d, t) => progress(d, t), replaceRight);
        return true;
      }));
    // A failed transfer can still have changed the right slot.
    this.cabCache.clear();
    await this.refreshBank("cab");
    return !!ok;
  }

  async exportCab(slot: number): Promise<Cab | null> {
    return await this.guarded("Reading the cabinet", async p => {
      const rec = await p.bigGet("cab", slot);
      if (!rec) return null;
      if ((rec.body[2] & 12) !== 4) return cabFromRecordBody(rec.body);
      const right = slot + 1 < this.schema.sizes.cabs ? await p.bigGet("cab", slot + 1) : null;
      if (!right) throw new Error("The stereo cabinet is missing its right channel.");
      return joinCabRecords(rec.body, right.body);
    }) ?? null;
  }

  // ------------------------------------------------------------ the Room IR's responses
  /** A response (its two sides' words, room.ts sideWords) into place r. `replace`: the person
   * said what the place's slots hold (an amp model, an unreadable record) may go; without it
   * the client refuses such a place with nothing sent. */
  async uploadRoom(r: number, name: string, left: ArrayLike<number>, right: ArrayLike<number>, replace = false) {
    const words = 2 * (this.schema.proto.bank.header + SIDE_WORDS + 2);
    const pieces = Math.ceil(words / 14) + 2;
    const ok = await this.guarded("Uploading the room IR", (p) =>
      this.job(`Uploading room IR "${name.trim()}" to place ${r + 1}`, pieces * PIECE_MS + 120, async (progress) => {
        await p.roomPut(r, name, left, right, (d, t) => progress(d, t, `${d} of ${t} words, ${d * 2 > t ? "right" : "left"} side`), { replace });
        return true;
      })
    );
    if (ok) {
      this.notify("info", `The room IR "${name.trim()}" is in place ${r + 1}.`);
      await this.refreshBank("nam");
    }
    return !!ok;
  }

  /** Both sides of place r erased (a model in one of its slots stays). */
  async eraseRoom(r: number) {
    const ok = await this.guarded(`Erasing room IR ${r + 1}`, async (p) => {
      await p.roomErase(r);
      return true;
    });
    if (ok) await this.refreshBank("nam");
  }

  /** About how long reading a whole response takes on the link, ms: its two records, 14 words a
   * request (some 50 s: reads are the slow way on this link). */
  roomReadMs() {
    return 2 * Math.ceil((this.schema.proto.bank.header + SIDE_WORDS + 2) / 14) * READ_PIECE_MS;
  }

  /** A response read from the pedal, both sides (about 2 x 9 s on the link; kept by its pair
   * number, so each response is read once a visit). Null when the place is not whole. Only on
   * the owner's request (roomSummary.ts). The link goes on meanwhile: every request of the read
   * is one in the queue, so values set, POLL and the meters go between two of them. */
  async readRoom(r: number, pair: number): Promise<{ name: string; left: Float32Array; right: Float32Array } | null> {
    const hit = this.roomCache.get(pair);
    if (hit) return hit;
    const got = await this.guarded(`Reading room IR ${r + 1}`, (p) =>
      this.job(`Reading room IR ${r + 1} from the pedal`, null, async (progress) => {
        const total = 2 * (this.schema.proto.bank.header + SIDE_WORDS + 2);
        const left = await p.roomSide(r, 0, (d) => progress(d, total, "left side"));
        const right = await p.roomSide(r, 1, (d) => progress(total / 2 + d, total, "right side"));
        if (!left || !right || left.body[2] !== pair || right.body[2] !== pair) return null;
        return { name: left.name.trim(), left: sideTaps(left.body), right: sideTaps(right.body) };
      })
    );
    if (got) this.roomCache.set(pair, got);
    return got ?? null;
  }

  /** The summary words stored with the response in place r (roomSummary.ts), decoded: two short
   * reads (about a quarter of a second). Null where the sides carry none, or one of a format this
   * editor does not read, or are not this response's. */
  async readRoomSummary(r: number, pair: number): Promise<RoomSummary | null> {
    const got = await this.guarded(`Reading room IR ${r + 1}'s summary`, async (p) => {
      if (this.view.rooms?.[r]?.pairs[0] !== pair) return null;
      return decodeSummary(await p.roomSummaryWords(r, 0), await p.roomSummaryWords(r, 1));
    });
    return got ?? null;
  }

  /** About how long reading a response's summary words takes, ms. */
  roomSummaryMs() {
    return 2 * (Math.ceil(SUM_WORDS / 14) + 1) * READ_PIECE_MS;
  }

  /** Whether a large record is renamed at once (the pedal has the request) or rewritten. */
  get renamesAtOnce() {
    return !!this.pedal?.canRename();
  }

  /** Another name for a cabinet or a model (or a Room side, and its other side with it): one
   * request where the pedal has it, else the record read and written again. Presets that name
   * it by its old name find it by its slot until each is stored again (POLL's cab_missing /
   * nam_missing once one of them is loaded). */
  async renameBig(bank: Bank, slot: number, name: string, what = bank === "cab" ? `cabinet ${slot + 1}` : `amp model ${slot + 1}`) {
    const old = (bank === "cab" ? this.view.cabs : this.view.nams)?.[slot]?.name;
    const ok = await this.guarded(`Renaming ${what}`, (p) =>
      this.job(`Renaming ${what} to "${name.trim()}"`, null, async (progress) => {
        await p.rename(bank, slot, name, (d, t) => progress(d, t));
        return true;
      })
    );
    if (!ok) return;
    // the same cabinet under its new name: what was read of it stays
    const hit = old !== undefined ? this.cabCache.get(`${slot}:${old}`) : undefined;
    if (bank === "cab" && hit) {
      this.cabCache.delete(`${slot}:${old}`);
      this.cabCache.set(`${slot}:${name.slice(0, this.schema.sizes.bank_name_len).padEnd(this.schema.sizes.bank_name_len)}`, hit);
    }
    await this.refreshBank(bank);
  }

  /** Another name for the response in place r (both sides: one request where the pedal has it,
   * else both read and written again, about 35 s on the link). */
  async renameRoom(r: number, name: string) {
    await this.renameBig("nam", roomSlots(this.schema, r)[0], name, `room IR ${r + 1}`);
  }

  /** A slot's record whole (to save it as a file). */
  async readBig(bank: Bank, slot: number) {
    return this.guarded("Reading the slot", (p) =>
      this.job(`Reading slot ${slot + 1}`, null, async (progress) => {
        const words = await p.bigRead(bank, slot, false, (d, t) => progress(d, t));
        return words ? parseBig(this.schema, words) ?? null : null;
      })
    );
  }

  // ------------------------------------------------------------ everything
  async backupAll(): Promise<BackupFile | undefined> {
    return this.guarded("Backing up", (p) =>
      this.job("Backing up everything stored", null, (progress) =>
        backup(p, (what, done, total) => progress(done, total, what))
      )
    );
  }

  async restoreAll(data: BackupFile) {
    const refused = await this.guarded("Restoring", (p) =>
      this.job("Restoring the backup", null, (progress) =>
        restore(p, data, (what, done, total) => progress(done, total, what))
      )
    );
    if (refused) {
      this.notify(
        refused.length ? "error" : "info",
        refused.length
          ? `Restored, but the pedal refused ${refused.map((r) => `${r.what} (${refusedText(r.why)})`).join(", ")}.`
          : "Everything in the backup is back in the pedal."
      );
      if (this.pedal && this.view.phase === "connected") await this.guarded("Reading the state", (p) => this.readState(p));
      await this.refreshLibraries();
    }
  }

  async formatFlash(force: boolean) {
    await this.guarded("Formatting the flash", async (p) => {
      await p.flashFormat(force);
      this.update({ flash: await p.flash() });
    });
  }

  // ------------------------------------------------------------ the diagnostics' clears
  /** The pedal's latched warnings cleared, as its two-footswitch gesture with no page shown
   * does (tools/afdiag.py clear): sys_diag.page set to Off first unless it is Off or System
   * (the pages whose action clears them), then sys_diag.act = 1; the main program sets act
   * back. The pedal's counts go on. Only on the owner's click: the editor sends it by itself
   * never. */
  async clearWarnings() {
    const set = diagSettings(this.schema);
    if (!set) return;
    const ok = await this.guarded("Clearing the warnings", async (p) => {
      await this.flush(p);
      const page = await p.get(set.page.index);
      if (!CLEARING_PAGES.includes(page)) {
        this.values[set.page.index] = await p.set(set.page.index, 0);
        this.changed([set.page.index]);
        await p.t.sleep(60);
      }
      await p.set(set.act.index, 1);
      return true;
    });
    if (ok) this.notify("info", "The pedal's warnings are cleared.");
  }

  /** The worst figures start again, as the action of the pedal's Load page does (afdiag.py
   * abab): sys_diag.page = Load, sys_diag.act = 1, the page as it was. The pedal's display
   * may show its Load page for a moment. */
  async clearWorst() {
    const set = diagSettings(this.schema);
    if (!set || set.load < 0) return;
    const ok = await this.guarded("Clearing the worst figures", async (p) => {
      await this.flush(p);
      const back = await p.get(set.page.index);
      await p.set(set.page.index, set.load);
      await p.t.sleep(60);
      await p.set(set.act.index, 1);
      await p.t.sleep(60);
      await p.set(set.page.index, back);
      return true;
    });
    if (ok) {
      this.worst = [];
      this.preMost = [];
      this.nextDiag = 0;
      this.wake();
      this.notify("info", "The worst figures start again.");
    }
  }

  // ------------------------------------------------------------ the panel and expression pedals
  async panelTest(on: boolean) {
    await this.guarded("The panel test", (p) => p.panelTest(on));
  }

  async panelLearn(on: boolean) {
    await this.guarded("Learning the panel", (p) => p.panelLearn(on));
  }

  has(op: string) {
    return this.schema.proto.op[op] !== undefined;
  }

  async expr() {
    return this.guarded("Reading the expression inputs", (p) => p.expr());
  }

  async exprCalibrate(pedal: number, heel: number, toe: number) {
    const ok = await this.guarded("Calibrating", async (p) => {
      await p.exprCalibrate(pedal, heel, toe);
      const lo = this.schema.param(`panel.ex_min${pedal}`)!;
      const hi = this.schema.param(`panel.ex_max${pedal}`)!;
      this.values[lo.index] = await p.get(lo.index);
      this.values[hi.index] = await p.get(hi.index);
      this.changed([lo.index, hi.index]);
      this.markSettings(lo.index);
      return true;
    });
    if (ok) this.notify("info", `Expression pedal ${pedal + 1} calibrated. It is saved on the pedal by itself.`);
  }
}

export function refusedText(status: string) {
  switch (status) {
    case "empty":
      return "the slot is empty";
    case "invalid":
      return "the record is damaged or not of the kind that belongs there";
    case "newer":
      return "the record is of a newer format than this firmware reads";
    case "locked":
      return "the store on the flash is not this firmware's: nothing can be written";
    case "bad_arg":
      return "no such slot or parameter";
    case "refused":
      return "the pedal refused it";
    default:
      return status;
  }
}

function friendly(why: string) {
  return plainError(why) || why;
}
