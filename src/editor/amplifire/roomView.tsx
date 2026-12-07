// The Room IR block as the pane shows it (src/amplifire/room.ts): on the chain, a pill while it
// cannot play (no response in its place, the amp DSP's firmware without the engine, the
// response not sent); in its editor, the place and what lies there (how long it rings, how it
// decays) and what the block is doing; and once, where it helps, that sending a response to the
// amp DSP silences the amp for about a tenth of a second.
//
// A response's picture is its summary (roomSummary.ts: decay time, how long it rings, its level
// over time with the fade marked, a coarse response, a thumbnail, what preparing its file did),
// which comes from one of three providers: this browser, which keeps it by the response's pair
// number (an upload from here is known at once), the summary words stored with the response on the
// pedal (two short reads, asked by themselves), or a read of both sides from the pedal (some 50 s
// on the link), which runs only when the owner asks for it. Everything else shows at once from
// the pedal's list.

import React from "react";
import { cn } from "@/lib/utils";
import type { ChainUnit } from "@/amplifire/chain";
import {
  placeTrouble,
  roomOf,
  roomPill,
  roomRun,
  roomRunFromSettings,
  roomRunText,
  SILENCE_TEXT,
  type RoomPlace,
  type RoomRun,
} from "@/amplifire/room";
import {
  BAND_FREQS,
  BrowserSummaries,
  RoomSummaries,
  fadeStart,
  fullRead,
  localKept,
  pairOf,
  pedalWords,
  prepLines,
  type RoomSummary,
} from "@/amplifire/roomSummary";
import { RESP_FREQS } from "@/amplifire/response";
import type { Session } from "@/amplifire/session";
import { Button } from "@/components/ui/button";
import { getSession, useEditable, useParams, useView } from "./store";
import { SlotPicker } from "./slotViews";
import { Decay, Response, Thumb } from "./irPlots";

// ------------------------------------------------------------------ the summaries

/** Where a response's summary comes from (roomSummary.ts): this browser, then the summary words
 * stored with the response, then a read of both sides, which only the owner starts. (The key
 * names the summary's format: one kept before it is not taken for one.) */
const summaries = new RoomSummaries(new BrowserSummaries(localKept("amplifire.roomSummaries.1")), [
  pedalWords((place, pair) => getSession().readRoomSummary(place, pair), () => getSession().roomSummaryMs()),
  fullRead((place, pair) => getSession().readRoom(place, pair), () => getSession().roomReadMs()),
]);

/** The pairs whose stored summary words were looked for, a session each: once. */
const looked = new WeakMap<Session, Set<number>>();

/** A response's summary, kept by its pair number (an upload from here). */
export function rememberSummary(pair: number, sum: RoomSummary) {
  summaries.kept.remember(pair, sum);
}

/** Places being summed up now, by pair number: "quiet" (the pedal's words) or "read" (the
 * owner's read of both sides). */
const busy = new Map<number, "quiet" | "read">();
const busyListeners = new Set<() => void>();
const setBusy = (pair: number, what: "quiet" | "read" | null) => {
  if (what) busy.set(pair, what);
  else busy.delete(pair);
  for (const fn of busyListeners) fn();
};

/** The summary of the response in a whole place, where it is known without asking the owner;
 * `read` reads it from the pedal on his word; `reading` while that runs. Nothing is read by
 * itself. */
export function useRoomSummary(x: RoomPlace | undefined): { summary: RoomSummary | null; reading: boolean; looking: boolean; read: () => void } {
  const pair = pairOf(x);
  const summary = React.useSyncExternalStore(summaries.kept.subscribe, () => (pair === null ? null : summaries.kept.byPair(pair)));
  const reading = React.useSyncExternalStore(
    (fn) => {
      busyListeners.add(fn);
      return () => busyListeners.delete(fn);
    },
    () => pair !== null && busy.get(pair) === "read"
  );
  const looking = React.useSyncExternalStore(
    (fn) => {
      busyListeners.add(fn);
      return () => busyListeners.delete(fn);
    },
    () => pair !== null && busy.get(pair) === "quiet"
  );
  // the quiet providers (the summary words stored with the response): asked once a session
  React.useEffect(() => {
    const s = getSession();
    const seen = looked.get(s) ?? new Set<number>();
    looked.set(s, seen);
    if (pair === null || !x || summary || busy.has(pair) || seen.has(pair)) return;
    seen.add(pair);
    setBusy(pair, "quiet");
    void summaries.quiet(x).finally(() => setBusy(pair, null));
  }, [pair, x, summary]);
  const read = React.useCallback(() => {
    if (pair === null || !x || busy.get(pair) === "read") return;
    setBusy(pair, "read");
    void summaries.ask(x).finally(() => setBusy(pair, null));
  }, [pair, x]);
  return { summary, reading, looking, read };
}

