// What the pedal stores, to browse: presets, cabinets, amp models and the Room IR's responses,
// each slot with its name, what the current preset uses, and what can be done with it; and
// everything to one file on the computer and back. A model slot that holds a side of a room
// response says so, and neither kind goes over the other without the owner saying so.

import React from "react";
import { Copy, Download, FolderUp, MoreHorizontal, Pencil, Plus, Save, Search, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { asBackup } from "@/amplifire/backup";
import { writeAfcb } from "@/amplifire/irprep";
import { decodeHead, modelKind, shortenedText, type NamHead } from "@/amplifire/models";
import type { Slot } from "@/amplifire/client";
import { placeText, placeTrouble, roomOf, roomSide, SIDE_NAMES, sideText } from "@/amplifire/room";
import { getChain, getSession, useParam, useView, useEditable } from "./store";
import { CabUploadDialog, NamUploadDialog, RoomUploadDialog } from "./uploads";
import { MatchLevelsButton } from "./levelsView";
import { useStandaloneEditor } from "./presentation";

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const stateText = (st: string) =>
  st === "newer" ? "a newer firmware's record" : st === "damaged" ? "damaged" : st === "unknown" ? "not a record of this kind" : st;

/** A slot's row: number, name or state, and what is to its right. */
function SlotRow({
  k,
  slot,
  current,
  onOpen,
  children,
  extra,
  text,
  title,
}: {
  k: number;
  slot: Slot;
  current?: boolean;
  onOpen?: () => void;
  children?: React.ReactNode;
  extra?: React.ReactNode;
  /** What the row says in place of the name or the state (a model slot that holds a room side). */
  text?: string;
  title?: string;
}) {
  const ok = slot.state === "ok";
  return (
    <li
      title={title}
      data-current={current || undefined}
      className={cn(
        "af-slot-row group flex h-8 items-center gap-2 rounded-md pl-2 pr-1 text-[13px]",
        current ? "bg-sky-950/60 ring-1 ring-inset ring-sky-700" : "hover:bg-slate-800/70"
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        disabled={!onOpen}
        aria-current={current || undefined}
        className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
      >
        <span className="w-7 shrink-0 text-right tabular-nums text-slate-500">{k + 1}</span>
        <span className={cn("truncate", ok ? "text-slate-100" : "italic text-slate-500")}>
          {text ?? (ok ? slot.name.trim() || "(no name)" : stateText(slot.state))}
        </span>
        {extra}
      </button>
      {children}
    </li>
  );
}

function RowMenu({ children }: { children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="More"
          className="rounded p-1 text-slate-500 opacity-0 hover:bg-slate-700 hover:text-slate-100 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A name or a slot number asked for in a small dialog. */
function AskDialog({
  ask,
  onClose,
}: {
  ask: { title: string; text: string; value: string; kind: "name" | "slot"; run: (v: string) => void } | null;
  onClose: () => void;
}) {
  const [value, setValue] = React.useState("");
  React.useEffect(() => setValue(ask?.value ?? ""), [ask]);
  const valid = ask?.kind === "slot" ? Number(value) >= 1 && Number(value) <= 128 && Number.isInteger(Number(value)) : value.trim().length > 0;
  return (
    <Dialog open={!!ask} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="text-[15px] font-semibold">{ask?.title}</DialogTitle>
        <DialogDescription className="text-slate-400">{ask?.text}</DialogDescription>
        <form
          className="flex items-center gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || !ask) return;
            ask.run(value);
            onClose();
          }}
        >
          <Input
            autoFocus
            className="h-8 bg-slate-950"
            value={value}
            maxLength={ask?.kind === "name" ? 12 : 3}
            inputMode={ask?.kind === "slot" ? "numeric" : "text"}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button type="submit" disabled={!valid}>
            {ask?.kind === "slot" ? "Copy" : "Rename"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** What renaming a cabinet's, a model's or a response's record does, for the name's dialog: at
 * once by the pedal's request, or by reading and writing it again (`rewrite`: how long). */
function renameText(at: boolean, rewrite: string, usedByPresets: boolean) {
  const how = at ? "Up to 12 characters." : `Up to 12 characters. The record is read and written again with the name: ${rewrite}.`;
  return usedByPresets
    ? `${how} Presets that use it name it by its old name: they still find it by its slot, and the pedal shows it as missing until each is stored again.`
    : how;
}

// ------------------------------------------------------------------ presets
function Presets() {
  const standalone = useStandaloneEditor();
  const s = getSession();
  const view = useView();
  const editable = useEditable();
  const [showEmpty, setShowEmpty] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [ask, setAsk] = React.useState<React.ComponentProps<typeof AskDialog>["ask"]>(null);
  const list = view.presets;
  const edited = view.flags.has("edited");
  const canSelect = (slot: Slot) => editable && !view.presetBusy && (slot.state === "ok" || slot.state === "empty");
  const load = (k: number) => {
    if (list?.[k]?.state === "empty") {
      void s.selectPreset(k);
      return;
    }
    if (k === view.preset && !edited) return;
    const ask = view.currentEmpty
      ? `Slot ${view.preset + 1} is empty: what is on screen is not stored there. Load preset ${k + 1} anyway?`
      : `Preset ${view.preset + 1} has changes that are not stored. Load preset ${k + 1} anyway?`;
    if (edited && !confirm(ask)) return;
    void s.selectPreset(k);
  };
  if (!list) return <p className="px-2 py-6 text-center text-[13px] text-slate-500">Reading the presets...</p>;
  const used = list.filter((x) => x.state !== "empty").length;
  const visible = list.map((slot, k) => ({ slot, k })).filter(({ slot, k }) =>
    (slot.state !== "empty" || showEmpty || k === view.preset) &&
    (!query.trim() || `${String(k + 1).padStart(3, "0")} ${slot.name}`.toLowerCase().includes(query.trim().toLowerCase()))
  );
  return (
    <div className="af-presets flex flex-col gap-2">
      {standalone && (
        <div className="nam-preset-search">
          <Search size={14} aria-hidden />
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a preset…" aria-label="Find a preset" />
        </div>
      )}
      <div className="af-slot-count flex h-8 items-center justify-between px-1 text-[12px] tabular-nums text-slate-400">
        <span>
          {used} of {list.length} slots in use
        </span>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" className="accent-sky-500" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
          Show empty slots
        </label>
      </div>
      <ul className="af-preset-list flex max-h-[460px] flex-col gap-0.5 overflow-y-auto pr-1" aria-label="Presets">
        {!visible.length && <li className="nam-no-results">No matching presets.</li>}
        {visible.map(({ slot, k }) => (
            <SlotRow
              key={k}
              k={k}
              slot={slot}
              current={k === view.preset}
              onOpen={canSelect(slot) ? () => load(k) : undefined}
              title={slot.state === "empty" ? "Keep the current sound and select this slot for saving in the editor" : undefined}
              extra={k === view.preset && edited && view.transport !== "simulated pedal" ? <span title="Changed since loaded or stored" className="ml-auto size-1.5 shrink-0 rounded-full bg-amber-400" /> : undefined}
            >
              <RowMenu>
                <DropdownMenuItem disabled={!canSelect(slot)} onSelect={() => load(k)}>
                  <FolderUp />
                  {slot.state === "empty" ? "Select empty slot" : "Load"}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!editable}
                  onSelect={() =>
                    (slot.state === "empty" || confirm(`Replace preset ${k + 1} "${slot.name.trim()}" with what is on screen?`)) &&
                    void s.storePreset(k)
                  }
                >
                  <Save />
                  Store what is on screen here
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={slot.state !== "ok"}
                  onSelect={() =>
                    setAsk({
                      title: `Rename preset ${k + 1}`,
                      text: "Up to 12 characters.",
                      value: slot.name.trim(),
                      kind: "name",
                      run: (v) => (k === view.preset ? void s.renameCurrent(v).then(() => s.storePreset(k)) : void s.renameStored(k, v)),
                    })
                  }
                >
                  <Pencil />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={slot.state === "empty"}
                  onSelect={() =>
                    setAsk({
                      title: `Copy preset ${k + 1}`,
                      text: "To which slot (1 to 128)? What is there is replaced.",
                      value: String((list.findIndex((x, i) => i > k && x.state === "empty") + 1) || k + 2),
                      kind: "slot",
                      run: (v) => {
                        const to = Number(v) - 1;
                        if (list[to]?.state !== "empty" && !confirm(`Slot ${to + 1} holds "${list[to].name.trim()}". Replace it?`)) return;
                        void s.copyPreset(k, to);
                      },
                    })
                  }
                >
                  <Copy />
                  Copy to another slot
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  danger
                  disabled={slot.state === "empty"}
                  onSelect={() => confirm(`Erase preset ${k + 1}? This cannot be undone.`) && void s.erasePreset(k)}
                >
                  <Trash2 />
                  Erase
                </DropdownMenuItem>
              </RowMenu>
            </SlotRow>
          ))}
      </ul>
      <div className="flex items-center px-1">
        <MatchLevelsButton />
      </div>
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}

// ------------------------------------------------------------------ cabinets and models
function useBankParam(bank: "cab" | "nam" | "room") {
  const p = getChain().units.find((u) => u.slot?.bank === bank)?.slot?.param;
  return { param: p, value: useParam(p?.index) };
}

function Cabinets() {
  const s = getSession();
  const view = useView();
  const editable = useEditable();
  const { param, value } = useBankParam("cab");
  const [ask, setAsk] = React.useState<React.ComponentProps<typeof AskDialog>["ask"]>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [prefer, setPrefer] = React.useState<number | undefined>();
  const input = React.useRef<HTMLInputElement>(null);
  const list = view.cabs;
  const pick = (k?: number) => {
    setPrefer(k);
    input.current?.click();
  };
  if (!list) return <p className="px-2 py-6 text-center text-[13px] text-slate-500">Reading the cabinet slots...</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1 text-[12px] tabular-nums text-slate-400">
        <span className="whitespace-nowrap">
          {list.filter((x) => x.state !== "empty").length} of {list.length} slots in use
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={view.phase !== "connected" && view.phase !== "mismatch"}
          onClick={() => pick()}
          title="A WAV impulse response or an .afcb file"
        >
          <Plus />
          Add a cabinet
        </Button>
      </div>
      <ul className="flex max-h-[460px] flex-col gap-0.5 overflow-y-auto pr-1">
        {list.map((slot, k) =>
          slot.state === "empty" && k !== value ? null : (
            <SlotRow
              key={k}
              k={k}
              slot={slot}
              current={k === value}
              onOpen={param && editable && slot.state === "ok" ? () => s.setParam(param.index, k) : undefined}
              extra={k === value ? <span className="ml-auto shrink-0 text-[11px] text-sky-300">in use</span> : undefined}
            >
              <RowMenu>
                <DropdownMenuItem disabled={!editable || !param || slot.state !== "ok"} onSelect={() => param && s.setParam(param.index, k)}>
                  <FolderUp />
                  Use in this preset
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => pick(k)}>
                  <Upload />
                  Replace with a file
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={slot.state !== "ok"}
                  onSelect={async () => {
                    const cab = await s.exportCab(k);
                    if (cab) download(`${cab.name.trim() || `cab-${k + 1}`}.afcb`, writeAfcb(cab), "application/octet-stream");
                  }}
                >
                  <Download />
                  Save as an .afcb file
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={slot.state !== "ok"}
                  onSelect={() =>
                    setAsk({
                      title: `Rename cabinet ${k + 1}`,
                      text: renameText(s.renamesAtOnce, "about 1 s", true),
                      value: slot.name.trim(),
                      kind: "name",
                      run: (v) => void s.renameBig("cab", k, v),
                    })
                  }
                >
                  <Pencil />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem danger onSelect={() => confirm(`Erase cabinet slot ${k + 1}?`) && void s.eraseBig("cab", k)}>
                  <Trash2 />
                  Erase
                </DropdownMenuItem>
              </RowMenu>
            </SlotRow>
          )
        )}
      </ul>
      <input
        ref={input}
        type="file"
        accept=".wav,.afcb,audio/wav"
        className="hidden"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
      <CabUploadDialog file={file} prefer={prefer} onClose={() => setFile(null)} />
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}

/** The heads of the models in the slots: their kind and levels (two short reads a model). */
function useNamHeads(list: Slot[] | null) {
  const s = getSession();
  const [heads, setHeads] = React.useState<Map<string, NamHead | null>>(new Map());
  const key = (list ?? []).map((x, k) => (x.state === "ok" ? `${k}:${x.name}` : "")).join("|");
  React.useEffect(() => {
    let live = true;
    void (async () => {
      for (const [k, x] of (list ?? []).entries()) {
        if (x.state !== "ok" || heads.has(`${k}:${x.name}`)) continue;
        const w = await s.readNamHead(k);
        if (!live) return;
        setHeads((m) => new Map(m).set(`${k}:${x.name}`, w ? decodeHead(w) : null));
      }
    })();
    return () => {
      live = false;
    };
    // the key says what is in the slots
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return heads;
}

function Models() {
  const s = getSession();
  const view = useView();
  const editable = useEditable();
  const { param, value: slotNumber } = useBankParam("nam");
  const engine = s.schema.param("nam.engine");
  const value = useParam(engine?.index) === 0 ? slotNumber : undefined;
  const selectModel = (k: number) => {
    if (!param) return;
    s.setParam(param.index, k);
    if (engine) s.setParam(engine.index, 0);
  };
  const [ask, setAsk] = React.useState<React.ComponentProps<typeof AskDialog>["ask"]>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [prefer, setPrefer] = React.useState<number | undefined>();
  const input = React.useRef<HTMLInputElement>(null);
  const list = view.nams;
  const heads = useNamHeads(list);
  const pick = (k?: number) => {
    setPrefer(k);
    input.current?.click();
  };
  if (!list) return <p className="px-2 py-6 text-center text-[13px] text-slate-500">Reading the model slots...</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1 text-[12px] tabular-nums text-slate-400">
        <span className="whitespace-nowrap">
          {list.filter((x) => x.state !== "empty").length} of {list.length} slots in use
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={view.phase !== "connected" && view.phase !== "mismatch"}
          onClick={() => pick()}
          title="A .nam file: A2-Full or A2-Lite, 48 kHz"
        >
          <Plus />
          Add an amp model
        </Button>
      </div>
      <ul className="flex max-h-[460px] flex-col gap-0.5 overflow-y-auto pr-1">
        {list.map((slot, k) => {
          if (slot.state === "empty" && k !== value) return null;
          const h = heads.get(`${k}:${slot.name}`);
          // a side of a room response: taken by it, not a model
          const side = slot.state === "room" ? roomSide(s.schema, k) : null;
          return (
            <SlotRow
              key={k}
              k={k}
              slot={slot}
              current={k === value}
              text={side ? sideText(s.schema, list, k) : undefined}
              title={side ? `Taken by room IR ${side.place + 1} (its ${SIDE_NAMES[side.side]} side): see Room IRs` : undefined}
              onOpen={param && editable && slot.state === "ok" ? () => selectModel(k) : undefined}
              extra={
                <span className="ml-auto flex shrink-0 items-center gap-2 text-[11px]">
                  {h && (
                    <span className="text-slate-500" title={h.shift ? shortenedText(h.shift) : undefined}>
                      {modelKind(h.channels)}
                      {h.shift ? ", shortened" : ""}
                    </span>
                  )}
                  {k === value && <span className="text-sky-300">in use</span>}
                </span>
              }
            >
              <RowMenu>
                <DropdownMenuItem disabled={!editable || !param || slot.state !== "ok"} onSelect={() => selectModel(k)}>
                  <FolderUp />
                  Use in this preset
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => pick(k)}>
                  <Upload />
                  Replace with a .nam file
                </DropdownMenuItem>
                {/* (a Room side: renamed with its response, in Room IRs) */}
                <DropdownMenuItem
                  disabled={slot.state !== "ok"}
                  onSelect={() =>
                    setAsk({
                      title: `Rename amp model ${k + 1}`,
                      text: renameText(s.renamesAtOnce, "about 15 s", true),
                      value: slot.name.trim(),
                      kind: "name",
                      run: (v) => void s.renameBig("nam", k, v),
                    })
                  }
                >
                  <Pencil />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  danger
                  onSelect={() =>
                    confirm(
                      side
                        ? `Model slot ${k + 1} holds the ${SIDE_NAMES[side.side]} side of room IR ${side.place + 1} "${slot.name.trim()}". Erase it? That response is then not whole and the Room IR is silent with it.`
                        : `Erase model slot ${k + 1}?`
                    ) && void s.eraseBig("nam", k)
                  }
                >
                  <Trash2 />
                  Erase
                </DropdownMenuItem>
              </RowMenu>
            </SlotRow>
          );
        })}
      </ul>
      <input
        ref={input}
        type="file"
        accept=".nam,application/json"
        className="hidden"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
      <NamUploadDialog file={file} prefer={prefer} onClose={() => setFile(null)} />
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}

// ------------------------------------------------------------------ the Room IR's responses
function Rooms() {
  const s = getSession();
  const view = useView();
  const editable = useEditable();
  const { param, value } = useBankParam("room");
  const [file, setFile] = React.useState<File | null>(null);
  const [prefer, setPrefer] = React.useState<number | undefined>();
  const [ask, setAsk] = React.useState<React.ComponentProps<typeof AskDialog>["ask"]>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const list = view.rooms;
  const pick = (r?: number) => {
    setPrefer(r);
    input.current?.click();
  };
  if (!list) return <p className="px-2 py-6 text-center text-[13px] text-slate-500">Reading the room IRs...</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-8 items-center justify-between px-1 text-[12px] tabular-nums text-slate-400">
        <span>
          {list.filter((x) => x.whole).length} of {list.length} places in use
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={view.phase !== "connected" && view.phase !== "mismatch"}
          onClick={() => pick()}
          title="A WAV or AIFF impulse response of a room, or a .rir file"
        >
          <Plus />
          Add a room IR
        </Button>
      </div>
      <ul className="flex max-h-[460px] flex-col gap-0.5 overflow-y-auto pr-1">
        {list.map((x) => {
          const r = x.place;
          const empty = x.states.every((st) => st === "empty");
          return (
            <SlotRow
              key={r}
              k={r}
              slot={{ state: x.whole ? "ok" : empty ? "empty" : "not whole", name: x.name }}
              text={placeText(x)}
              title={placeTrouble(x) || undefined}
              current={r === value}
              onOpen={param && editable && x.whole ? () => s.setParam(param.index, r) : undefined}
              extra={r === value ? <span className="ml-auto shrink-0 text-[11px] text-sky-300">in use</span> : undefined}
            >
              <RowMenu>
                <DropdownMenuItem disabled={!editable || !param || !x.whole} onSelect={() => param && s.setParam(param.index, r)}>
                  <FolderUp />
                  Use in this preset
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => pick(r)}>
                  <Upload />
                  Replace with a file
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!x.whole}
                  onSelect={() =>
                    setAsk({
                      title: `Rename room IR ${r + 1}`,
                      text: renameText(s.renamesAtOnce, "both sides, about 35 s", false),
                      value: x.name,
                      kind: "name",
                      run: (v) => void s.renameRoom(r, v),
                    })
                  }
                >
                  <Pencil />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  danger
                  disabled={!x.states.includes("room")}
                  onSelect={() => confirm(`Erase room IR ${r + 1}${x.whole ? ` "${x.name}"` : ""}? Both its sides go; a model in its slots stays.`) && void s.eraseRoom(r)}
                >
                  <Trash2 />
                  Erase
                </DropdownMenuItem>
              </RowMenu>
            </SlotRow>
          );
        })}
      </ul>
      <input
        ref={input}
        type="file"
        accept=".wav,.aif,.aiff,.aifc,.rir,audio/wav,audio/aiff"
        className="hidden"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
      <RoomUploadDialog file={file} prefer={prefer} onClose={() => setFile(null)} />
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}

// ------------------------------------------------------------------ everything
export function BackupRestore() {
  const s = getSession();
  const view = useView();
  const input = React.useRef<HTMLInputElement>(null);
  const can = view.phase === "connected" || view.phase === "mismatch";
  const busy = view.jobs.some((j) => /^(Backing up|Restoring)/.test(j.label));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={!can || busy}
        title="Back up all presets, settings, cabinets, amp models and room IRs"
        onClick={async () => {
          const data = await s.backupAll();
          if (data) download(`amplifire-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data) + "\n", "application/json");
        }}
      >
        <Download />
        Back up
      </Button>
      <Button size="sm" variant="secondary" disabled={!can || busy} onClick={() => input.current?.click()} title="Restore a pedal backup from a file">
        <Upload />
        Restore…
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            const data = asBackup(JSON.parse(await f.text()));
            const n = Object.keys(data.presets).length;
            const c = Object.keys(data.cabs).length;
            // the Room IR's sides are model records of their own magic: counted as responses
            const magic = s.schema.proto.bank.magic_room;
            const sides = Object.values(data.nams).filter((w) => magic !== undefined && w[0] >>> 0 === magic >>> 0).length;
            const m = Object.keys(data.nams).length - sides;
            const rooms = sides ? `, ${sides / 2} room IR${sides === 2 ? "" : "s"}` : "";
            const other = data.schema_hash >>> 0 !== s.schema.hash ? "\n\nIt was made under another schema: values go by their parameters' names, and what is missing takes its default." : "";
            if (
              confirm(
                `Restore ${n} presets, ${c} cabinets, ${m} models${rooms}${data.settings ? " and the settings" : ""} from ${f.name}? Each replaces what is in its slot now.${other}`
              )
            )
              void s.restoreAll(data);
          } catch (err) {
            s.notify("error", err instanceof Error ? err.message : String(err));
          }
        }}
      />
    </div>
  );
}

export function Library() {
  const standalone = useStandaloneEditor();
  const [tab, setTab] = React.useState("presets");
  // the Room IR's responses: a tab of their own where the pedal's schema has the block
  const rooms = !!roomOf(getSession().schema);
  const tabs = [
    ["presets", "Presets"],
    ["cabs", "Cabinets"],
    ["nams", "Amp models"],
    ...(rooms ? [["rooms", "Room IRs"]] : []),
  ];
  return (
    <Tabs value={tab} onValueChange={setTab} className="af-library flex min-w-0 flex-col gap-2 border border-slate-800 bg-slate-900 p-3">
      {standalone && <h2 className="nam-library-heading">Library</h2>}
      <TabsList aria-label="Library" className={cn("grid h-9 rounded-none border-b border-slate-700 bg-transparent p-0", rooms ? "grid-cols-4" : "grid-cols-3")}>
        {tabs.map(([v, label]) => (
          <TabsTrigger key={v} value={v} className="h-9 rounded-none border-b-2 border-transparent px-1 text-[12px] data-[state=active]:border-sky-400 data-[state=active]:bg-transparent data-[state=active]:shadow-none">
            {standalone ? ({ presets: "Presets", cabs: "Cabs", nams: "Amps", rooms: "Rooms" } as Record<string, string>)[v] : label}
          </TabsTrigger>
        ))}
      </TabsList>
      {/* all stay mounted: a list keeps its scroll place and its options between tabs */}
      <TabsContent value="presets" forceMount className="mt-0 data-[state=inactive]:hidden">
        <Presets />
      </TabsContent>
      <TabsContent value="cabs" forceMount className="mt-0 data-[state=inactive]:hidden">
        <Cabinets />
      </TabsContent>
      <TabsContent value="nams" forceMount className="mt-0 data-[state=inactive]:hidden">
        <Models />
      </TabsContent>
      {rooms && (
        <TabsContent value="rooms" forceMount className="mt-0 data-[state=inactive]:hidden">
          <Rooms />
        </TabsContent>
      )}
      <div className="border-t border-slate-800 pt-2">
        <BackupRestore />
      </div>
    </Tabs>
  );
}
