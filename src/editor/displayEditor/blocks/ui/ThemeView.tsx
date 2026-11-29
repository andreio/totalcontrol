// The project's theme: the colours, corners, spacing and lettering every block
// the editor draws is made from. Chosen once; a change redraws them all, here
// and on the pages, and is one undo step.

import React from "react";
import { Check, Keyboard, Lightbulb, MonitorSmartphone, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DisplayPage, DisplayProject } from "../../api";
import type { Doc } from "../../document";
import { headingClass, TooltipProvider } from "../../inspector/ui";
import { drawPage, FontProvider } from "../../render";
import { DEFAULT_THEME, defaultLook, drawBackdrop, THEME_FIELDS, THEMES } from "../art";
import { BlockArt } from "../art/BlockArt";
import type { ArtRequest, BlockKind, BlockLook, BlockState, Theme } from "../art/types";
import { keyboardPagesOf, themeKeyboard } from "../keyboardTheme";
import { readPageBlocks, stableJson, themeOf } from "../storage";
import { LookFields } from "./fields";
import { applyTheme, isDrawn } from "./ops";
import { litPage } from "./preview";
import type { BlockTools } from "./useBlockTools";

type Props = {
  project: DisplayProject;
  doc: Doc;
  tools: BlockTools;
  fontProvider?: FontProvider;
  /** Show the display's own colours. */
  display: boolean;
  onDisplay: (display: boolean) => void;
  /** Take the changed document; calls with the same key share an undo step until `onEditEnd`. */
  onApply: (doc: Doc, key?: string) => void;
  onEditEnd: () => void;
  onShowPage: (pageIndex: number) => void;
};

const request = (theme: Theme, kind: BlockKind, look: BlockLook, width: number, height: number, state: BlockState = "normal", value?: number): ArtRequest => ({
  kind,
  look: { ...defaultLook(kind, theme), ...look },
  theme,
  state,
  width,
  height,
  ...(value === undefined ? {} : { value }),
});

/** A small board of blocks, for themes to be judged by when no page has drawn blocks yet. */
const SAMPLE: { kind: BlockKind; look: BlockLook; x: number; y: number; w: number; h: number; state?: BlockState; value?: number }[] = [
  { kind: "header", look: { label: "Total Control", options: ["Bank:B 04", "Tempo:120"] }, x: 0, y: 0, w: 480, h: 40 },
  { kind: "button", look: { label: "", icon: "edit", variant: "ghost" }, x: 4, y: 46, w: 56, h: 46 },
  { kind: "button", look: { label: "", icon: "copy", variant: "ghost" }, x: 62, y: 46, w: 56, h: 46 },
  { kind: "button", look: { label: "", icon: "up", variant: "ghost" }, x: 120, y: 46, w: 56, h: 46 },
  { kind: "button", look: { label: "", icon: "down", variant: "ghost" }, x: 178, y: 46, w: 56, h: 46, state: "pressed" },
  { kind: "segmented", look: { options: ["Clean", "Drive", "Lead"] }, x: 244, y: 49, w: 232, h: 40, state: "on", value: 1 },
  { kind: "tile", look: { label: "Clean", labelLive: false, variant: "badge", caption: "1" }, x: 4, y: 98, w: 116, h: 40 },
  { kind: "tile", look: { label: "Crunch", labelLive: false, variant: "badge", caption: "2" }, x: 122, y: 98, w: 116, h: 40 },
  { kind: "tile", look: { label: "Lead solo", labelLive: false, variant: "badge", caption: "3" }, x: 240, y: 98, w: 116, h: 40, state: "on" },
  { kind: "tile", look: { label: "Ambient", labelLive: false, variant: "badge", caption: "4" }, x: 358, y: 98, w: 118, h: 40 },
  { kind: "toggle", look: { label: "Comp" }, x: 4, y: 144, w: 76, h: 52, state: "on" },
  { kind: "toggle", look: { label: "Drive" }, x: 82, y: 144, w: 76, h: 52 },
  { kind: "toggle", look: { label: "Mod" }, x: 160, y: 144, w: 76, h: 52 },
  { kind: "toggle", look: { label: "Delay" }, x: 238, y: 144, w: 76, h: 52, state: "on" },
  { kind: "button", look: { label: "Tap", icon: "metronome", tone: "accent" }, x: 320, y: 144, w: 156, h: 52 },
  { kind: "stepper", look: { label: "120", labelLive: false, caption: "Tempo" }, x: 4, y: 204, w: 150, h: 44 },
  // Nearly full, so that the warning and the danger colour near its top show too.
  { kind: "meter", look: { zones: true }, x: 164, y: 216, w: 150, h: 20, value: 0.95 },
  { kind: "button", look: { label: "Store", variant: "filled", tone: "accent" }, x: 372, y: 204, w: 104, h: 44 },
  { kind: "banner", look: { label: "Preset stored" }, x: 4, y: 252, w: 472, h: 20 },
];

