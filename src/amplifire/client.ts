// The AmpliFIRE's editor protocol from the host's side: amplifire-nam docs/protocol.md, with
// tools/afctl.py (Link, Pedal) as the reference this follows request for request.
//
// What the host must respect, and this does:
//  - one request at a time: send, then wait for the reply with the same sequence number and
//    request number; nothing else is sent meanwhile (the PIC drops bytes when its ring to the
//    DSP is full and keeps one reply only). Requests from anywhere in the app queue here;
//  - no reply within 150 ms (3 s for the requests that end with a copy inside the pedal):
//    the same frame again, same sequence number, up to 3 times; then the link is down. A
//    repeat does no harm: the DSP answers it with the reply it gave before;
//  - reports that are not the reply (the PIC's own C0/C1, a late reply to an earlier request,
//    a damaged one) are skipped;
//  - sequence numbers 1-255, 0 skipped (HELLO goes with 0 and starts a session).

import {
  BIG_MAX,
  BLOB_MAX,
  BLOB_WRITE_MAX,
  Bytes,
  GETN_MAX,
  LIST_MAX,
  LinkTimeout,
  PEEK_MAX,
  PIC_ACK,
  PIC_NACK,
  PIC_PING,
  PIC_VERSION,
  ProtocolError,
  Refused,
  SETN_MAX,
  STOCK_MAJOR,
  buildBig,
  latin1,
  nameBytes,
  parseBig,
  parseRecord,
  parseReply,
  requestFrame,
  view,
} from "./protocol.ts";
import type { Bank, Schema } from "./schema.ts";
import type { Transport } from "./transport.ts";
import {
  SIDE_EXTRA,
  SIDE_NAMES,
  SIDE_WORDS,
  modelPutConflict,
  roomSide as sideOfSlot,
  sideLength,
  placeCount,
  roomPlaces,
  roomPutConflicts,
  roomSlots,
  sidesTrouble,
  type RoomPlace,
} from "./room.ts";

/** BIG_RENAME (request 31, docs/protocol.md 8 "Renaming a large record", 2026-12-05): a large
 * record's name anew inside the pedal, nothing of its words over the wire. Arguments: the kind
 * (0 cabinets, 1 models and the Room's sides), the slot, 12 characters padded with spaces; the
 * reply is the status alone. A Room side renames its other side in the same request. Whether a
 * pedal has it: kind 255, which one that has it refuses bad_arg and an older one bad_op. */
export const RENAME_REQUEST: { op: string | null; args: (kind: number, slot: number, name: Uint8Array) => Uint8Array; probe: number } = {
  op: "big_rename",
  args: (kind, slot, name) => Uint8Array.of(kind, slot, ...name),
  probe: 255,
};

/** A slot holds something the request would replace and the caller did not say it may: a
 * room response's side under a model, an amp model under a response. Nothing was sent. */
export class Occupied extends ProtocolError {
  readonly slots: number[];
  constructor(message: string, slots: number[]) {
    super(message);
    this.name = "Occupied";
    this.slots = slots;
  }
}

export const TIMEOUT_MS = 150;
export const SLOW_MS = 3000;
export const RETRIES = 3;
/** Requests answered only when work inside the pedal is done (docs/protocol.md 4.3). */
const SLOW_OPS = new Set(["load", "store", "blob_commit", "big_commit", "big_erase", "big_rename"]);

export interface Hello {
  protocol: number;
  firmware: [number, number, number];
  schemaVersion: number;
  schemaHash: number;
  params: number;
  presetParams: number;
  blocks: number;
  presets: number;
  nameLen: number;
  recordWords: number;
  meters: number;
  events: number;
  storeLayout: number;
  recordFormat: number;
  bigFormat: number;
  cabs: number;
  cabWords: number;
  nams: number;
  namWords: number;
}

export interface Versions {
  system: [number, number, number];
  dsp: [number, number, number];
  model: number;
}

export interface PollEvent {
  kind: string;
  index: number;
  value: number;
}

export interface Poll {
  flags: Set<string>;
  flagBits: number;
  preset: number;
  counter: number;
  events: PollEvent[];
}

export type SlotState = "empty" | "ok" | "newer" | "damaged" | "unknown" | string;

export interface Slot {
  state: SlotState;
  name: string;
}

export interface FlashInfo {
  state: string;
  why: string;
  busy: boolean;
  sectors: number;
  head: number | null;
  layout: number;
  id: [number, number, number, number];
  generation: number;
  pending: number;
  erased: number;
  written: number;
  failures: number;
  sequence: number;
}

export const FLASH_WHY: Record<number, string> = {
  0: "",
  1: "an erase failed",
  2: "a word could not be written",
  3: "no free sector",
};

export type Progress = (done: number, total: number) => void;

