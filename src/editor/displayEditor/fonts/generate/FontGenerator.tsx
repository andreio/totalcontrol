// Make a display font: pick a typeface, a size and the characters, see the
// result as the display will draw it, add it to the project. The body of a
// dialog; whoever mounts it supplies the frame and what "add" does.

import React from "react";
import { FileUp, TriangleAlert } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { drawGlyphs } from "../atlas";
import { CharacterSet } from "./charsets";
import { defaultFontName, GeneratedFont, generateFont } from "./generate";
import { atlasFromZi } from "./preview";
import { suggestFontOptions } from "./suggest";
import { BUILT_IN_FAMILIES, BuiltInFamily, loadTypeface, releaseTypeface, resolvedFamily, Typeface } from "./typeface";

export type FontGeneratorResult = {
  /** A name for the file, ending in ".zi" (what `addFont` wants as `fileName`). */
  fileName: string;
  /** The `.zi` file. */
  bytes: Uint8Array;
};

export type FontGeneratorProps = {
  /** "Add to project" was pressed. A promise keeps the button busy; a rejection is shown as the error. */
  onAdd: (font: FontGeneratorResult) => void | Promise<void>;
  /** Shows a Cancel button. */
  onCancel?: () => void;
  /** Families offered without a file. Default: the stacks the block art draws labels with. */
  families?: readonly BuiltInFamily[];
  /** Where the controls start. */
  initial?: {
    /** A `family` of `families` (or its label). */
    family?: string;
    weight?: number;
    /** Font height in pixels. */
    height?: number;
    characters?: "ascii" | "latin1" | "custom";
    /** The characters of "custom". */
    chars?: string;
    antialias?: boolean;
    letterSpacing?: number;
    /** The preview text. */
    sample?: string;
    /**
     * A label of the block art to match: the lettering's size in pixels (the
     * art's `LabelBox.size`) and the height of the text's box. The font is
     * then made with `suggestFontOptions`, letters as large as the art's and
     * capitals centred as the art centres them, until another height is typed.
     */
    match?: { size: number; boxHeight?: number; what?: string };
  };
  /** Names of the project's fonts, to warn about a second one of the same name. */
  takenNames?: readonly string[];
  className?: string;
};

const WEIGHTS = [
  { value: 300, label: "Light" },
  { value: 400, label: "Regular" },
  { value: 500, label: "Medium" },
  { value: 600, label: "Semibold" },
  { value: 700, label: "Bold" },
  { value: 800, label: "Heavy" },
];

const SIZES = [16, 20, 24, 32, 40, 48, 64];

