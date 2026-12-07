// The AmpliFIRE editor protocol's frames and stored records, as in amplifire-nam's
// docs/protocol.md; tools/afctl.py is the reference implementation this follows. The numbers
// (requests, statuses, magic words, sizes) come from the schema, never from here.
//
//   request   BE len | seq op arguments ... crc          len = 3 + argument bytes, at most 62
//   reply     CE len | seq op status data ... crc        len = 4 + data bytes, at most 62
//
// All multi-byte numbers are little-endian. The PIC answers B4 (ping) and B5 (versions)
// itself with C0 01 Bx (yes) / C1 01 Bx (no).

import type { Schema, SchemaProtocol } from "./schema.ts";

export const REPORT = 64;
export const PIC_ACK = 0xc0;
export const PIC_NACK = 0xc1;
export const PIC_PING = 0xb4;
export const PIC_VERSION = 0xb5;
/** Atomic's DSP firmware reports 3 and up; ours stays below. */
export const STOCK_MAJOR = 3;
/** The firmware update's reports: never sent by an editor. */
export const FORBIDDEN = [0xb1, 0xb2, 0xb3];
export const GETN_MAX = 29;
export const SETN_MAX = 28;
export const LIST_MAX = 4;
export const PEEK_MAX = 14;
export const BLOB_MAX = 29;
export const BLOB_WRITE_MAX = 28;
export const BIG_MAX = 14;
export const POKE_KEY = 0x5afe;

export class ProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProtocolError";
  }
}

/** No reply after every repeat: the link is down. */
export class LinkTimeout extends ProtocolError {
  constructor(message: string) {
    super(message);
    this.name = "LinkTimeout";
  }
}

/** The DSP answered with an error status (`statusName`: "empty", "invalid", ...). */
export class Refused extends ProtocolError {
  readonly op: string;
  readonly status: number;
  readonly statusName: string;
  constructor(op: string, status: number, statusName: string) {
    super(`${op}: ${statusName}`);
    this.name = "Refused";
    this.op = op;
    this.status = status;
    this.statusName = statusName;
  }
}

/** CRC-8: polynomial 0x07, start 0xFF, most significant bit first, nothing reflected. */
export function crc8(bytes: ArrayLike<number>, n = bytes.length, init = 0xff): number {
  let crc = init;
  for (let i = 0; i < n; i++) {
    crc ^= bytes[i] & 0xff;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
}

/** A request as a report's first bytes: cmd, len, seq, op, arguments, crc. */
export function requestFrame(
  proto: SchemaProtocol,
  seq: number,
  op: number,
  args: Uint8Array
): Uint8Array {
  if (args.length + 3 > proto.frame.max_payload) {
    throw new ProtocolError(`request ${op}: ${args.length} bytes of arguments do not fit a frame`);
  }
  const f = new Uint8Array(args.length + 5);
  f[0] = proto.frame.request;
  f[1] = args.length + 3;
  f[2] = seq;
  f[3] = op;
  f.set(args, 4);
  f[f.length - 1] = crc8(f, f.length - 1, proto.frame.crc_init);
  return f;
}

/** The status and data of an input report if it is the reply to (seq, op), else undefined. */
export function parseReply(
  proto: SchemaProtocol,
  report: Uint8Array,
  seq: number,
  op: number
): { status: number; data: Uint8Array } | undefined {
  const f = proto.frame;
  if (report.length < 6 || report[0] !== f.reply || report[1] < 4 || report[1] > f.max_payload) {
    return undefined;
  }
  const n = 2 + report[1];
  if (report.length < n || crc8(report, n - 1, f.crc_init) !== report[n - 1]) {
    return undefined;
  }
  if (report[2] !== seq || report[3] !== op) {
    return undefined;
  }
  return { status: report[4], data: report.slice(5, n - 1) };
}

/** Little-endian byte building. */
export class Bytes {
  private readonly parts: number[] = [];
  u8(v: number) {
    this.parts.push(v & 0xff);
    return this;
  }
  u16(v: number) {
    this.parts.push(v & 0xff, (v >> 8) & 0xff);
    return this;
  }
  u32(v: number) {
    this.parts.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    return this;
  }
  bytes(b: ArrayLike<number>) {
    for (let i = 0; i < b.length; i++) this.parts.push(b[i] & 0xff);
    return this;
  }
  get(): Uint8Array {
    return Uint8Array.from(this.parts);
  }
}

export const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** Printable ASCII of exactly n characters (spaces fill), as the pedal stores names. */
export function nameBytes(text: string, n: number): Uint8Array {
  const out = new Uint8Array(n).fill(0x20);
  for (let i = 0; i < Math.min(n, text.length); i++) {
    const c = text.charCodeAt(i);
    out[i] = c >= 0x20 && c < 0x7f ? c : 0x20;
  }
  return out;
}

export const latin1 = (b: ArrayLike<number>) => String.fromCharCode(...Array.from(b));

// ------------------------------------------------------------------ stored records

/** The two check words of a preset or settings record over the words before them. */
export function recordCheck(words: ArrayLike<number>, n = words.length): [number, number] {
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    a = (a + (words[i] & 0xffff)) >>> 0;
    b = (b + a) >>> 0;
  }
  return [a & 0xffff, b & 0xffff];
}