export class Link {
  readonly t: Transport;
  readonly schema: Schema;
  timeoutMs = TIMEOUT_MS;
  slowMs = SLOW_MS;
  retries = RETRIES;
  seq = 0;
  /** For tests and the diagnostics: requests sent, repeats, reports skipped. */
  readonly stats = { requests: 0, repeats: 0, skipped: 0, timeouts: 0 };
  private chain: Promise<unknown> = Promise.resolve();

  constructor(transport: Transport, schema: Schema) {
    this.t = transport;
    this.schema = schema;
  }

  /** Runs `fn` when every exchange queued before it is done: one at a time on the wire. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** A command the PIC answers itself (B4 ping, B5 versions): the reply's (cmd, payload). */
  pic(cmd: number, payload: Uint8Array = new Uint8Array(), timeoutMs = 300) {
    return this.exclusive(async () => {
      await this.t.write(Uint8Array.of(cmd, payload.length, ...payload));
      const end = this.t.now() + timeoutMs;
      for (;;) {
        const left = end - this.t.now();
        if (left <= 0) break;
        const r = await this.t.read(left);
        if (!r) break;
        if ((r[0] === PIC_ACK || r[0] === PIC_NACK) && r[1] >= 1 && r[2] === cmd) {
          return { ack: r[0] === PIC_ACK, payload: r.slice(2, 2 + r[1]) };
        }
        this.stats.skipped++;
      }
      throw new LinkTimeout(`the pedal does not answer ${cmd.toString(16).toUpperCase()}`);
    });
  }

  /** Sends request `op` (a name of the schema's [op] table) and returns the reply's data;
   * throws Refused for an error status, LinkTimeout when no reply comes. */
  request(op: string, args: Uint8Array = new Uint8Array(), opts: { timeoutMs?: number; seq?: number } = {}) {
    return this.exclusive(() => this.exchange(op, args, opts));
  }

  private async exchange(op: string, args: Uint8Array, opts: { timeoutMs?: number; seq?: number }) {
    const number = this.schema.proto.op[op];
    if (number === undefined) {
      throw new ProtocolError(`the schema has no request "${op}"`);
    }
    let seq = opts.seq;
    if (seq === undefined) {
      this.seq = (this.seq % 255) + 1;
      seq = this.seq;
    }
    const frame = requestFrame(this.schema.proto, seq, number, args);
    const timeout = opts.timeoutMs ?? (SLOW_OPS.has(op) ? this.slowMs : this.timeoutMs);
    this.stats.requests++;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      if (attempt > 0) this.stats.repeats++;
      await this.t.write(frame);
      const end = this.t.now() + timeout;
      for (;;) {
        const left = end - this.t.now();
        if (left <= 0) break;
        const r = await this.t.read(left);
        if (!r) break;
        const reply = parseReply(this.schema.proto, r, seq, number);
        if (!reply) {
          this.stats.skipped++;
          continue;
        }
        if (reply.status) {
          throw new Refused(op, reply.status, this.schema.statusName(reply.status));
        }
        return reply.data;
      }
    }
    this.stats.timeouts++;
    throw new LinkTimeout(`no reply to ${op} after ${this.retries + 1} tries`);
  }
}

/** The requests by name, with the schema: what tools/afctl.py's Pedal does. */
export class Pedal extends Link {
  hello?: Hello;
  versionsSeen?: Versions | null;
  /** DSP 1 did not answer the controller's ping: no firmware runs (the Firmware section offers
   * to write one). */
  silentSeen = false;

  // ---- who is there
  /** True once DSP 1 has sent the PIC a good frame (our firmware does at start-up). */
  async ping(): Promise<boolean> {
    return (await this.pic(PIC_PING)).ack;
  }

  /** The PIC's versions, or null while the DSP is silent. */
  async versions(): Promise<Versions | null> {
    const r = await this.pic(PIC_VERSION);
    if (!r.ack || r.payload.length < 8) return null;
    const p = r.payload;
    return { system: [p[1], p[2], p[3]], dsp: [p[4], p[5], p[6]], model: p[7] };
  }

  async readHello(): Promise<Hello> {
    const d = await this.request("hello", new Uint8Array(), { seq: 0 });
    if (d.length < 30) throw new ProtocolError("HELLO: reply too short");
    const v = view(d);
    this.hello = {
      protocol: d[0],
      firmware: [d[1], d[2], d[3]],
      schemaVersion: v.getUint16(4, true),
      schemaHash: v.getUint32(6, true),
      params: v.getUint16(10, true),
      presetParams: v.getUint16(12, true),
      blocks: d[14],
      presets: d[15],
      nameLen: d[16],
      recordWords: v.getUint16(17, true),
      meters: d[19],
      events: d[20],
      storeLayout: d[21],
      recordFormat: d[22],
      bigFormat: d[23],
      cabs: d[24],
      cabWords: v.getUint16(25, true),
      nams: d[27],
      namWords: v.getUint16(28, true),
    };
    return this.hello;
  }