const Backdrop = ({ theme, width, height }: { theme: Theme; width: number; height: number }) => {
  const ref = React.useRef<HTMLCanvasElement>(null);
  React.useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (context) drawBackdrop(context, theme, width, height);
  }, [theme, width, height]);
  return <canvas ref={ref} width={width} height={height} className="absolute inset-0" />;
};

/** The sample board in a theme, at `scale` screen pixels per display pixel. */
const SampleBoard = ({ theme, scale, display }: { theme: Theme; scale: number; display: boolean }) => (
  <div data-theme-sample className="relative overflow-hidden rounded-md ring-1 ring-slate-700" style={{ width: 480 * scale, height: 272 * scale }}>
    <div className="absolute left-0 top-0 origin-top-left" style={{ width: 480, height: 272, transform: `scale(${scale})` }}>
      <Backdrop theme={theme} width={480} height={272} />
      {SAMPLE.map((item, index) => (
        <span key={index} className="absolute" style={{ left: item.x, top: item.y }}>
          <BlockArt request={request(theme, item.kind, item.look, item.w, item.h, item.state, item.value)} ground="none" display={display} />
        </span>
      ))}
    </div>
  </div>
);

/** One of the project's pages as the theme draws it. */
const PageView = ({
  project,
  page,
  images,
  fontProvider,
  scale,
  pressed,
}: {
  project: DisplayProject;
  page: DisplayPage;
  images: BlockTools["preview"]["images"];
  fontProvider?: FontProvider;
  scale: number;
  pressed: number[];
}) => {
  const ref = React.useRef<HTMLCanvasElement>(null);
  React.useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (context) drawPage(context, page, project.width, project.height, images, project.fonts, { fontProvider, pressed, hints: false });
  }, [page, project.width, project.height, project.fonts, images, fontProvider, pressed]);
  return (
    <canvas
      ref={ref}
      width={project.width}
      height={project.height}
      className="rounded-md ring-1 ring-slate-700"
      style={{ width: project.width * scale, height: project.height * scale, imageRendering: Number.isInteger(scale) ? "pixelated" : undefined }}
    />
  );
};

const toggleButton = (on: boolean) =>
  cn(
    "flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
    on ? "border-sky-500/60 bg-sky-500/15 text-sky-100" : "border-slate-700 text-slate-300 hover:bg-slate-800"
  );