// ------------------------------------------------------------------ what the block does

/** The block's report and its place; null for a pedal without the block. Re-renders only when
 * that changes. */
export function useRoom(): { run: RoomRun | null; place: number; on: boolean; x: RoomPlace | undefined } | null {
  const s = getSession();
  const p = React.useMemo(() => roomOf(s.schema), [s]);
  const view = useView();
  const subscribe = React.useCallback(
    (fn: () => void) => {
      const offs = [s.subscribeMeters(fn), s.subscribeValues(fn), s.subscribe(fn)];
      return () => offs.forEach((off) => off());
    },
    [s]
  );
  const key = React.useSyncExternalStore(subscribe, () => {
    if (!p) return "";
    const m = s.getMeters();
    // the pedal's own report where its main program runs; the settings and the store otherwise
    const run = m?.mainProgram ? roomRun(m.words.quality) : roomRunFromSettings(p, s.values, s.getView().rooms);
    return `${run ?? ""}|${s.values[p.ir.index]}|${s.values[p.on.index] ? 1 : 0}`;
  });
  return React.useMemo(() => {
    if (!p) return null;
    const [run, place, on] = key.split("|");
    return { run: (run || null) as RoomRun | null, place: Number(place), on: on === "1", x: view.rooms?.[Number(place)] };
  }, [p, key, view.rooms]);
}

/** On the chain, over the block: why it does not play (or that its response is on its way). */
export function RoomPill() {
  const room = useRoom();
  const text = roomPill(room?.run ?? null);
  if (!room?.on || !text) return null;
  return (
    <span
      title={roomRunText(room.run, room.place, room.x?.name ?? "")}
      className={cn(
        "absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap rounded-full border bg-slate-950 px-1.5 text-[10px] leading-[14px]",
        room.run === "sending" ? "border-slate-600 text-slate-300" : "border-amber-500/50 text-amber-300"
      )}
    >
      {text}
    </span>
  );
}

/** In the block's editor: what it is doing. */
function RoomNote() {
  const room = useRoom();
  // (an empty place is said beside the picker)
  if (!room?.on || !room.run || room.run === "empty") return null;
  const text = roomRunText(room.run, room.place, room.x?.name ?? "");
  if (room.run === "plays" || room.run === "sending") return <p className="text-[12px] text-slate-500">{text}</p>;
  return <div className="rounded-md border border-amber-500/40 bg-amber-950/20 px-3 py-2 text-[12px] text-amber-200">{text}</div>;
}

const secs = (t: number) => `${t.toFixed(2)} s`;

/** "Decay time 0.42 s left, 0.44 s right; rings for 0.55 s". */
export function summaryText(sum: RoomSummary): string {
  const [l, r] = sum.rt60;
  const decay =
    l === null && r === null
      ? "falls less than 15 dB"
      : l !== null && r !== null && Math.abs(l - r) < 0.005
        ? `decay time ${secs(l)}`
        : `decay time ${l === null ? "-" : secs(l)} left, ${r === null ? "-" : secs(r)} right`;
  const ring = Math.max(...sum.ring);
  const heard = ring > sum.seconds - 0.03 ? `rings to its end (${secs(sum.seconds)})` : `rings for ${secs(ring)}`;
  return `${decay.charAt(0).toUpperCase()}${decay.slice(1)}; ${heard}`;
}

/** The summary's bands at the frequencies the pictures share: the bands between them, the lowest
 * held below them, nothing above the highest (the wet signal ends at 11 kHz). */
function bandsDb(bands: number[]): Float64Array {
  const lf = BAND_FREQS.map((f) => Math.log(f));
  return Float64Array.from(RESP_FREQS, (f) => {
    const x = Math.log(f);
    if (x <= lf[0]) return bands[0];
    if (x > lf[lf.length - 1]) return -Infinity;
    let k = 1;
    while (lf[k] < x) k++;
    const t = (x - lf[k - 1]) / (lf[k] - lf[k - 1]);
    return bands[k - 1] + t * (bands[k] - bands[k - 1]);
  });
}