  /**
   * Ping, versions, HELLO. Refuses Atomic's firmware (it would take our frames for its own)
   * and another protocol version. A pedal built from another schema is not refused here:
   * `schemaMatches` says so, and nothing may then be edited by index.
   */
  async connect(): Promise<{ hello: Hello; versions: Versions | null; schemaMatches: boolean }> {
    let alive = false;
    for (let i = 0; i < 4 && !alive; i++) {
      alive = await this.ping();
      if (!alive) await this.t.sleep(400);
    }
    if (!alive) {
      this.silentSeen = true;
      throw new ProtocolError(
        "The pedal's USB answers but its DSP is silent: no firmware running, or it is still starting."
      );
    }
    const v = await this.versions();
    this.versionsSeen = v;
    if (v && v.dsp[0] >= STOCK_MAJOR) {
      throw new ProtocolError(
        `The pedal runs Atomic's own firmware (DSP ${v.dsp.join(".")}), not the NAM firmware: nothing was sent to it.`
      );
    }
    const hello = await this.readHello();
    if (hello.protocol !== this.schema.proto.version) {
      throw new ProtocolError(
        `The pedal speaks protocol version ${hello.protocol}; this editor speaks ${this.schema.proto.version}.`
      );
    }
    return { hello, versions: v, schemaMatches: hello.schemaHash >>> 0 === this.schema.hash };
  }

  // ---- parameters
  async get(index: number): Promise<number> {
    return view(await this.request("get", new Bytes().u16(index).get())).getInt16(0, true);
  }

  /** Sets a raw value; returns the value the parameter has afterwards (held to its range). */
  async set(index: number, raw: number): Promise<number> {
    return view(await this.request("set", new Bytes().u16(index).u16(raw).get())).getInt16(0, true);
  }

  /** `count` raw values from parameter index `first`, in as many requests as it takes. */
  async getn(first: number, count: number, progress?: Progress): Promise<Int16Array> {
    const out = new Int16Array(count);
    let got = 0;
    while (got < count) {
      const n = Math.min(GETN_MAX, count - got);
      const d = view(await this.request("getn", new Bytes().u16(first + got).u8(n).get()));
      for (let i = 0; i < n; i++) out[got + i] = d.getInt16(2 * i, true);
      got += n;
      progress?.(got, count);
    }
    return out;
  }

  async setn(first: number, values: ArrayLike<number>): Promise<void> {
    for (let i = 0; i < values.length; i += SETN_MAX) {
      const n = Math.min(SETN_MAX, values.length - i);
      const b = new Bytes().u16(first + i).u8(n);
      for (let k = 0; k < n; k++) b.u16(values[i + k]);
      await this.request("setn", b.get());
    }
  }

  /** Every raw value (or only the per-preset ones), in the order of the schema. */
  state(everything = true, progress?: Progress): Promise<Int16Array> {
    return this.getn(0, everything ? this.schema.params.length : this.schema.nPreset, progress);
  }

  // ---- presets and the settings
  record(k: number | "settings" | "staging"): number {
    const r = this.schema.proto.record;
    return k === "settings" ? r.settings : k === "staging" ? r.staging : k;
  }

  async load(k: number | "settings" | "staging") {
    await this.request("load", Uint8Array.of(this.record(k)));
  }

  async store(k: number | "settings" | "staging") {
    await this.request("store", Uint8Array.of(this.record(k)));
  }

  async erase(k: number | "settings") {
    await this.request("erase", Uint8Array.of(this.record(k)));
  }

  async name(): Promise<string> {
    return latin1(await this.request("name_get"));
  }

  async setName(text: string) {
    await this.request("name_set", nameBytes(text, this.schema.sizes.name_len));
  }

  /** State and name of preset slots first .. first + count - 1. */
  async list(first = 0, count?: number, progress?: Progress): Promise<Slot[]> {
    const total = count ?? this.schema.sizes.presets - first;
    const n = this.schema.sizes.name_len;
    const out: Slot[] = [];
    while (out.length < total) {
      const k = Math.min(LIST_MAX, total - out.length);
      const d = await this.request("list", Uint8Array.of(first + out.length, k));
      for (let i = 0; i < k; i++) {
        const at = i * (n + 1);
        out.push({ state: this.schema.stateName(d[at]), name: latin1(d.subarray(at + 1, at + 1 + n)) });
      }
      progress?.(out.length, total);
    }
    return out;
  }