/** The two check words of a large record (cabinet, NAM model) over the words before them. */
export function bigCheck(words: ArrayLike<number>, n = words.length): [number, number] {
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    a = (a + words[i]) >>> 0;
    b = (b + a) >>> 0;
  }
  return [a, b];
}

export interface PresetRecord {
  kind: "preset" | "settings";
  format: number;
  version: number;
  name: string;
  cab: string;
  nam: string;
  /** parameter id (16 bits) -> raw value */
  values: Map<number, number>;
}

const text16 = (words: ArrayLike<number>, from: number, to: number) => {
  let s = "";
  for (let i = from; i < to; i++) {
    s += String.fromCharCode(words[i] & 0xff, (words[i] >> 8) & 0xff);
  }
  return s;
};

const words16 = (text: string, n: number) => {
  const b = nameBytes(text, n);
  const out: number[] = [];
  for (let i = 0; i < n; i += 2) out.push(b[i] | (b[i + 1] << 8));
  return out;
};

/** A stored preset's or the settings' words, or undefined if it is no good record of
 * format 1 (afctl.record_parse). */
export function parseRecord(schema: Schema, words: ArrayLike<number>): PresetRecord | undefined {
  const r = schema.proto.record;
  const nameLen = schema.sizes.name_len;
  const bankName = schema.sizes.bank_name_len;
  const head = 4 + nameLen / 2 + bankName;
  if (words.length < 3 || (words[0] !== r.magic_preset && words[0] !== r.magic_settings) || words[1] !== 1) {
    return undefined;
  }
  const n = words[2];
  if (n < head + 2 || n > words.length || (n - head) % 2) {
    return undefined;
  }
  const [a, b] = recordCheck(words, n - 2);
  if (a !== words[n - 2] || b !== words[n - 1]) {
    return undefined;
  }
  const values = new Map<number, number>();
  for (let i = head; i < n - 2; i += 2) {
    values.set(words[i] & 0xffff, ((words[i + 1] & 0xffff) ^ 0x8000) - 0x8000);
  }
  const at = 4 + nameLen / 2;
  return {
    kind: words[0] === r.magic_preset ? "preset" : "settings",
    format: words[1],
    version: words[3],
    name: text16(words, 4, at),
    cab: text16(words, at, at + bankName / 2),
    nam: text16(words, at + bankName / 2, head),
    values,
  };
}

/** The words of a record (the inverse of parseRecord). */
export function buildRecord(
  schema: Schema,
  rec: Omit<PresetRecord, "format"> & { format?: number }
): Uint16Array {
  const r = schema.proto.record;
  const words: number[] = [
    rec.kind === "preset" ? r.magic_preset : r.magic_settings,
    rec.format ?? 1,
    0,
    rec.version,
    ...words16(rec.name, schema.sizes.name_len),
    ...words16(rec.cab, schema.sizes.bank_name_len),
    ...words16(rec.nam, schema.sizes.bank_name_len),
  ];
  for (const [id, raw] of rec.values) {
    words.push(id & 0xffff, raw & 0xffff);
  }
  words[2] = words.length + 2;
  words.push(...recordCheck(words));
  return Uint16Array.from(words);
}

/** A large record: header (magic, format, words in use, 0, 12 name characters one a word),
 * the body, the two check words. */
export function buildBig(schema: Schema, magic: number, name: string, body: ArrayLike<number>): Uint32Array {
  const header = schema.proto.bank.header;
  const nameLen = schema.sizes.bank_name_len;
  const rec = new Uint32Array(header + body.length + 2);
  rec[0] = magic >>> 0;
  rec[1] = schema.proto.bank.format;
  rec[2] = rec.length;
  rec[3] = 0;
  const nb = nameBytes(name, nameLen);
  for (let i = 0; i < nameLen; i++) rec[4 + i] = nb[i];
  rec.set(Uint32Array.from(body, (w) => w >>> 0), header);
  const [a, b] = bigCheck(rec, rec.length - 2);
  rec[rec.length - 2] = a;
  rec[rec.length - 1] = b;
  return rec;
}

/** A large record's words -> magic, name, body; or undefined if it is no good record of format 1. */
export function parseBig(
  schema: Schema,
  words: ArrayLike<number>
): { magic: number; format: number; name: string; body: Uint32Array } | undefined {
  const header = schema.proto.bank.header;
  if (words.length < header + 3 || words[1] !== 1 || words[2] < header + 3 || words[2] > words.length) {
    return undefined;
  }
  const n = words[2];
  const [a, b] = bigCheck(words, n - 2);
  if (a !== words[n - 2] >>> 0 || b !== words[n - 1] >>> 0) {
    return undefined;
  }
  let name = "";
  for (let i = 4; i < 4 + schema.sizes.bank_name_len; i++) name += String.fromCharCode(words[i] & 0xff);
  return {
    magic: words[0] >>> 0,
    format: words[1],
    name,
    body: Uint32Array.from({ length: n - 2 - header }, (_, i) => words[header + i] >>> 0),
  };
}