const QUICK_SETS = [
  { label: "0-9", chars: "0123456789" },
  { label: "A-Z", chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
  { label: "a-z", chars: "abcdefghijklmnopqrstuvwxyz" },
  { label: ".,:;!?", chars: ".,:;!?-+%/()#" },
];

const DEFAULT_SAMPLE = "Preset 12 Clean Jazz 120 bpm";

const field =
  "h-7 w-full min-w-0 rounded-md border border-slate-700 bg-slate-950 px-2 text-[13px] text-slate-100 outline-none transition-colors placeholder:text-slate-500 hover:border-slate-600 focus:border-sky-500 disabled:cursor-not-allowed disabled:opacity-50";
const button =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sky-400 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5";
const chip =
  "h-6 rounded-md border border-slate-700 px-1.5 text-xs tabular-nums text-slate-300 outline-none transition-colors hover:border-slate-500 hover:text-slate-100 focus-visible:border-sky-500 data-[on=true]:border-sky-500 data-[on=true]:bg-sky-500/10 data-[on=true]:text-sky-300";
const selectTrigger = cn(field, "flex items-center justify-between shadow-none focus:ring-0");
const selectContent = "border-slate-700 bg-slate-900 text-[13px] text-slate-100 shadow-xl shadow-black/50";
const selectItem = "rounded-md text-[13px] focus:bg-slate-800 focus:text-slate-100";

const Row = ({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) => (
  <div className="grid grid-cols-[92px_minmax(0,1fr)] items-start gap-x-3">
    <span className="pt-1.5 text-xs text-slate-400">{label}</span>
    <div className="min-w-0">
      {children}
      {hint && <p className="mt-1 text-xs leading-snug text-slate-500">{hint}</p>}
    </div>
  </div>
);

const bytesText = (count: number) =>
  count < 1024 ? `${count} bytes` : `${count.toLocaleString("en-US")} bytes (${(count / 1024).toFixed(count < 10240 ? 1 : 0)} KB)`;

const characterNames = (codes: readonly number[]) => {
  const shown = codes.slice(0, 12).map((code) => (code > 0x20 && code !== 0xa0 && code !== 0xad ? String.fromCodePoint(code) : `U+${code.toString(16).toUpperCase().padStart(4, "0")}`));
  return shown.join(" ") + (codes.length > shown.length ? ` and ${codes.length - shown.length} more` : "");
};

/** One line of text drawn with a generated font's own glyphs, one canvas pixel per font pixel. */
const Sample = ({ font, text, dark, zoom }: { font: GeneratedFont | null; text: string; dark: boolean; zoom: number }) => {
  const frame = React.useRef<HTMLDivElement>(null);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setWidth(Math.floor(element.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const atlas = React.useMemo(() => (font ? atlasFromZi(font.font) : null), [font]);
  const height = (font?.height ?? 16) + 8;
  const pixels = Math.max(1, Math.ceil(width / zoom));
  React.useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, pixels, height);
    if (!atlas) return;
    const codes = Array.from(text, (character) => character.codePointAt(0) ?? 0);
    drawGlyphs(context, atlas, codes, 6, 4, dark ? "#ffffff" : "#000000", 0);
  }, [atlas, text, pixels, height, dark]);
  return (
    <div
      ref={frame}
      data-font-preview={dark ? "dark" : "light"}
      className={cn("overflow-hidden rounded-md border", dark ? "border-slate-800 bg-black" : "border-slate-300 bg-white")}
      style={{ height: height * zoom }}
    >
      <canvas
        ref={canvas}
        width={pixels}
        height={height}
        className="block"
        style={{ width: pixels * zoom, height: height * zoom, imageRendering: "pixelated" }}
      />
    </div>
  );
};

/**
 * The font generator. Everything on show is drawn from the generated glyphs,
 * not by the browser: the preview is the font. Not mounted anywhere by
 * itself; put it in a dialog.
 */
export const FontGenerator = ({ onAdd, onCancel, families = BUILT_IN_FAMILIES, initial, takenNames, className }: FontGeneratorProps) => {
  const startFamily = Math.max(0, families.findIndex((f) => f.family === initial?.family || f.label === initial?.family));
  const [familyIndex, setFamilyIndex] = React.useState(startFamily);
  const [fileFace, setFileFace] = React.useState<Typeface | null>(null);
  const [weight, setWeight] = React.useState(initial?.weight ?? 400);
  const [height, setHeight] = React.useState(initial?.height ?? 24);
  const [heightText, setHeightText] = React.useState(String(initial?.height ?? 24));
  const [charset, setCharset] = React.useState<"ascii" | "latin1" | "custom">(initial?.characters ?? "ascii");
  const [chars, setChars] = React.useState(initial?.chars ?? "0123456789");
  const [antialias, setAntialias] = React.useState(initial?.antialias ?? true);
  const [spacing, setSpacing] = React.useState(initial?.letterSpacing ?? 0);
  const [name, setName] = React.useState<string | null>(null);
  const [sample, setSample] = React.useState(initial?.sample ?? DEFAULT_SAMPLE);
  const [match, setMatch] = React.useState(initial?.match ?? null);
  const [zoom, setZoom] = React.useState(1);
  const [typeface, setTypeface] = React.useState<Typeface | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [addError, setAddError] = React.useState<string | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);

  // A file's face lives in the document until this goes away or another file takes its place.
  React.useEffect(() => () => releaseTypeface(fileFace), [fileFace]);

  const family = families[familyIndex] ?? BUILT_IN_FAMILIES[0];
  const variable = fileFace?.file?.weightRange;
  React.useEffect(() => {
    if (fileFace) {
      setTypeface(variable ? { ...fileFace, weight: Math.min(variable[1], Math.max(variable[0], weight)) } : fileFace);
      return;
    }
    let stale = false;
    loadTypeface({ family: family.family, weight })
      .then((loaded) => {
        if (!stale) setTypeface({ ...loaded, label: family.label });
      })
      .catch(() => {
        if (!stale) setTypeface({ family: family.family, weight, label: family.label });
      });
    return () => {
      stale = true;
    };
  }, [fileFace, variable, family.family, family.label, weight]);

  const drawnWith = React.useMemo(() => (fileFace ? null : resolvedFamily(family.family)), [fileFace, family.family]);

  const characters = React.useMemo<CharacterSet>(() => (charset === "custom" ? { chars } : charset), [charset, chars]);
  // Matching a label: the size and the line come from the label, not from the height box.
  const matched = React.useMemo(() => {
    if (!typeface || !match) return null;
    try {
      return suggestFontOptions({ typeface, size: match.size, measure: "em", boxHeight: match.boxHeight, characters, antialias });
    } catch {
      return null;
    }
  }, [typeface, match, characters, antialias]);
  const automaticName = typeface ? (matched ? (matched.options.name ?? defaultFontName(typeface, matched.height)) : defaultFontName(typeface, height)) : "";
  const fontName = name ?? automaticName;

  const { font, error } = React.useMemo((): { font: GeneratedFont | null; error: string | null } => {
    if (!typeface) return { font: null, error: null };
    try {
      if (matched) return { font: generateFont({ ...matched.options, letterSpacing: spacing, name: fontName }), error: null };
      return { font: generateFont({ typeface, height, characters, antialias, letterSpacing: spacing, name: fontName }), error: null };
    } catch (problem) {
      return { font: null, error: problem instanceof Error ? problem.message : String(problem) };
    }
  }, [typeface, matched, height, characters, antialias, spacing, fontName]);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setLoadError(null);
    try {
      const loaded = await loadTypeface(file);
      setFileFace(loaded);
      if (loaded.file?.weightRange) setWeight(Math.round(loaded.weight ?? 400));
    } catch (problem) {
      setLoadError(`${file.name}: ${problem instanceof Error ? problem.message : String(problem)}`);
    }
  };

  const commitHeight = (text: string) => {
    const value = Math.round(Number(text));
    const next = Number.isFinite(value) && value > 0 ? Math.min(255, Math.max(6, value)) : height;
    // A height of the user's own is no longer the label's.
    if (match && next !== (matched?.height ?? next)) setMatch(null);
    setHeight(next);
    setHeightText(String(next));
  };
  // While a label is matched the height box shows the height that gives.
  const matchedHeight = matched?.height;
  React.useEffect(() => {
    if (matchedHeight === undefined) return;
    setHeight(matchedHeight);
    setHeightText(String(matchedHeight));
  }, [matchedHeight]);

  const add = async () => {
    if (!font) return;
    setBusy(true);
    setAddError(null);
    try {
      await onAdd({ fileName: font.fileName, bytes: font.bytes });
    } catch (problem) {
      setAddError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  };

  const taken = font !== null && (takenNames ?? []).includes(font.name);
  const notes: string[] = [];
  if (font) {
    if (font.missing.length > 0 && charset === "custom") notes.push(`Not in this typeface, left out: ${characterNames(font.missing)}.`);
    const blank = font.missing.filter((code) => code < 0x7f || code > 0x9f);
    if (blank.length > 0 && charset !== "custom") notes.push(`Not in this typeface, left blank: ${characterNames(blank)}.`);
    if (font.clipped.length > 0) notes.push(`Cut off at the top or bottom of the ${font.height} px line: ${characterNames(font.clipped)}.`);
    if (taken) notes.push(`The project already has a font called ${font.name}.`);
  }

  return (
    <div data-font-generator className={cn("flex min-w-0 flex-col gap-4 text-[13px] text-slate-200", className)}>
      <div className="flex flex-col gap-2.5">
        <Row
          label="Typeface"
          hint={
            fileFace
              ? fileFace.file
                ? `From the file: ${fileFace.file.coverage.toLocaleString("en-US")} characters.`
                : "From the file. Its tables can't be read here (WOFF2), so sizes follow what the browser measures."
              : drawnWith && drawnWith !== family.label
                ? `Drawn with ${drawnWith}, as this computer has it.`
                : undefined
          }
        >
          <div className="flex gap-2">
            {fileFace ? (
              <div data-font-file className={cn(field, "flex items-center justify-between gap-2")}>
                <span className="truncate">{fileFace.label}</span>
                <button type="button" className="shrink-0 text-xs text-sky-400 outline-none hover:text-sky-300 focus-visible:underline" onClick={() => setFileFace(null)}>
                  Use a built-in one
                </button>
              </div>
            ) : (
              <Select value={String(familyIndex)} onValueChange={(value) => setFamilyIndex(Number(value))}>
                <SelectTrigger aria-label="Typeface" data-control="family" className={selectTrigger}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className={selectContent}>
                  {families.map((item, index) => (
                    <SelectItem key={item.label} value={String(index)} className={selectItem}>
                      <span style={{ fontFamily: item.family }}>{item.label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <button type="button" data-action="choose-file" className={cn(button, "h-7 shrink-0 border border-slate-700 text-slate-200 hover:border-slate-500")} onClick={() => fileInput.current?.click()}>
              <FileUp /> Font file
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".ttf,.otf,.ttc,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
              className="hidden"
              onChange={(event) => {
                void pickFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </div>
          {loadError && <p className="mt-1 text-xs text-red-400">{loadError}</p>}
        </Row>

        <Row label="Weight" hint={fileFace && !variable ? "A font file is one weight. For another, choose that weight's file." : undefined}>
          <Select value={String(weight)} disabled={fileFace !== null && !variable} onValueChange={(value) => setWeight(Number(value))}>
            <SelectTrigger aria-label="Weight" data-control="weight" className={cn(selectTrigger, "w-40")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectContent}>
              {(WEIGHTS.some((w) => w.value === weight) ? WEIGHTS : [{ value: weight, label: String(weight) }, ...WEIGHTS])
                .filter((w) => !variable || (w.value >= variable[0] && w.value <= variable[1]))
                .map((w) => (
                  <SelectItem key={w.value} value={String(w.value)} className={selectItem}>
                    {w.label} <span className="text-slate-500">{w.value}</span>
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </Row>

        <Row label="Height" hint="Every line of text in this font is this many pixels high.">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              aria-label="Height in pixels"
              data-control="height"
              className={cn(field, "w-16 tabular-nums")}
              inputMode="numeric"
              value={heightText}
              onChange={(event) => {
                setHeightText(event.target.value);
                const value = Math.round(Number(event.target.value));
                if (Number.isFinite(value) && value >= 6 && value <= 255) {
                  if (match && value !== matchedHeight) setMatch(null);
                  setHeight(value);
                }
              }}
              onBlur={(event) => commitHeight(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") commitHeight(event.currentTarget.value);
              }}
            />
            {SIZES.map((size) => (
              <button key={size} type="button" data-on={size === height} className={chip} onClick={() => commitHeight(String(size))}>
                {size}
              </button>
            ))}
          </div>
          {match && matched && (
            <p data-font-match className="mt-1 text-xs leading-snug text-sky-300">
              Made for {match.what ?? "the label"}: letters as large as the art's ({Math.round(match.size)} px), capitals{" "}
              {matched.capHeight} px high and centred as the art centres them
              {match.boxHeight !== undefined && matched.height >= Math.floor(match.boxHeight)
                ? `. The line is ${matched.height} px, all the text's ${match.boxHeight} px box has: the longest descenders may lose their ends`
                : ""}
              . Another height makes an ordinary font of that height.
            </p>
          )}
        </Row>

        <Row label="Characters">
          <Select value={charset} onValueChange={(value) => setCharset(value as typeof charset)}>
            <SelectTrigger aria-label="Characters" data-control="characters" className={selectTrigger}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectContent}>
              <SelectItem value="ascii" className={selectItem}>
                English letters, digits and signs <span className="text-slate-500">ASCII, 95</span>
              </SelectItem>
              <SelectItem value="latin1" className={selectItem}>
                Western European <span className="text-slate-500">Latin-1, 224</span>
              </SelectItem>
              <SelectItem value="custom" className={selectItem}>
                Only the ones I list <span className="text-slate-500">smallest</span>
              </SelectItem>
            </SelectContent>
          </Select>
          {charset === "custom" && (
            <div className="mt-1.5 flex flex-col gap-1.5">
              <input
                aria-label="The characters to include"
                data-control="chars"
                className={cn(field, "font-mono")}
                value={chars}
                placeholder="Type every character the text can show"
                spellCheck={false}
                onChange={(event) => setChars(event.target.value)}
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-slate-500">Add</span>
                {QUICK_SETS.map((set) => (
                  <button
                    key={set.label}
                    type="button"
                    className={chip}
                    onClick={() => setChars((now) => now + Array.from(set.chars).filter((c) => !now.includes(c)).join(""))}
                  >
                    {set.label}
                  </button>
                ))}
                <span className="text-xs text-slate-500">A space is always included.</span>
              </div>
            </div>
          )}
        </Row>

        <Row label="Edges">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
            <label className="flex items-center gap-2 text-slate-300">
              <Switch
                data-control="antialias"
                checked={antialias}
                onCheckedChange={setAntialias}
                className="data-[state=checked]:bg-sky-500 data-[state=unchecked]:bg-slate-700 [&>span]:bg-white"
              />
              Smooth <span className="text-slate-500">{antialias ? "8 levels" : "black and white, smaller"}</span>
            </label>
            <label className="flex items-center gap-2 text-slate-300">
              Letter spacing
              <input
                aria-label="Letter spacing in pixels"
                data-control="spacing"
                type="number"
                min={-4}
                max={32}
                className={cn(field, "w-14 tabular-nums")}
                value={spacing}
                onChange={(event) => setSpacing(Math.max(-4, Math.min(32, Math.round(Number(event.target.value) || 0))))}
              />
              <span className="text-slate-500">px</span>
            </label>
          </div>
        </Row>

        <Row label="Name" hint="What the project's font list calls it.">
          <input
            aria-label="Font name"
            data-control="name"
            className={field}
            value={fontName}
            maxLength={48}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => {
              if (name !== null && name.trim() === "") setName(null);
            }}
          />
        </Row>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <div className="flex items-center gap-2">
          <input
            aria-label="Preview text"
            data-control="sample"
            className={cn(field, "flex-1")}
            value={sample}
            placeholder="Text to try"
            onChange={(event) => setSample(event.target.value)}
          />
          {[1, 3].map((factor) => (
            <button key={factor} type="button" data-on={zoom === factor} className={chip} onClick={() => setZoom(factor)}>
              {factor}x
            </button>
          ))}
        </div>
        <Sample font={font} text={sample} dark zoom={zoom} />
        <Sample font={font} text={sample} dark={false} zoom={zoom} />
        {font ? (
          <p data-font-facts className="text-xs leading-relaxed text-slate-400">
            <span data-font-size className="font-medium text-slate-200">
              {bytesText(font.bytes.length)}
            </span>{" "}
            of the display's flash · {font.font.glyphs.length} characters · {font.encoding} · capitals {Math.round(font.capHeight)} px high
          </p>
        ) : (
          <p className="text-xs text-slate-500">{error ?? "Getting the typeface ready…"}</p>
        )}
        {notes.map((note) => (
          <p key={note} data-font-note className="flex items-start gap-1.5 text-xs leading-snug text-amber-300">
            <TriangleAlert className="mt-px size-3.5 shrink-0" />
            <span className="min-w-0 break-words">{note}</span>
          </p>
        ))}
      </div>

      {addError && (
        <p data-font-error className="text-xs leading-snug text-red-400">
          {addError}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <button type="button" className={cn(button, "text-slate-300 hover:bg-slate-800 hover:text-slate-100")} onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="button" data-action="add-generated-font" disabled={!font || busy} className={cn(button, "bg-sky-500 text-slate-950 hover:bg-sky-400")} onClick={() => void add()}>
          {busy ? "Adding…" : "Add to project"}
        </button>
      </div>
    </div>
  );
};