  /** The words of record k: those in use if it looks like a record, else null.
   * `everything`: the whole slot, whatever it holds. */
  async blobRead(k: number | "settings" | "staging", everything = false): Promise<Uint16Array | null> {
    const rec = this.record(k);
    const r = this.schema.proto.record;
    const head = view(await this.request("blob_read", new Bytes().u8(rec).u16(0).u8(3).get()));
    const words = [head.getUint16(0, true), head.getUint16(2, true), head.getUint16(4, true)];
    let total = this.schema.sizes.record_words;
    if (!everything) {
      if ((words[0] !== r.magic_preset && words[0] !== r.magic_settings) || words[2] < 3 || words[2] > total) {
        return null;
      }
      total = words[2];
    }
    while (words.length < total) {
      const n = Math.min(BLOB_MAX, total - words.length);
      const d = view(await this.request("blob_read", new Bytes().u8(rec).u16(words.length).u8(n).get()));
      for (let i = 0; i < n; i++) words.push(d.getUint16(2 * i, true));
    }
    return Uint16Array.from(words);
  }

  /** A record's words into the staging record, then into its place k, checked on the way. */
  async blobWrite(words: ArrayLike<number>, k: number | "settings") {
    for (let i = 0; i < words.length; i += BLOB_WRITE_MAX) {
      const n = Math.min(BLOB_WRITE_MAX, words.length - i);
      const b = new Bytes().u16(i).u8(n);
      for (let j = 0; j < n; j++) b.u16(words[i + j]);
      await this.request("blob_write", b.get());
    }
    await this.request("blob_commit", Uint8Array.of(this.record(k)));
  }

  /** What the settings slot holds: "ok", "empty" or "damaged" (anything the firmware would
   * not load: header, length or check words wrong, or a format it does not know). */
  async settingsState(): Promise<"ok" | "empty" | "damaged"> {
    const rec = this.record("settings");
    const head = view(await this.request("blob_read", new Bytes().u8(rec).u16(0).u8(3).get()));
    if (head.getUint16(0, true) === this.schema.proto.record.erased) return "empty";
    const words = await this.blobRead("settings");
    return words && parseRecord(this.schema, words)?.kind === "settings" ? "ok" : "damaged";
  }

  // ---- cabinets and NAM models
  bankNumber(bank: Bank) {
    return this.schema.proto.bank[bank];
  }

  async bigList(bank: Bank, first = 0, count?: number, progress?: Progress): Promise<Slot[]> {
    const total = count ?? this.schema.bankSlots(bank) - first;
    const nameLen = this.schema.sizes.bank_name_len;
    const out: Slot[] = [];
    while (out.length < total) {
      const k = Math.min(LIST_MAX, total - out.length);
      const d = await this.request("big_list", Uint8Array.of(this.bankNumber(bank), first + out.length, k));
      for (let i = 0; i < k; i++) {
        const at = i * (nameLen + 1);
        out.push({ state: this.schema.stateName(d[at]), name: latin1(d.subarray(at + 1, at + 1 + nameLen)) });
      }
      progress?.(out.length, total);
    }
    return out;
  }

  /** `count` 32-bit words of a large slot from `offset` on. */
  async bigWords(bank: Bank, slot: number | "staging", offset: number, count: number, progress?: Progress) {
    const s = slot === "staging" ? this.schema.proto.bank.staging : slot;
    const out = new Uint32Array(count);
    let got = 0;
    while (got < count) {
      const n = Math.min(BIG_MAX, count - got);
      const d = view(
        await this.request("big_read", new Bytes().u8(this.bankNumber(bank)).u8(s).u16(offset + got).u8(n).get())
      );
      for (let i = 0; i < n; i++) out[got + i] = d.getUint32(4 * i, true);
      got += n;
      progress?.(got, count);
    }
    return out;
  }

  /** The record magics a slot of a kind may hold: a cabinet's; a model's, or a room response's
   * side (in the model slots since the Room block: afctl magics()). */
  magics(bank: Bank): number[] {
    const b = this.schema.proto.bank;
    return (bank === "cab" ? [b.magic_cab] : [b.magic_nam, ...(b.magic_room !== undefined ? [b.magic_room] : [])]).map((m) => m >>> 0);
  }

  /** The words in use of a cabinet or model slot (a model or a room response's side), or null
   * if there is no record there. `everything`: the whole slot as it is. */
  async bigRead(bank: Bank, slot: number | "staging", everything = false, progress?: Progress) {
    const head = await this.bigWords(bank, slot, 0, 3);
    let total = slot === "staging" ? this.schema.sizes.nam_words : this.schema.bankWords(bank);
    if (!everything) {
      if (!this.magics(bank).includes(head[0]) || head[2] < 19 || head[2] > total) return null;
      total = head[2];
    }
    const rest = await this.bigWords(bank, slot, 3, total - 3, progress && ((d, t) => progress(d + 3, t + 3)));
    const out = new Uint32Array(total);
    out.set(head);
    out.set(rest, 3);
    return out;
  }