/** A response's picture from its summary: its level over time (the fade marked), its response,
 * its waveform, what preparing its file did. The same wherever the summary came from. */
export function SummaryPicture({ sum }: { sum: RoomSummary }) {
  const resp = React.useMemo(
    () => [
      { db: bandsDb(sum.bands[0]), className: "stroke-sky-400" },
      { db: bandsDb(sum.bands[1]), className: "stroke-cyan-300/70" },
    ],
    [sum]
  );
  const lines = prepLines(sum);
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
        <Decay
          curves={[
            { db: sum.env[0], className: "stroke-sky-400" },
            { db: sum.env[1], className: "stroke-cyan-300/70" },
          ]}
          hop={sum.hop}
          seconds={sum.seconds}
          mark={fadeStart(sum)}
          label="Level over time"
        />
        <Response curves={resp} height={130} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
        <Thumb lo={sum.thumb[0].lo} hi={sum.thumb[0].hi} seconds={sum.seconds} label="Left" />
        <Thumb lo={sum.thumb[1].lo} hi={sum.thumb[1].hi} seconds={sum.seconds} label="Right" />
      </div>
      <div className="flex gap-4 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-sky-400" />Left</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-cyan-300/70" />Right</span>
      </div>
      {lines.length > 0 && (
        <div className="flex flex-col gap-0.5 text-[12px] leading-snug text-slate-500">
          {lines.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
      )}
    </div>
  );
}

/** The block's picture: its place, what lies there, what it does. */
export function RoomView({ unit }: { unit: ChainUnit }) {
  const room = useRoom();
  const view = useView();
  const editable = useEditable();
  const x = room?.x;
  const { summary: sum, reading, looking, read } = useRoomSummary(x);
  const seconds = Math.round((summaries.onRequest()?.linkMs() ?? 0) / 1000);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 text-[12px] text-slate-400">
        <SlotPicker unit={unit} />
        {!view.rooms ? (
          <span>Reading the places...</span>
        ) : x?.whole ? (
          sum && <span className="tabular-nums">{summaryText(sum)}</span>
        ) : (
          <span className="text-amber-300">{(x && placeTrouble(x)) || "No response in this place: the Room IR is silent."}</span>
        )}
      </div>
      {x?.whole && sum ? (
        <SummaryPicture sum={sum} />
      ) : x?.whole && !looking ? (
        <div className="flex h-[130px] flex-col items-center justify-center gap-2 rounded-md bg-slate-950 text-[12px] text-slate-400">
          <span>{`What "${x.name}" sounds like is not known in this browser: the pedal keeps no summary of it.`}</span>
          <Button size="sm" variant="secondary" disabled={reading || !editable} onClick={read}>
            {reading ? "Reading from the pedal..." : `Read it from the pedal (about ${seconds} s)`}
          </Button>
        </div>
      ) : (
        <div className="h-[130px] rounded-md bg-slate-950" />
      )}
      <RoomNote />
    </div>
  );
}

// ------------------------------------------------------------------ said once

const SAID = "amplifire.roomSilenceSaid";
let saidHere = false;

function said() {
  try {
    return saidHere || localStorage.getItem(SAID) === "1";
  } catch {
    return saidHere;
  }
}

/** The first time the block is switched on, or another response chosen while it is on (here or
 * on the pedal), the pane says once that the amp is silent meanwhile. Renders nothing. */
export function RoomSilenceNote() {
  const s = getSession();
  const p = React.useMemo(() => roomOf(s.schema), [s]);
  const values = useParams(p ? [p.on.index, p.ir.index] : []);
  const ready = useView().ready;
  const was = React.useRef<{ on: number; ir: number } | null>(null);
  const on = p ? values[p.on.index] : 0;
  const ir = p ? values[p.ir.index] : 0;
  React.useEffect(() => {
    if (!p || !ready) {
      was.current = null;
      return;
    }
    const before = was.current;
    was.current = { on, ir };
    if (!before || !on || (before.on && before.ir === ir) || said()) return;
    saidHere = true;
    try {
      localStorage.setItem(SAID, "1");
    } catch {
      // said for this visit
    }
    s.notify("info", SILENCE_TEXT);
  }, [p, ready, on, ir, s]);
  return null;
}