export const ThemeView = ({ project, doc, tools, fontProvider, display, onDisplay, onApply, onEditEnd, onShowPage }: Props) => {
  const stored = themeOf(doc);
  const theme = stored ?? DEFAULT_THEME;
  const [lit, setLit] = React.useState(false);
  const areaRef = React.useRef<HTMLDivElement>(null);
  const [room, setRoom] = React.useState(700);
  React.useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const measure = () => setRoom(area.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  const { ctx, preview } = tools;
  const drawnPages = doc.pages.map((page, index) => ({ page, index, blocks: readPageBlocks(page).blocks })).filter((entry) => entry.blocks.some(isDrawn));
  const drawnBlocks = drawnPages.reduce((sum, entry) => sum + entry.blocks.filter(isDrawn).length, 0);
  const wrapped = doc.pages.reduce((sum, page) => sum + readPageBlocks(page).blocks.filter((block) => !isDrawn(block)).length, 0);
  const scale = room >= 2 * project.width + 40 ? 2 : room >= project.width * 1.5 + 40 ? 1.5 : 1;

  const set = (next: Theme | null, key?: string) => {
    if (!ctx) return;
    onApply(applyTheme(doc, next, ctx), key);
  };
  const builtIn = THEMES.find((entry) => stableJson(entry) === stableJson(theme));
  const keyboards = keyboardPagesOf(doc);

  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={200}>
      <section data-view="theme" className="flex min-h-0 flex-1 overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
        <div className="flex w-[364px] shrink-0 flex-col overflow-y-auto border-r border-slate-800 p-4">
          <h1 className="text-base font-semibold text-slate-50">Theme</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
            Chosen once for the whole project. Every block the editor draws is made from it, so changing it here redraws
            them all; their pictures are made again at the next save, under the same picture ids.
          </p>

          <span className={cn(headingClass, "mt-4")}>Start from</span>
          <div className="mt-2 flex flex-col gap-1.5">
            {THEMES.map((entry) => {
              const active = builtIn === entry;
              return (
                <button
                  key={entry.name}
                  type="button"
                  data-theme={entry.name}
                  aria-pressed={active}
                  onClick={() => {
                    set(entry);
                    onEditEnd();
                  }}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border p-1.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                    active ? "border-sky-500/70 bg-sky-500/10" : "border-slate-800 hover:border-slate-600"
                  )}
                >
                  <span className="flex shrink-0 items-center gap-0.5 rounded-md p-1" style={{ background: entry.surface }}>
                    <BlockArt request={request(entry, "button", { label: "Edit" }, 46, 28)} ground="none" />
                    <BlockArt request={request(entry, "toggle", { label: "Fx" }, 40, 28, "on")} ground="none" />
                    <BlockArt request={request(entry, "tile", { label: "Solo", labelLive: false }, 58, 28, "on")} ground="none" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13px] text-slate-100">{entry.name}</span>
                  {active && <Check className="mr-1 size-4 shrink-0 text-sky-300" />}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between">
            <span className={headingClass}>Make it yours</span>
            {stored && (
              <button
                type="button"
                data-action="reset-theme"
                className="flex items-center gap-1 rounded text-[11px] text-slate-400 outline-none hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
                onClick={() => {
                  set(null);
                  onEditEnd();
                }}
              >
                <RotateCcw className="size-3" /> Built-in theme
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-col gap-1.5" data-theme-fields>
            <LookFields
              fields={THEME_FIELDS}
              values={theme as unknown as Record<string, unknown>}
              defaults={DEFAULT_THEME as unknown as Record<string, unknown>}
              onChange={(key, value, done) => {
                const next = { ...theme, [key]: value ?? (DEFAULT_THEME as unknown as Record<string, unknown>)[key] } as Theme;
                // A built-in theme that was changed is no longer that theme.
                if (key !== "name" && builtIn && next.name === builtIn.name) next.name = `${builtIn.name}, changed`;
                set(next, done ? undefined : `theme/${key}`);
                if (done) onEditEnd();
              }}
              onEnd={onEditEnd}
            />
          </div>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            Colours are moved onto the display's own (65,536 of them), so flat areas stay flat. Labels drawn into the
            art use the typeface; labels the firmware can change use the project's own fonts.
          </p>

          {keyboards.length > 0 && (
            <div data-theme-keyboards className="mt-4 flex flex-col gap-1.5">
              <span className={headingClass}>Keyboard pages</span>
              <p className="text-xs leading-relaxed text-slate-400">
                A keyboard page comes with Nextion Editor, in its own greys. It can take this theme's colours: only colours change, so
                every key keeps its id, its name, its place, its font and its code.
              </p>
              {keyboards.map((index) => {
                const page = doc.pages[index];
                const themed = themeKeyboard(doc, index, theme);
                const pending = page.key == null;
                return (
                  <div key={page.name} data-theme-keyboard={page.name} className="flex items-center gap-2 rounded-md border border-slate-800 px-2 py-1.5">
                    <Keyboard className="size-4 shrink-0 text-slate-500" />
                    <button type="button" className="min-w-0 flex-1 truncate text-left font-mono text-xs text-slate-200 outline-none hover:underline" onClick={() => onShowPage(index)}>
                      {page.name}
                    </button>
                    {pending ? (
                      <span className="text-[11px] text-slate-500">after the next save</span>
                    ) : themed === doc ? (
                      <span data-keyboard-themed className="flex items-center gap-1 text-[11px] text-emerald-300">
                        <Check className="size-3" /> in these colours
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-action="theme-keyboard"
                        className="flex h-6 shrink-0 items-center rounded-md border border-slate-700 px-2 text-xs text-slate-200 outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500"
                        onClick={() => {
                          onApply(themed);
                          onEditEnd();
                        }}
                      >
                        Use these colours
                      </button>
                    )}
                  </div>
                );
              })}
              <p className="text-[11px] leading-relaxed text-slate-500">
                Left as they are: the keys' font, and the grey Shift and Caps Lock turn while they are on (the keyboard's own code names
                that colour). One undo step puts the greys back.
              </p>
            </div>
          )}
        </div>

        <div ref={areaRef} className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-slate-950/40 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 text-[13px] text-slate-300" data-theme-count>
              {drawnBlocks > 0
                ? `${drawnBlocks} block${drawnBlocks === 1 ? "" : "s"} on ${drawnPages.length} page${drawnPages.length === 1 ? "" : "s"} are drawn with this theme.`
                : "No page has blocks drawn by the editor yet. This is what they would look like."}
              {wrapped > 0 && <span className="text-slate-500"> {wrapped} wrapped block{wrapped === 1 ? " keeps" : "s keep"} your own pictures.</span>}
            </span>
            {drawnBlocks > 0 && (
              <button type="button" aria-pressed={lit} className={toggleButton(lit)} onClick={() => setLit(!lit)}>
                <Lightbulb className="size-3.5" /> Lit
              </button>
            )}
            <button type="button" data-action="theme-display" aria-pressed={display} className={toggleButton(display)} onClick={() => onDisplay(!display)}>
              <MonitorSmartphone className="size-3.5" /> As on the display
            </button>
          </div>
          <div className="mt-4 flex flex-wrap items-start gap-5">
            {drawnPages.length === 0 ? (
              <SampleBoard theme={theme} scale={scale} display={display} />
            ) : (
              drawnPages.map(({ page, index }) => {
                const drawn = preview.pages[index] ?? page;
                const shown = lit && ctx ? litPage(drawn, "all", ctx) : { page: drawn, pressed: [] };
                return (
                  <figure key={index} data-theme-page={page.name} className="flex flex-col gap-1.5">
                    <PageView project={project} page={shown.page} images={preview.images} fontProvider={fontProvider} scale={drawnPages.length === 1 ? scale : 1} pressed={shown.pressed} />
                    <figcaption className="flex items-baseline gap-2 text-xs text-slate-400">
                      <button
                        type="button"
                        className="rounded text-sky-400 underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-sky-500"
                        onClick={() => onShowPage(index)}
                      >
                        {page.name}
                      </button>
                      <span className="text-slate-500">page {index}</span>
                    </figcaption>
                  </figure>
                );
              })
            )}
          </div>
        </div>
      </section>
    </TooltipProvider>
  );
};