  /** A large record's words into the large staging record, then into its slot: the pedal
   * checks all of it (header, size, sums) before the slot is touched. */
  async bigWrite(words: ArrayLike<number>, bank: Bank, slot: number, progress?: Progress) {
    for (let i = 0; i < words.length; i += BIG_MAX) {
      const n = Math.min(BIG_MAX, words.length - i);
      const b = new Bytes().u16(i).u8(n);
      for (let j = 0; j < n; j++) b.u32(words[i + j]);
      await this.request("big_write", b.get());
      progress?.(i + n, words.length);
    }
    await this.request("big_commit", Uint8Array.of(this.bankNumber(bank), slot));
  }

  async bigErase(bank: Bank, slot: number) {
    await this.request("big_erase", Uint8Array.of(this.bankNumber(bank), slot));
  }

  /** A cabinet's body (irprep cabRecord: 1040 words) into a slot; returns the record sent. */
  async cabPut(slot: number, name: string, body: ArrayLike<number>, progress?: Progress) {
    const words = buildBig(this.schema, this.schema.proto.bank.magic_cab, name, body);
    if (words.length > this.schema.sizes.cab_words) {
      throw new ProtocolError(`a cabinet of ${words.length} words does not fit a slot of ${this.schema.sizes.cab_words}`);
    }
    await this.bigWrite(words, "cab", slot, progress);
    return words;
  }

  /** Publish the right record first; the left token makes the pair audible only when complete. */
  async cabPutPair(slot: number, name: string, left: Uint32Array, right: Uint32Array, progress?: Progress, replaceRight = false) {
    if (this.schema.block("cab")?.path !== "stereo") throw new ProtocolError("Stereo cabinets require firmware 1.2 or later.");
    if (!Number.isInteger(slot) || slot < 0 || slot + 1 >= this.schema.sizes.cabs) throw new ProtocolError("A stereo cabinet needs two adjacent slots.");
    if ((left[2] & 12) !== 4 || (right[2] & 12) !== 8 || !left[3] || left[3] !== right[3] ||
        left[0] !== this.schema.sizes.cab_taps || right[0] !== left[0]) throw new ProtocolError("Invalid stereo cabinet pair.");
    const [next] = await this.bigList("cab", slot + 1, 1);
    if (next.state !== "empty" && !replaceRight) throw new ProtocolError(`Cabinet slot ${slot + 2} is occupied. Confirm replacing it first.`);
    const words = [left, right].map(body => buildBig(this.schema, this.schema.proto.bank.magic_cab, name, body));
    if (words.some(w => w.length > this.schema.sizes.cab_words)) throw new ProtocolError("Cabinet does not fit its slots.");
    const total = words[0].length + words[1].length;
    await this.bigWrite(words[1], "cab", slot + 1, d => progress?.(d, total));
    await this.bigWrite(words[0], "cab", slot, d => progress?.(words[1].length + d, total));
  }

  /** A NAM model's words (namModel modelWords) into a slot; returns the record sent. A slot that
   * holds a side of a room response is refused (Occupied, nothing sent) unless `overRoom`: the
   * person said the response may go. */
  async namPut(slot: number, name: string, model: ArrayLike<number>, progress?: Progress, opts: { overRoom?: boolean } = {}) {
    const words = buildBig(this.schema, this.schema.proto.bank.magic_nam, name, model);
    if (words.length > this.schema.sizes.nam_words) {
      throw new ProtocolError(`a model of ${model.length} words does not fit a slot of ${this.schema.sizes.nam_words}`);
    }
    if (!opts.overRoom && slot >= this.firstRoomSlot()) {
      const list: Slot[] = [];
      [list[slot]] = await this.bigList("nam", slot, 1);
      const hit = modelPutConflict(this.schema, list, slot);
      if (hit) {
        throw new Occupied(
          `model slot ${slot + 1} holds the ${SIDE_NAMES[hit.side]} side of room response ${hit.place + 1} "${hit.name}": nothing was sent`,
          [slot]
        );
      }
    }
    await this.bigWrite(words, "nam", slot, progress);
    return words;
  }

  // ---- the Room block's responses (room.ts): two sides each, in model slots 80-95
  /** The first model slot the responses' places may use; past the last slot where the
   * schema's store has no room record. */
  firstRoomSlot() {
    return this.schema.proto.bank.magic_room === undefined ? this.schema.sizes.nams : this.schema.sizes.nams - 2 * placeCount(this.schema);
  }

  /** The model slots the places use, listed, at their own numbers (a sparse list). */
  async roomRange(): Promise<Slot[]> {
    const first = this.firstRoomSlot();
    const list: Slot[] = [];
    (await this.bigList("nam", first, this.schema.sizes.nams - first)).forEach((x, i) => (list[first + i] = x));
    return list;
  }

