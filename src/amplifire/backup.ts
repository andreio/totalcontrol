// Everything the pedal stores, to one file on the computer and back: presets, the settings,
// cabinets and NAM models as the records they are (tools/afctl.py backup / restore, the same
// JSON, so a file from one opens in the other). Records go by parameter ids and names, not
// by index, so a backup made under one firmware restores under another.
//
//   { "schema_hash": ..., "presets": {"5": [16-bit words]}, "settings": [16-bit words],
//     "cabs": {"3": [32-bit words]}, "nams": {"1": [32-bit words]} }
//
// The Room IR's responses are records of the model bank (room.ts): a side (state "room") is
// kept under "nams" as its record of 15,898 words, as afctl does, and goes back to its own slot.

import { Refused } from "./protocol.ts";
import type { Pedal } from "./client.ts";
import { SIDE_NAMES, SIDE_WORDS, roomSide } from "./room.ts";

export interface BackupFile {
  schema_hash: number;
  presets: Record<string, number[]>;
  settings?: number[];
  cabs: Record<string, number[]>;
  nams: Record<string, number[]>;
}

/** Where a backup or restore is: a line for the pane, and how far in 32-bit-word units. */
export type BackupProgress = (what: string, done: number, total: number) => void;

/** Reads every slot that is not empty, also those this firmware cannot read (whole). */
export async function backup(p: Pedal, progress?: BackupProgress): Promise<BackupFile> {
  const s = p.schema;
  const out: BackupFile = { schema_hash: s.hash, presets: {}, cabs: {}, nams: {} };
  progress?.("listing what is stored", 0, 1);
  const presets = await p.list();
  const cabs = await p.bigList("cab");
  const nams = await p.bigList("nam");
  const settingsState = await p.settingsState();
  // the work in words, so the bar moves as the link does (a model is 50 presets' worth)
  const presetWords = (st: string) => (st === "ok" ? 200 : s.sizes.record_words) / 2;
  const bigWords = (bank: "cab" | "nam", st: string) =>
    st === "ok" ? (bank === "cab" ? s.sizes.cab_words : 12106) : st === "room" ? s.proto.bank.header + SIDE_WORDS + 2 : s.bankWords(bank);
  const label = (bank: "cab" | "nam", k: number, name: string, st: string) => {
    const side = bank === "nam" && st === "room" ? roomSide(s, k) : null;
    return side
      ? `room IR ${side.place + 1} ${name.trim()}, ${SIDE_NAMES[side.side]} side`
      : `${bank === "cab" ? "cabinet" : "amp model"} ${k + 1} ${name.trim()}`;
  };
  let total = (settingsState !== "empty" ? 100 : 0) + presets.reduce((n, x) => n + (x.state === "empty" ? 0 : presetWords(x.state)), 0);
  total += cabs.reduce((n, x) => n + (x.state === "empty" ? 0 : bigWords("cab", x.state)), 0);
  total += nams.reduce((n, x) => n + (x.state === "empty" ? 0 : bigWords("nam", x.state)), 0);
  let done = 0;
  for (let k = 0; k < presets.length; k++) {
    const st = presets[k].state;
    if (st === "empty") continue;
    progress?.(`preset ${k + 1} ${presets[k].name.trim()}`, done, total);
    const words = await p.blobRead(k, st !== "ok");
    if (words) out.presets[String(k)] = Array.from(words);
    done += presetWords(st);
  }
  if (settingsState !== "empty") {
    progress?.("the settings", done, total);
    const words = (await p.blobRead("settings")) ?? (await p.blobRead("settings", true));
    if (words) out.settings = Array.from(words);
    done += 100;
  }
  for (const [bank, key, list] of [
    ["cab", "cabs", cabs],
    ["nam", "nams", nams],
  ] as const) {
    for (let k = 0; k < list.length; k++) {
      const st = list[k].state;
      if (st === "empty") continue;
      const what = label(bank, k, list[k].name, st);
      const base = done;
      // a record this firmware reads (a model, a cabinet, a side) as its words in use; anything
      // else as the whole slot
      const words = await p.bigRead(bank, k, st !== "ok" && st !== "room", (d) => progress?.(what, base + d, total));
      if (words) out[key][String(k)] = Array.from(words);
      done = base + bigWords(bank, st);
    }
  }
  progress?.("done", total, total);
  return out;
}

/** Checks that a parsed file is a backup (the shape, not the records: the pedal checks those). */
export function asBackup(doc: unknown): BackupFile {
  const d = doc as Partial<BackupFile> | null;
  const isMap = (x: unknown) => typeof x === "object" && x !== null && !Array.isArray(x);
  if (!d || !isMap(d) || typeof d.schema_hash !== "number" || !isMap(d.presets ?? {}) || !isMap(d.cabs ?? {}) || !isMap(d.nams ?? {})) {
    throw new Error("This file is not a backup of the AmpliFIRE (made here or by tools/afctl.py backup).");
  }
  return { schema_hash: d.schema_hash, presets: d.presets ?? {}, settings: d.settings, cabs: d.cabs ?? {}, nams: d.nams ?? {} };
}

/**
 * Writes a backup's records back, each into the slot it came from, through the staging
 * records: the pedal checks every one and refuses what it cannot read. Returns what was
 * refused and why. With `apply` the settings are then loaded.
 */
export async function restore(
  p: Pedal,
  data: BackupFile,
  progress?: BackupProgress,
  apply = true
): Promise<{ what: string; why: string }[]> {
  const refused: { what: string; why: string }[] = [];
  const items: { what: string; words: number; run: (onWords: (d: number) => void) => Promise<void> }[] = [];
  for (const [k, words] of Object.entries(data.presets)) {
    items.push({ what: `preset ${Number(k) + 1}`, words: words.length / 2, run: () => p.blobWrite(words, Number(k)) });
  }
  for (const [bank, key] of [
    ["cab", "cabs"],
    ["nam", "nams"],
  ] as const) {
    for (const [k, words] of Object.entries(data[key])) {
      const rm = p.schema.proto.bank.magic_room;
      const side = bank === "nam" && rm !== undefined && words[0] >>> 0 === rm >>> 0 ? roomSide(p.schema, Number(k)) : null;
      items.push({
        what: side ? `room IR ${side.place + 1}, ${SIDE_NAMES[side.side]} side` : `${bank === "cab" ? "cabinet" : "amp model"} ${Number(k) + 1}`,
        words: words.length,
        run: (onWords) => p.bigWrite(words, bank, Number(k), (d) => onWords(d)),
      });
    }
  }
  if (data.settings) {
    const words = data.settings;
    items.push({ what: "the settings", words: words.length / 2, run: () => p.blobWrite(words, "settings") });
  }
  const total = items.reduce((n, x) => n + x.words, 0);
  let done = 0;
  for (const item of items) {
    const base = done;
    progress?.(item.what, base, total);
    try {
      await item.run((d) => progress?.(item.what, base + d, total));
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      refused.push({ what: item.what, why: e.statusName });
    }
    done = base + item.words;
  }
  if (apply && data.settings && !refused.some((r) => r.what === "the settings")) {
    await p.load("settings");
  }
  progress?.("done", total, total);
  return refused;
}