  /** One 32-bit word of a slot. */
  async bigWord(bank: Bank, slot: number, offset: number) {
    return (await this.bigWords(bank, slot, offset, 1))[0];
  }

  /** The places of the store: the slots' states and names, each side's pair number (afctl
   * room_list). `nams`: the model slots' list where it was just read (else read here). */
  async roomList(nams?: Slot[]): Promise<RoomPlace[]> {
    const first = this.firstRoomSlot();
    const list = nams ?? (await this.roomRange());
    const pairs = new Map<number, number>();
    for (let k = first; k < this.schema.sizes.nams; k++) {
      if (list[k]?.state === "room") pairs.set(k, await this.bigWord("nam", k, this.schema.proto.bank.header + 2));
    }
    return roomPlaces(this.schema, list, (k) => pairs.get(k));
  }

  /** A room response into place r: its two sides (room.ts sideWords) as two records with the
   * room magic, the left side first (afctl room_put). Refused with nothing sent (Occupied) while
   * either slot holds an amp model or anything else that is not a side or nothing, unless
   * `replace`: the person said it may go. Returns the two records. */
  async roomPut(r: number, name: string, left: ArrayLike<number>, right: ArrayLike<number>, progress?: Progress, opts: { replace?: boolean } = {}) {
    const magic = this.schema.proto.bank.magic_room;
    if (magic === undefined) throw new ProtocolError("this pedal's firmware keeps no room responses");
    if (!(r >= 0 && r < placeCount(this.schema))) throw new ProtocolError(`room responses are places 1-${placeCount(this.schema)}, not ${r + 1}`);
    const why = sidesTrouble(left, right);
    if (why) throw new ProtocolError(`room response: ${why}`);
    const slots = roomSlots(this.schema, r);
    if (!opts.replace) {
      const hit = roomPutConflicts(this.schema, await this.roomRange(), r);
      if (hit.length) {
        throw new Occupied(
          `place ${r + 1}: ` +
            hit.map((x) => `model slot ${x.slot + 1} holds ${x.state === "ok" ? `the amp model "${x.name}"` : `a record that is ${x.state}`}`).join("; ") +
            ": nothing was sent",
          hit.map((x) => x.slot)
        );
      }
    }
    const recs = [left, right].map((w) => buildBig(this.schema, magic, name, w));
    const total = recs.reduce((n, w) => n + w.length, 0);
    let base = 0;
    for (const [i, rec] of recs.entries()) {
      await this.bigWrite(rec, "nam", slots[i], progress && ((d) => progress(base + d, total)));
      base += rec.length;
    }
    return recs;
  }

  /** Both sides of place r erased: the slots that hold a side, whole or not (by its state or
   * its magic word); a model there is left alone (afctl room_erase). Returns the slots erased. */
  async roomErase(r: number): Promise<number[]> {
    const magic = this.schema.proto.bank.magic_room;
    const done: number[] = [];
    for (const k of roomSlots(this.schema, r)) {
      const [x] = await this.bigList("nam", k, 1);
      if (x.state === "room" || (magic !== undefined && (await this.bigWord("nam", k, 0)) === magic >>> 0)) {
        await this.bigErase("nam", k);
        done.push(k);
      }
    }
    return done;
  }

  /** A side of place r (0 left, 1 right) as stored: its body (SIDE_WORDS words and any summary
   * behind them) and name, or null when the slot holds no side. */
  async roomSide(r: number, side: 0 | 1, progress?: Progress) {
    const words = await this.bigRead("nam", roomSlots(this.schema, r)[side], false, progress);
    const rec = words ? parseBig(this.schema, words) : undefined;
    if (!rec || rec.magic !== this.schema.proto.bank.magic_room! >>> 0 || !sideLength(rec.body.length)) return null;
    return rec;
  }

  /** The summary words behind a side's taps (roomSummary.ts), without reading the taps: its
   * record's length, then the words from 15,896 to the check words. Empty where the side
   * carries none; null where the slot holds no side. */
  async roomSummaryWords(r: number, side: 0 | 1): Promise<Uint32Array | null> {
    const magic = this.schema.proto.bank.magic_room;
    const k = roomSlots(this.schema, r)[side];
    const head = await this.bigWords("nam", k, 0, 3);
    const H = this.schema.proto.bank.header;
    const extra = head[2] - (H + SIDE_WORDS + 2);
    if (magic === undefined || head[0] !== magic >>> 0 || extra < 0 || extra > SIDE_EXTRA) return null;
    return extra ? this.bigWords("nam", k, H + SIDE_WORDS, extra) : new Uint32Array(0);
  }

  /** Whether the pedal renames a large record by a request of its own, as found by probeRename
   * (null: not asked yet on this connection). */
  private renameFound: boolean | null = null;

  /** Asks the pedal once a connection whether it has BIG_RENAME: the request with kind 255,
   * which changes nothing. A schema without the request: no, without asking. */
  async probeRename(): Promise<boolean> {
    if (this.renameFound !== null) return this.renameFound;
    if (RENAME_REQUEST.op === null || !this.has(RENAME_REQUEST.op)) return (this.renameFound = false);
    try {
      await this.request(RENAME_REQUEST.op, RENAME_REQUEST.args(RENAME_REQUEST.probe, 0, nameBytes("", this.schema.sizes.bank_name_len)));
      this.renameFound = true;
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      this.renameFound = e.statusName !== "bad_op";
    }
    return this.renameFound;
  }

  /** Whether the pedal renames a large record by its request (as far as it was asked). */
  canRename() {
    return this.renameFound === true;
  }

  /** Another name for the record in a slot: one function, two ways. Where the pedal has the
   * request, that (a Room side's partner renamed with it); otherwise the record is read, renamed
   * and written back, for a Room side both sides (some 35 s on the link). Says which it took. */
  async rename(bank: Bank, slot: number, name: string, progress?: Progress): Promise<"request" | "rewrite"> {
    if (await this.probeRename()) {
      await this.request(RENAME_REQUEST.op!, RENAME_REQUEST.args(this.bankNumber(bank), slot, nameBytes(name, this.schema.sizes.bank_name_len)));
      return "request";
    }
    const at = bank === "nam" ? sideOfSlot(this.schema, slot) : null;
    const [first] = await this.bigList(bank, slot, 1);
    const slots = at && first.state === "room" ? roomSlots(this.schema, at.place) : [slot];
    const per = this.schema.bankWords(bank);
    for (const [i, k] of slots.entries()) {
      const words = await this.bigRead(bank, k, false, progress && ((d) => progress(2 * i * per + d, 2 * slots.length * per)));
      const rec = words ? parseBig(this.schema, words) : undefined;
      if (!rec) throw new ProtocolError(`${bank === "cab" ? "cabinet" : "model"} slot ${k + 1} holds no record this firmware reads`);
      await this.bigWrite(buildBig(this.schema, rec.magic, name, rec.body), bank, k, progress && ((d) => progress((2 * i + 1) * per + d, 2 * slots.length * per)));
    }
    return "rewrite";
  }

  /** A slot's record parsed (name and body), or null. */
  async bigGet(bank: Bank, slot: number, progress?: Progress) {
    const words = await this.bigRead(bank, slot, false, progress);
    return words ? parseBig(this.schema, words) ?? null : null;
  }

  // ---- what goes on
  /** Status and events since the last poll. raw: ask for the panel's raw events too (true)
   * or no longer (false); undefined leaves that as it is. */
  async poll(raw?: boolean): Promise<Poll> {
    const d = await this.request("poll", raw === undefined ? new Uint8Array() : Uint8Array.of(raw ? 1 : 0));
    const v = view(d);
    const bits = v.getUint16(0, true);
    const n = d[5];
    const kinds = new Map(Object.entries(this.schema.proto.event).map(([k, x]) => [x, k]));
    const events: PollEvent[] = [];
    for (let i = 0; i < n; i++) {
      const w0 = v.getUint16(6 + 4 * i, true);
      events.push({ kind: kinds.get(w0 >> 12) ?? String(w0 >> 12), index: w0 & 0xfff, value: v.getInt16(8 + 4 * i, true) });
    }
    const flags = new Set(Object.entries(this.schema.proto.flag).filter(([, f]) => bits & f).map(([k]) => k));
    return { flags, flagBits: bits, preset: d[2], counter: v.getUint16(3, true), events };
  }

  /** The meter words by name: floats for the peaks, integers for the rest. */
  async meters(): Promise<Record<string, number>> {
    const d = view(await this.request("meters"));
    const floats = new Set(this.schema.proto.meters.float);
    const out: Record<string, number> = {};
    for (const [name, i] of Object.entries(this.schema.proto.meter)) {
      if (4 * i + 4 > d.byteLength) continue;
      out[name] = floats.has(name) ? d.getFloat32(4 * i, true) : d.getUint32(4 * i, true);
    }
    return out;
  }

  /** The load account's words by name (request ACCOUNT, its words named in the schema's
   * [account] table: account.ts ACCOUNT_WORDS): cycles, counts and the kept-off bits. */
  async account(): Promise<Record<string, number>> {
    const d = view(await this.request("account"));
    const out: Record<string, number> = {};
    for (const [name, i] of Object.entries(this.schema.proto.account ?? {})) {
      if (4 * i + 4 <= d.byteLength) out[name] = d.getUint32(4 * i, true);
    }
    return out;
  }

  /** DSP 1's memory, 32-bit words (for the diagnostics' table). */
  async peek(addr: number, count = 1): Promise<Uint32Array> {
    const out = new Uint32Array(count);
    let got = 0;
    while (got < count) {
      const n = Math.min(PEEK_MAX, count - got);
      const d = view(await this.request("peek", new Bytes().u32(addr + got).u8(n).get()));
      for (let i = 0; i < n; i++) out[got + i] = d.getUint32(4 * i, true);
      got += n;
    }
    return out;
  }

  /** The panel test on or off (the LCD shows each switch, knob and LED bit). */
  async panelTest(on: boolean) {
    await this.request("panel", Uint8Array.of(on ? 1 : 0));
  }

  // ---- what tools/afctl.py added after docs/protocol.md: present when the schema has them
  /** Whether the schema's protocol has request `op` (newer requests are not in every one). */
  has(op: string) {
    return this.schema.proto.op[op] !== undefined;
  }

  /** The pedal asks for each control in turn on its LCD and notes which of the PIC's numbers
   * it is; POLL's flag `learn` is set until it is through (afctl panel_learn: PANEL 2). */
  async panelLearn(on = true) {
    await this.request("panel", Uint8Array.of(on ? 2 : 0));
  }

  /** The two expression inputs' raw values, null for one that never reported (afctl expr). */
  async expr(): Promise<[number | null, number | null]> {
    const d = view(await this.request("expr"));
    const seen = d.getUint8(4);
    return [seen & 1 ? d.getUint16(0, true) : null, seen & 2 ? d.getUint16(2, true) : null];
  }

  /** The tuner's reading (request TUNER, afctl tuner): its word (meter word 13 too) and the
   * frequency it reads, Hz (0 with no note). While tuner.on is 0 both are 0. */
  async tuner(): Promise<{ word: number; hz: number }> {
    const d = view(await this.request("tuner"));
    if (d.byteLength < 8) throw new ProtocolError("TUNER: reply too short");
    return { word: d.getUint32(0, true), hz: d.getFloat32(4, true) };
  }

  /** The looper's two words (request LOOPER, firmware 1.5; looper.ts decodeLooper): its state
   * word and its position word. A firmware without the looper refuses bad_op. */
  async looper(): Promise<{ state: number; position: number }> {
    const d = view(await this.request("looper"));
    if (d.byteLength < 8) throw new ProtocolError("LOOPER: reply too short");
    return { state: d.getUint32(0, true), position: d.getUint32(4, true) };
  }

  /** Stores a pedal's ends as read with expr() at heel and toe, each 1/32 of the way inside
   * (afctl expr_calibrate). `pedal` 0 or 1. */
  async exprCalibrate(pedal: number, heelRaw: number, toeRaw: number) {
    if (Math.abs(toeRaw - heelRaw) < 64) {
      throw new ProtocolError(`heel ${heelRaw} and toe ${toeRaw} are too close: is a pedal plugged in?`);
    }
    const margin = toeRaw > heelRaw ? Math.floor((toeRaw - heelRaw) / 32) : -Math.floor((heelRaw - toeRaw) / 32);
    const lo = this.schema.param(`panel.ex_min${pedal}`);
    const hi = this.schema.param(`panel.ex_max${pedal}`);
    if (!lo || !hi) throw new ProtocolError(`the schema has no panel.ex_min${pedal} / ex_max${pedal}`);
    await this.set(lo.index, heelRaw + margin);
    await this.set(hi.index, toeRaw - margin);
  }

  // ---- the flash chip
  async flash(): Promise<FlashInfo> {
    const d = await this.request("flash");
    const v = view(d);
    const names = new Map(Object.entries(this.schema.proto.flash).map(([k, x]) => [x, k]));
    return {
      state: names.get(d[0]) ?? String(d[0]),
      why: FLASH_WHY[d[1]] ?? String(d[1]),
      busy: d[2] !== 0,
      sectors: d[3],
      head: d[4] === 0xff ? null : d[4],
      layout: d[5],
      id: [v.getUint16(6, true), v.getUint16(8, true), v.getUint16(10, true), v.getUint16(12, true)],
      generation: v.getUint16(14, true),
      pending: v.getUint16(16, true),
      erased: v.getUint16(18, true),
      written: v.getUint16(20, true),
      failures: v.getUint16(22, true),
      sequence: v.getUint32(24, true),
    };
  }

  /** Makes the chip this firmware's store, empty (only a chip in state foreign, or newer
   * with force). Returns when the store is in use. */
  async flashFormat(force = false) {
    await this.request("flash_format", new Bytes().u16(this.schema.proto.store.format_key).u8(force ? 1 : 0).get());
    const end = this.t.now() + 15000;
    while ((await this.flash()).state !== "ok") {
      if (this.t.now() > end) throw new ProtocolError("formatting did not finish in 15 s");
      await this.t.sleep(50);
    }
  }
}

export { Refused, LinkTimeout, ProtocolError };
