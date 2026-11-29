// The inspector for a block: what it shows, what touching it does and what
// the firmware uses of it, in those words. The components behind it are one
// click away ("Made of") for whoever wants them.

import React from "react";
import { ArrowUpRight, Check, CircleAlert, Clock, Copy, Cpu, Pencil, RefreshCw, Trash2, TriangleAlert, Unlink } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DisplayPage, DisplayProject, FirmwareInfo } from "../../api";
import type { Doc } from "../../document";
import { EventList } from "../../inspector/events";
import { NumberField, TextField } from "../../inspector/fields";
import { useRemembered } from "../../inspector/hooks";
import { PictureField } from "../../inspector/resourceFields";
import { headingClass, Hint, Toggle } from "../../inspector/ui";
import { componentName, intAttr, rectOf, textAttr, typeInfo, withValues } from "../../model";
import type { PictureImages } from "../../render";
import { InlineName } from "../../shell/inlineName";
import { TypeIcon } from "../../shell/typeIcon";
import { defaultLook, lookFields, statesOf } from "../art";
import { BlockArt } from "../art/BlockArt";
import type { BlockState } from "../art/types";
import { DEFAULT_BLINK } from "../blink";
import { BlockStatus, deleteBlock, regenerateBlock, setBlink, updateBlock } from "../blocks";
import { InterfaceLine, pageInterface } from "../firmware";
import { artRequest, copyText, copyTextTarget, effectiveArt, instanceName, KIND_TRAITS, keyboardPage, planInstance, reportOf, sheetState } from "../plan";
import { repeaterName } from "../rename";
import { readPageBlocks } from "../storage";
import type { BlockSpec, TouchReport } from "../types";
import { Choice, LookFields, Pills, Row } from "./fields";
import { KindIcon } from "./kindIcon";
import { LabelFonts } from "./LabelFonts";
import { BlockCopy, isDrawn, isGrid, KIND_NAMES, setReport, timerName } from "./ops";
import type { BlockTools, Picked } from "./useBlockTools";

type Props = {
  project: DisplayProject;
  doc: Doc;
  page: DisplayPage;
  pageIndex: number;
  picked: Picked;
  tools: BlockTools;
  /** The project's own pictures, for showing what a wrapped block looks like. */
  images: PictureImages;
  /** Show art in the display's colours. */
  display: boolean;
  macroNames: ReadonlySet<string>;
  /**
   * Renaming the block, and giving it copies or taking them away (`useBlockNaming`).
   * Without it the name is only shown.
   */
  naming?: {
    problem: (name: string, newName: string) => string | null;
    rename: (name: string, newName: string) => void;
    repeat: (name: string) => void;
    single: (name: string) => void;
  };
  /** A font was made here and added on the server: take the server's project. Without it no font can be made here. */
  onFontAdded?: (project: DisplayProject) => void;
  onEventChange: (index: number, section: string, code: string) => void;
  onEditEnd: () => void;
  renderEventTools?: (
    index: number,
    section: string,
    selectedLines: () => { fromLine: number; toLine: number } | null
  ) => React.ReactNode;
};

type Tab = "look" | "touch" | "firmware";

const STATE_WORDS: Record<BlockState, string> = {
  normal: "Normal",
  pressed: "Pressed",
  on: "On",
  onPressed: "On, pressed",
  disabled: "Disabled",
};

const STATUS: Record<BlockStatus["state"], { label: string; className: string; icon: typeof Check; says: string }> = {
  ok: {
    label: "In step",
    className: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
    icon: Check,
    says: "Its components are exactly what the block describes.",
  },
  pending: {
    label: "Pictures at next save",
    className: "border-sky-400/30 bg-sky-400/10 text-sky-200",
    icon: Clock,
    says: "Its pictures are made when you save. Until then the canvas shows them as drawn here.",
  },
  detached: {
    label: "Changed by hand",
    className: "border-amber-400/40 bg-amber-400/10 text-amber-200",
    icon: Unlink,
    says: "Its components were changed and no longer match the block. Nothing is overwritten until you say so.",
  },
  broken: {
    label: "Part missing",
    className: "border-red-400/40 bg-red-400/10 text-red-200",
    icon: CircleAlert,
    says: "A component the block is built on is gone.",
  },
};

/** How a block stands, in two words; hovering says more. */
export const StatusPill = ({ status, className }: { status: BlockStatus | undefined; className?: string }) => {
  if (!status) return null;
  const { label, className: tone, icon: Icon, says } = STATUS[status.state];
  return (
    <Hint side="bottom" content={says}>
      <span
        data-block-status={status.state}
        className={cn("flex h-5 shrink-0 items-center gap-1 rounded-full border px-1.5 text-[11px] leading-none", tone, className)}
      >
        <Icon className="size-3" />
        {label}
      </span>
    </Hint>
  );
};

/** The part of one of the project's pictures that lies under a box. */
const PictureCrop = ({ image, rect }: { image: CanvasImageSource | undefined; rect: { x: number; y: number; w: number; h: number } }) => {
  const ref = React.useRef<HTMLCanvasElement>(null);
  React.useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, rect.w, rect.h);
    if (image) context.drawImage(image, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  }, [image, rect.x, rect.y, rect.w, rect.h]);
  return <canvas ref={ref} width={rect.w} height={rect.h} className="rounded-[3px] bg-slate-950" style={{ imageRendering: "pixelated" }} />;
};

const Section = ({ title, aside, children, name }: { title: string; aside?: React.ReactNode; children: React.ReactNode; name?: string }) => (
  <section data-block-section={name} className="border-t border-slate-800 pb-3 first:border-t-0">
    <div className="flex h-8 items-center justify-between gap-2">
      <span className={headingClass}>{title}</span>
      {aside}
    </div>
    <div className="flex flex-col gap-1.5">{children}</div>
  </section>
);

const quiet = "text-xs leading-relaxed text-slate-400";
const linkButton =
  "rounded text-sky-400 underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-sky-500";
const smallButton =
  "flex h-7 items-center gap-1.5 rounded-md border border-slate-700 px-2 text-xs text-slate-200 outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:opacity-50";

const REPORTS: { value: TouchReport; label: string; help: string }[] = [
  { value: "none", label: "Never", help: "The display keeps the touch to itself." },
  { value: "press", label: "On press", help: "Reported when the finger goes down." },
  { value: "release", label: "On release", help: "Reported when the finger lifts." },
  { value: "both", label: "Both", help: "Reported when pressed and when released." },
];

const where = (ref: { file: string; line: number }) => `${ref.file}:${ref.line}`;

/** The firmware's commands that write what an interface line is about. */
const sendersOf = (firmware: FirmwareInfo | undefined, line: InterfaceLine) => {
  if (!firmware?.available) return [];
  const head = (text: string | undefined) => text?.split("=")[0];
  return firmware.commands.filter(
    (command) => command.kind === "set" && (head(command.format) === head(line.pattern) || head(command.format) === head(line.command))
  );
};

/** Each place in the sources once. */
const once = <T extends { at: { file: string; line: number } }>(commands: T[]) =>
  commands.filter((command, index) => commands.findIndex((other) => where(other.at) === where(command.at)) === index);

const range = (ids: number[]) => {
  const sorted = [...ids].sort((a, b) => a - b);
  const run = sorted.every((id, i) => i === 0 || id === sorted[i - 1] + 1);
  return sorted.length > 2 && run ? `${sorted[0]} to ${sorted[sorted.length - 1]}` : sorted.join(", ");
};

export const BlockInspector = ({
  project,
  doc,
  page,
  pageIndex,
  picked,
  tools,
  images,
  display,
  macroNames,
  naming,
  onFontAdded,
  onEventChange,
  onEditEnd,
  renderEventTools,
}: Props) => {
  const { block, status } = picked;
  const { spec } = block;
  const name = spec.name;
  const ctx = tools.ctx;
  const drawn = isDrawn(spec);
  const traits = KIND_TRAITS[spec.kind];
  const whole = !spec.repeat || isGrid(spec);
  const [tab, setTab] = useRemembered<Tab>("blockTab", "look");
  const [explained, setExplained] = useRemembered("blockExplained", false);
  const [copyAt, setCopyAt] = React.useState(0);
  const [targetAt, setTargetAt] = React.useState(0);
  const [renaming, setRenaming] = React.useState(false);

  // The copy the Touch tab is about: the selected one, or the one chosen here.
  const copy: BlockCopy = (whole ? block.copies[Math.min(copyAt, block.copies.length - 1)] : picked.copies[0]) ?? block.copies[0];
  const first = block.copies[0];
  const firstRect = first && first.anchor > 0 ? rectOf(page.components[first.anchor]) : null;
  const record = readPageBlocks(page).record;
  const firmware = tools.firmware;

  const lines = React.useMemo(
    () => (pageInterface(doc, pageIndex, firmware)?.lines ?? []).filter((line) => line.block === name),
    [doc, pageIndex, firmware, name]
  );

  if (!ctx || !copy) return null;

  const reselect = whole ? name : undefined;
  /** Change the block's description as one undo step; edits with the same `key` share a step. */
  const change = (update: (spec: BlockSpec) => BlockSpec, key?: string) =>
    tools.apply((current, context) => updateBlock(current, pageIndex, name, update, context), {
      key: key && `block/${name}/${key}`,
      select: reselect,
    });
  const changeNow = (update: (spec: BlockSpec) => BlockSpec) => {
    change(update);
    onEditEnd();
  };

  const look = { ...defaultLook(spec.kind, ctx.theme), ...(spec.look ?? {}) };
  const ids = block.copies.flatMap((entry) => (entry.anchor > 0 ? [entry.anchor] : []));
  const litState = sheetState(spec.kind, "lit", ctx);
  // What the block makes of its first copy and of the copy the Touch tab is about: the parts, bottom up.
  const env = { ctx, page, record };
  const firstPlans = drawn && first && firstRect ? planInstance(first.instance, firstRect, env) : [];
  const firstRequest = firstRect ? artRequest(spec, "normal", firstRect, ctx, spec.repeat ? 0 : undefined) : null;
  const copyRect = copy.anchor > 0 ? rectOf(page.components[copy.anchor]) : null;
  const copyPlans = drawn && copyRect ? planInstance(copy.instance, copyRect, env) : [];
  // One of several: the example of "on" is one chosen segment, as on the page (the art draws that as
  // the normal state with a value; its "on" without one is every segment lit, which is what the lit sheet holds).
  const chosenExample = traits?.composite && litState === "on" ? { value: Math.max(0, spec.value ?? 0) } : null;
  const isLit = tools.lit === "all" || (tools.lit !== null && tools.lit.has(name));

  // ---- header ---------------------------------------------------------------------------

  const header = (
    <header className="flex flex-col gap-2">
      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-300">
          <KindIcon kind={spec.kind} repeated={Boolean(spec.repeat)} className="h-4 w-4" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-medium leading-tight text-slate-100">
            {KIND_NAMES[spec.kind]}
            <span className="ml-1.5 font-normal text-slate-500">block</span>
          </span>
          {renaming && naming ? (
            <span className="mt-0.5 flex">
              <InlineName
                value={name}
                others={new Set()}
                // A pattern holds "%d" where one digit or more goes.
                maxLength={spec.repeat ? 16 : undefined}
                validate={(next) => naming.problem(name, next)}
                onCommit={(next) => naming.rename(name, next)}
                onDone={() => setRenaming(false)}
              />
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-1 text-xs leading-tight text-slate-400">
              {naming ? (
                <Hint
                  side="bottom"
                  content={
                    <>
                      The block's name is the name of its main component: what the firmware and the code write
                      {spec.repeat ? " (with the copy's number where %d stands)" : ""}. Renaming it renames its parts and every line
                      of code that names them. No id changes.
                    </>
                  }
                >
                  <button
                    type="button"
                    data-action="rename-block"
                    aria-label={`Rename the block ${name}`}
                    className="group/name flex min-w-0 items-center gap-1 rounded outline-none hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
                    onClick={() => setRenaming(true)}
                  >
                    <span data-block-name className="truncate font-mono text-slate-200">{name}</span>
                    <Pencil className="size-3 shrink-0 text-slate-500 group-hover/name:text-sky-300" />
                  </button>
                </Hint>
              ) : (
                <span data-block-name className="truncate font-mono text-slate-200">{name}</span>
              )}
              <span className="shrink-0 truncate">
                {spec.repeat ? ` · ${spec.repeat.count} ${spec.repeat.count === 1 ? "copy" : "copies"}` : ""}
                {ids.length > 0 && ` · id${ids.length === 1 ? "" : "s"} ${range(ids)}`}
              </span>
            </span>
          )}
        </div>
        <StatusPill status={status} />
      </div>
      {!explained && (
        <div data-block-explainer className="rounded-md border border-slate-800 bg-slate-950/50 px-2.5 py-2 text-xs leading-relaxed text-slate-300">
          <span className="font-medium text-slate-100">A block</span> is one control: you say what it shows and
          does, and the editor keeps its components, pictures and code in step. The components stay
          ordinary ones, with their ids and names, so the firmware and Nextion Editor see nothing new.{" "}
          <button type="button" className={linkButton} onClick={() => setExplained(true)}>
            Got it
          </button>
        </div>
      )}
    </header>
  );

  // ---- how it stands -----------------------------------------------------------------------

  // Dropped but kept, a block on the page's sheets leaves components that show a piece of those
  // sheets. They can only stay as they look if the sheets are no longer drawn over.
  const othersOnSheets = readPageBlocks(page).blocks.some((other) => other.name !== name && isDrawn(other) && effectiveArt(other) === "sheet");
  const dropNote =
    drawn && effectiveArt(spec) === "sheet" && record.sheets && othersOnSheets
      ? " Its components go on showing their piece of the page's sheets as they are now, so the page's other blocks get new sheets at the next save: two more pictures, and other picture numbers for whatever lights those blocks by number."
      : "";
  const differences = status?.differences ?? [];
  const standing =
    status && (status.state === "detached" || status.state === "broken") ? (
      <div
        data-block-differences
        className={cn(
          "rounded-md border px-2.5 py-2 text-xs leading-relaxed",
          status.state === "broken" ? "border-red-400/30 bg-red-400/10 text-red-100" : "border-amber-400/30 bg-amber-400/10 text-amber-100"
        )}
      >
        <p className="flex items-start gap-1.5 font-medium">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {status.state === "broken"
            ? "A part of this block is gone."
            : drawn
              ? "Changed by hand. The block leaves these components alone until you decide."
              : "This no longer does what the block says it does."}
        </p>
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[12px] text-slate-200">
          {differences.slice(0, 6).map((difference, index) => (
            <li key={index}>{difference.text}</li>
          ))}
          {differences.length > 6 && <li>and {differences.length - 6} more.</li>}
        </ul>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {drawn && (
            <Hint side="top" content="Rebuild the components from the block's description. What was changed by hand is overwritten; ids and names stay.">
              <button
                type="button"
                data-action="regenerate-block"
                className={cn(smallButton, "border-amber-300/40 text-amber-50 hover:bg-amber-400/15")}
                onClick={() => {
                  tools.apply((current, context) => regenerateBlock(current, pageIndex, name, context), { select: reselect });
                  onEditEnd();
                }}
              >
                <RefreshCw className="size-3.5" /> Regenerate
              </button>
            </Hint>
          )}
          <Hint side="top" content={`Keep the components exactly as they are now and forget the block. They become ordinary components again.${dropNote}`}>
            <button
              type="button"
              data-action="unblock"
              className={smallButton}
              onClick={() => tools.apply((current, context) => deleteBlock(current, pageIndex, name, context, { keepParts: true }))}
            >
              <Unlink className="size-3.5" /> Keep them, drop the block
            </button>
          </Hint>
        </div>
      </div>
    ) : null;

  // ---- its states, side by side ---------------------------------------------------------------

  const artSize = firstRect ? { w: firstRect.w, h: firstRect.h } : { w: 96, h: 44 };
  // Art wider than the panel is shown smaller; one display pixel then no longer is one screen pixel.
  const fit = Math.min(1, 150 / artSize.w, 72 / artSize.h);
  const states = drawn ? statesOf(spec.kind) : [];
  const wrapLit = spec.pictures?.pressed ?? spec.pictures?.on;
  const statesStrip = (
    <div data-block-states className="flex items-end gap-2 overflow-x-auto rounded-md border border-slate-800 bg-slate-950/60 p-2">
      {drawn
        ? states.map((state) => {
            const showable = state === "normal" || state === litState;
            const active = showable && (state === "normal" ? !isLit : isLit);
            return (
              <button
                key={state}
                type="button"
                data-state={state}
                aria-pressed={active}
                disabled={!showable}
                onClick={() => tools.setLit(state === "normal" ? null : new Set([name]))}
                className={cn(
                  "flex shrink-0 flex-col items-center gap-1 rounded-md p-1 outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                  active ? "bg-sky-500/15 ring-1 ring-sky-500/60" : showable ? "hover:bg-slate-800" : "opacity-80"
                )}
              >
                <span style={{ width: Math.round(artSize.w * fit), height: Math.round(artSize.h * fit) }} className="block overflow-hidden">
                  <BlockArt
                    request={
                      state === "on" && chosenExample
                        ? { ...artRequest(spec, "normal", artSize, ctx, spec.repeat ? 0 : undefined), ...chosenExample }
                        : artRequest(spec, state, artSize, ctx, spec.repeat ? 0 : undefined)
                    }
                    scale={fit}
                    display={display}
                    className={fit < 1 ? "[image-rendering:auto!important]" : undefined}
                  />
                </span>
                <span className={cn("text-[11px] leading-none", active ? "text-sky-200" : "text-slate-500")}>{STATE_WORDS[state]}</span>
              </button>
            );
          })
        : firstRect && (
            <>
              {(
                [
                  ["normal", spec.pictures?.normal, "Normal"],
                  ["lit", wrapLit, spec.kind === "button" ? "Pressed" : "On"],
                ] as const
              ).map(([key, id, word]) =>
                id === undefined ? null : (
                  <button
                    key={key}
                    type="button"
                    data-state={key}
                    aria-pressed={key === "normal" ? !isLit : isLit}
                    onClick={() => tools.setLit(key === "normal" ? null : new Set([name]))}
                    className={cn(
                      "flex shrink-0 flex-col items-center gap-1 rounded-md p-1 outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                      (key === "normal" ? !isLit : isLit) ? "bg-sky-500/15 ring-1 ring-sky-500/60" : "hover:bg-slate-800"
                    )}
                  >
                    <span style={{ width: Math.round(firstRect.w * fit), height: Math.round(firstRect.h * fit) }} className="block overflow-hidden [&>canvas]:h-full [&>canvas]:w-full">
                      <PictureCrop image={images.get(id)} rect={firstRect} />
                    </span>
                    <span className="text-[11px] leading-none text-slate-500">
                      {word} · picture {id}
                    </span>
                  </button>
                )
              )}
              {spec.pictures?.normal === undefined && wrapLit === undefined && (
                <p className={quiet}>It has no pictures of its own: it shows what its component shows.</p>
              )}
            </>
          )}
    </div>
  );

  // ---- Look ------------------------------------------------------------------------------------

  const setLook = (key: string, value: unknown, done: boolean) => {
    change(
      (current) => {
        const next: Record<string, unknown> = { ...current.look };
        if (value === undefined) delete next[key];
        else next[key] = value;
        return { ...current, look: next };
      },
      done ? undefined : `look/${key}`
    );
    if (done) onEditEnd();
  };

  const labelPart = first?.instance.parts.label;
  const labelComponent = labelPart ? page.components.find((c, i) => i > 0 && componentName(c) === labelPart) : undefined;
  // Every text of the block that can change: the label, a second text, a header's fields.
  const liveParts = firstPlans.filter((plan) => "font" in plan.values);
  const liveComponent = (plan: (typeof liveParts)[number] | undefined) =>
    plan ? page.components.find((c, i) => i > 0 && componentName(c) === plan.name) : undefined;
  const roomOf = labelComponent ?? liveComponent(liveParts[0]);
  const liveRows = liveParts.length > 0 && firstRequest && (
    <>
      <LabelFonts
        project={project}
        spec={spec}
        page={page}
        ctx={ctx}
        plans={firstPlans}
        request={firstRequest}
        change={change}
        onEditEnd={onEditEnd}
        onFontAdded={onFontAdded}
      />
      <Row label="Room for" name="textLength" hint="The longest text the firmware may send, in characters (txt_maxl).">
        <NumberField
          value={spec.textLength ?? (roomOf ? (intAttr(roomOf, "txt_maxl") ?? 10) : 10)}
          range={{ min: 1, max: 255 }}
          unit="characters"
          ariaLabel="Room for characters"
          onChange={(textLength) => change((current) => ({ ...current, textLength }), "textLength")}
          onEnd={onEditEnd}
        />
      </Row>
    </>
  );
  // The rows go right under "Label can change" where the kind has that switch and it is on.
  const liveUnderSwitch = Boolean(look.labelLive) && lookFields(spec.kind).some((field) => field.key === "labelLive");
  // A header's fields: what each shows in the editor, and on the display until the firmware fills it.
  const samples = spec.kind === "header" ? liveParts.filter((plan) => /^field\d+$/.test(plan.roles[0])) : [];
  const sampleRows = samples.length > 0 && (
    <Row
      label="Shown at first"
      name="samples"
      hint="What each field shows in the editor, and on the display until the firmware sends its text. Only a sample: the block leaves it alone."
    >
      <div className="flex flex-col gap-1">
        {samples.map((plan) => {
          const component = liveComponent(plan);
          const index = page.components.findIndex((c) => c === component);
          const caption = look.options?.[Number(/\d+$/.exec(plan.roles[0])?.[0] ?? 0)] ?? plan.name;
          if (!component || index <= 0) return null;
          const room = intAttr(component, "txt_maxl") ?? 10;
          return (
            <TextField
              key={plan.name}
              value={textAttr(component, "txt") ?? ""}
              ariaLabel={`Sample of ${plan.name}`}
              placeholder={caption}
              onChange={(text) =>
                tools.apply(
                  (current) => ({
                    ...current,
                    pages: current.pages.map((p, n) =>
                      n === pageIndex ? { ...p, components: p.components.map((c, i) => (i === index ? withValues(c, { txt: text.slice(0, room) }) : c)) } : p
                    ),
                  }),
                  { key: `block/${name}/sample/${plan.name}`, select: reselect }
                )
              }
              onEnd={onEditEnd}
            />
          );
        })}
      </div>
    </Row>
  );

  const placeRow = firstRect && first && (
    <div className="grid grid-cols-4 gap-1.5" data-block-place>
      {(["x", "y", "w", "h"] as const).map((side) => (
        <NumberField
          key={side}
          value={firstRect[side]}
          range={side === "w" || side === "h" ? { min: 4, max: 4096 } : { min: -4096, max: 4096 }}
          prefix={side.toUpperCase()}
          ariaLabel={`${side} of the block`}
          onChange={(value) => tools.setRects([{ index: first.anchor, rect: { ...firstRect, [side]: value } }], `block/${name}/place`)}
          onEnd={onEditEnd}
        />
      ))}
    </div>
  );

  // ---- a text of its own for each copy ----------------------------------------------------------
  const repeat = spec.repeat;
  const textMode = !repeat ? "same" : repeat.texts !== undefined ? "list" : repeat.textPattern !== undefined ? "pattern" : "same";
  const setRepeat = (update: (now: NonNullable<BlockSpec["repeat"]>) => NonNullable<BlockSpec["repeat"]>, key?: string) =>
    change((current) => (current.repeat ? { ...current, repeat: update(current.repeat) } : current), key);
  const hasCaption = lookFields(spec.kind).some((field) => field.key === "caption");
  const copyTextRows = repeat && (
    <>
      <Row
        label="Texts"
        name="copyTexts"
        hint="What the copies show: all the same text (the block's), numbered ones (L1, L2, ...), or a text of its own for each. Where the label can change this is only what each shows at first."
      >
        <Pills
          value={textMode}
          ariaLabel="Texts of the copies"
          choices={[
            { value: "same", label: "The same" },
            { value: "pattern", label: "Numbered" },
            { value: "list", label: "A list" },
          ]}
          onChange={(mode) =>
            changeNow((current) => {
              if (!current.repeat) return current;
              const rest = { ...current.repeat };
              delete rest.texts;
              delete rest.textPattern;
              delete rest.textStart;
              const own = copyTextTarget(current, look) === "caption" ? look.caption : look.label;
              if (mode === "pattern") return { ...current, repeat: { ...rest, textPattern: `${(own ?? "").replace(/\s*\d+$/, "").slice(0, 6)}%d`, textStart: 1 } };
              if (mode === "list") return { ...current, repeat: { ...rest, texts: block.copies.map((_, n) => copyText(current, n) ?? own ?? "") } };
              return { ...current, repeat: rest };
            })
          }
        />
      </Row>
      {textMode === "pattern" && (
        <Row label="Pattern" name="textPattern" hint="%d stands for the copy's number." footnote={`Shows ${block.copies.slice(0, 3).map((_, n) => copyText(spec, n)).join(", ")}${block.copies.length > 3 ? ", …" : ""}`}>
          <div className="grid grid-cols-[minmax(0,1fr)_88px] gap-1.5">
            <TextField
              value={repeat.textPattern ?? ""}
              ariaLabel="Pattern of the copies' texts"
              onChange={(textPattern) => setRepeat((now) => ({ ...now, textPattern }), "textPattern")}
              onEnd={onEditEnd}
            />
            <NumberField
              value={repeat.textStart ?? 1}
              range={{ min: 0, max: 9999 }}
              prefix="from"
              ariaLabel="First number"
              onChange={(textStart) => setRepeat((now) => ({ ...now, textStart }), "textStart")}
              onEnd={onEditEnd}
            />
          </div>
        </Row>
      )}
      {textMode === "list" && (
        <Row label="One per copy" name="texts" footnote={`One line per copy, ${block.copies.length} in all. An empty line leaves that copy with the block's own text.`}>
          <TextField
            value={(repeat.texts ?? []).join("\r\n")}
            multiline
            ariaLabel="Texts of the copies, one per line"
            placeholder="One per line"
            onChange={(text) => setRepeat((now) => ({ ...now, texts: text.split(/\r?\n/) }), "texts")}
            onEnd={onEditEnd}
          />
        </Row>
      )}
      {textMode !== "same" && hasCaption && (
        <Row label="They differ in" name="textOf">
          <Pills
            value={copyTextTarget(spec, look)}
            ariaLabel="Which text the copies differ in"
            choices={[
              { value: "label", label: "The label" },
              { value: "caption", label: "The caption" },
            ]}
            onChange={(textOf) => changeNow((current) => (current.repeat ? { ...current, repeat: { ...current.repeat, textOf } } : current))}
          />
        </Row>
      )}
      {textMode !== "same" && effectiveArt(spec) === "own" && !(copyTextTarget(spec, look) === "label" && look.labelLive) && (
        <p className={quiet}>Copies with pictures of their own share those pictures, so a text drawn into the art is the same on all. On the page's sheets each copy is drawn by itself.</p>
      )}
    </>
  );

  const stateSenders = once(lines.filter((line) => line.what === "state").flatMap((line) => sendersOf(firmware, line)));
  const canDraw = !drawn && traits !== undefined && firstRect !== null;
  const lookTab = (
    <>
      <Section title="States" name="states" aside={<span className="text-[11px] text-slate-500">click one to see it on the page</span>}>
        {statesStrip}
      </Section>
      {drawn ? (
        <>
          <Section title="Look" name="look">
            <LookFields
              fields={lookFields(spec.kind)}
              values={(spec.look ?? {}) as Record<string, unknown>}
              defaults={defaultLook(spec.kind, ctx.theme) as Record<string, unknown>}
              onChange={setLook}
              onEnd={onEditEnd}
              after={{ labelLive: liveUnderSwitch ? liveRows : null }}
            />
            {!liveUnderSwitch && liveRows}
            {sampleRows}
          </Section>
          <Section title="Place" name="place" aside={spec.repeat ? <span className="text-[11px] text-slate-500">the first copy</span> : undefined}>
            {placeRow}
            <Row
              label="Art"
              name="art"
              hint="On the page's sheets: drawn into the page's two full-screen pictures (normal and lit), which costs the least memory and is what the firmware expects when it lights things by picture number. Its own: pictures the size of the block, for blocks that move or sit over other things."
              footnote={
                traits?.ownOnly
                  ? "A meter always has pictures of its own."
                  : traits?.composite
                    ? "Made of several pieces, so always on the page's sheets."
                    : undefined
              }
            >
              <Pills
                value={effectiveArt(spec) as "sheet" | "own"}
                ariaLabel="Where the art goes"
                choices={[
                  { value: "sheet", label: "Page sheets" },
                  { value: "own", label: "Its own pictures" },
                ]}
                onChange={(art) => !traits?.ownOnly && !traits?.composite && changeNow((current) => ({ ...current, art, pictures: undefined }))}
              />
            </Row>
          </Section>
        </>
      ) : (
        <Section title="Look" name="look">
          <p className={quiet}>
            This block wraps components you made: it shows your own pictures, and the editor changes nothing about how it looks.
          </p>
          {spec.pictures?.normal !== undefined && (
            <Row label="Normal picture" name="picture-normal">
              <PictureField
                project={project}
                value={spec.pictures.normal}
                fullScreenOnly
                ariaLabel="Normal picture"
                onChange={(normal) => change((current) => ({ ...current, pictures: { ...current.pictures, normal } }))}
                onEnd={onEditEnd}
              />
            </Row>
          )}
          {(spec.kind === "button" || spec.kind === "toggle" || wrapLit !== undefined) && (
            <Row
              label={spec.kind === "button" ? "Pressed picture" : "Lit picture"}
              name="picture-lit"
              hint="The picture that shows it pressed or on. The firmware sends this number to light it."
            >
              <PictureField
                project={project}
                value={wrapLit ?? 65535}
                fullScreenOnly
                ariaLabel="Lit picture"
                onChange={(lit) =>
                  change((current) => ({ ...current, pictures: { ...current.pictures, [current.kind === "button" ? "pressed" : "on"]: lit } }))
                }
                onEnd={onEditEnd}
              />
            </Row>
          )}
          {canDraw && (
            <div data-block-redraw className="mt-1 rounded-md border border-slate-800 bg-slate-950/50 px-2.5 py-2">
              <p className="text-xs leading-relaxed text-slate-300">
                The editor can draw it instead, in the project's theme, in place:{" "}
                <span className="text-slate-100">every component keeps its id and its name.</span>
              </p>
              {stateSenders.length > 0 && (
                <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-amber-200">
                  <Cpu className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    The firmware lights it by picture number ({stateSenders.map((command) => `${where(command.at)} sends ${command.format}`).join("; ")}). The
                    editor's lit picture gets a new number at the next save, and that line then has to send it.
                  </span>
                </p>
              )}
              <button
                type="button"
                data-action="draw-block"
                className={cn(smallButton, "mt-2")}
                onClick={() => {
                  const text = labelComponent ? textAttr(labelComponent, "txt") : undefined;
                  changeNow((current) => ({
                    ...current,
                    art: "sheet",
                    look: { ...current.look, ...(text !== undefined && text !== "" ? { label: text } : {}) },
                  }));
                }}
              >
                Let the editor draw it
              </button>
            </div>
          )}
        </Section>
      )}
      {spec.repeat && (
        <Section title="Copies" name="copies">
          {drawn && isGrid(spec) ? (
            <>
              <Row label="How many" name="count" hint="Adding copies appends their components (new, highest ids). Taking copies away leaves their ids free.">
                <NumberField
                  value={spec.repeat.count}
                  range={{ min: 1, max: 64 }}
                  ariaLabel="How many copies"
                  onChange={(count) => change((current) => ({ ...current, repeat: { ...current.repeat!, count } }), "count")}
                  onEnd={onEditEnd}
                />
              </Row>
              <Row label="Per row" name="cols">
                <NumberField
                  value={spec.repeat.cols ?? spec.repeat.count}
                  range={{ min: 1, max: 64 }}
                  ariaLabel="Copies per row"
                  onChange={(cols) => change((current) => ({ ...current, repeat: { ...current.repeat!, cols } }), "cols")}
                  onEnd={onEditEnd}
                />
              </Row>
              <Row label="Gaps" name="gaps" hint="The space between copies, across and down. The theme's margin is inside each block as well.">
                <div className="grid grid-cols-2 gap-1.5">
                  <NumberField
                    value={spec.repeat.gapX ?? 0}
                    range={{ min: 0, max: 200 }}
                    prefix="↔"
                    ariaLabel="Gap across"
                    onChange={(gapX) => change((current) => ({ ...current, repeat: { ...current.repeat!, gapX } }), "gapX")}
                    onEnd={onEditEnd}
                  />
                  <NumberField
                    value={spec.repeat.gapY ?? 0}
                    range={{ min: 0, max: 200 }}
                    prefix="↕"
                    ariaLabel="Gap down"
                    onChange={(gapY) => change((current) => ({ ...current, repeat: { ...current.repeat!, gapY } }), "gapY")}
                    onEnd={onEditEnd}
                  />
                </div>
              </Row>
              {copyTextRows}
              {naming && spec.repeat.count === 1 && (
                <div className="flex items-start gap-2">
                  <button type="button" data-action="to-single" className={cn(smallButton, "shrink-0")} onClick={() => naming.single(name)}>
                    A single block again
                  </button>
                  <span className="text-[11px] leading-snug text-slate-500">
                    It would be called <span className="font-mono text-slate-300">{block.copies[0]?.instance.name}</span>, as its one copy is now.
                  </span>
                </div>
              )}
            </>
          ) : (
            <p className={quiet}>
              {spec.repeat.count} copies, each placed on its own (they were on the page before they became a block). Select one to move it.
            </p>
          )}
          <p data-block-pattern className={quiet}>
            Named <span className="font-mono text-slate-200">{name}</span>:{" "}
            <span className="font-mono text-slate-300">
              {block.copies[0]?.instance.name}
              {block.copies.length > 1 && ` … ${block.copies[block.copies.length - 1].instance.name}`}
            </span>
            . The firmware reaches all of them with one line, such as{" "}
            <span className="font-mono text-emerald-200">
              {lines.find((line) => line.pattern)?.pattern ?? `${name}.txt="%s"`}
            </span>
            .
          </p>
        </Section>
      )}
      {!spec.repeat && drawn && naming && (
        <Section title="Copies" name="copies">
          <p className={quiet}>
            One of a kind. It can become the first of a numbered row or grid, for controls the firmware reaches with one line (
            <span className="font-mono text-slate-300">{repeaterName(name).pattern}.txt</span>).{" "}
            {repeaterName(name).pattern.replace("%d", String(repeaterName(name).start)) === name ? (
              <>
                This one stays <span className="font-mono text-slate-300">{name}</span>; copies are numbered on from it and get new ids.
              </>
            ) : (
              <>
                This one is then called{" "}
                <span className="font-mono text-slate-300">{repeaterName(name).pattern.replace("%d", String(repeaterName(name).start))}</span> (its id stays);
                copies get new ids.
              </>
            )}
          </p>
          <button type="button" data-action="to-repeater" className={cn(smallButton, "self-start")} onClick={() => naming.repeat(name)}>
            <Copy className="size-3.5" /> Give it copies
          </button>
        </Section>
      )}
    </>
  );

  // ---- Touch -----------------------------------------------------------------------------------

  // What can be touched in the chosen copy: its touch target, or each piece of a block made of several.
  const targets: { role: string; name: string; index: number }[] = [];
  const addTarget = (role: string, partName: string) => {
    if (targets.some((target) => target.name === partName)) return;
    const index = page.components.findIndex((c, i) => i > 0 && componentName(c) === partName);
    if (index > 0) targets.push({ role, name: partName, index });
  };
  if (copyPlans.length > 0) {
    // A block the editor draws: what its plan says is touched, whether or not it reports just now.
    for (const plan of copyPlans) {
      if (plan.piece) addTarget(plan.roles[0], plan.name);
      else if (plan.roles.includes("touch")) addTarget("touch", plan.name);
    }
  } else {
    for (const [role, partName] of Object.entries(copy.instance.parts)) {
      const component = page.components.find((c, i) => i > 0 && componentName(c) === partName);
      const sendkey = component ? intAttr(component, "sendkey") : undefined;
      if (role === "touch" || (component && sendkey !== undefined && sendkey !== 0 && component.events.length > 0)) addTarget(role, partName);
    }
  }
  // Long press comes with a single touch target; repeating while held also with a stepper's minus and plus.
  const canHold = drawn && traits?.touch === true && !traits.keyboard;
  const canRepeat = canHold || (drawn && spec.kind === "stepper");
  const keyboardName = drawn ? keyboardPage(spec, ctx) : null;
  const target = targets[Math.min(targetAt, targets.length - 1)];
  const targetComponent = target ? page.components[target.index] : undefined;
  const report: TouchReport = spec.report ?? (targetComponent ? reportOf(intAttr(targetComponent, "sendkey")) : "none");
  const touchLine = lines.find((line) => line.what === "touch" && line.part === target?.name);
  const blink = spec.behaviours?.blink;
  const longPress = spec.behaviours?.longPress;
  const repeatHeld = spec.behaviours?.repeat;
  const timerIndex = (pattern: string | undefined) =>
    pattern === undefined ? -1 : page.components.findIndex((c, i) => i > 0 && componentName(c) === instanceName(pattern, copy.instance));
  const longTimer = timerIndex(longPress?.timer);
  const usedBits = new Set(
    readPageBlocks(page).blocks.flatMap((other) =>
      other.behaviours?.blink ? Array.from({ length: other.repeat?.count ?? 1 }, (_, n) => other.behaviours!.blink!.bit + n) : []
    )
  );
  const freeBit = () => {
    const need = spec.repeat?.count ?? 1;
    for (let bit = 0; bit < 31; bit++) {
      if (Array.from({ length: need }, (_, n) => bit + n).every((b) => !usedBits.has(b))) return bit;
    }
    return 0;
  };
  const setBehaviours = (update: (now: NonNullable<BlockSpec["behaviours"]>) => BlockSpec["behaviours"], key?: string) =>
    change((current) => {
      const next = update({ ...current.behaviours });
      const kept = Object.fromEntries(Object.entries(next ?? {}).filter(([, value]) => value !== undefined));
      return { ...current, behaviours: Object.keys(kept).length > 0 ? kept : undefined };
    }, key);

  const eventsOf = (index: number, label?: string) => {
    const component = page.components[index];
    if (!component || component.events.length === 0) return null;
    const sendKey = intAttr(component, "sendkey");
    return (
      <div data-block-events={componentName(component)} className="flex flex-col gap-1.5">
        {label && <span className="pt-1 text-xs text-slate-400">{label}</span>}
        <EventList
          events={component.events}
          macroNames={macroNames}
          codeContext={{ doc, pageIndex }}
          sendKey={sendKey}
          alwaysOpen={component.events.length === 1}
          onEventChange={(section, code) => onEventChange(index, section, code)}
          onEditEnd={onEditEnd}
          renderTools={renderEventTools && ((section, selected) => renderEventTools(index, section, selected))}
          // "Tell the firmware" taken away from its row: the block stops reporting, every copy alike.
          onAttributeChange={(values) => {
            if (values.sendkey === undefined) return;
            tools.apply((current, context) => setReport(current, pageIndex, name, reportOf(values.sendkey), context), { select: reselect });
            onEditEnd();
          }}
        />
      </div>
    );
  };

  const touchTab =
    targets.length === 0 ? (
      <Section title="Touch" name="touch">
        <p className={quiet}>
          {traits && !traits.touch && !traits.composite
            ? `A ${KIND_NAMES[spec.kind].toLowerCase()} only shows something; touching it does nothing.`
            : "Nothing of this block can be touched."}
        </p>
      </Section>
    ) : (
      <>
        <Section title="When touched" name="touch">
          <div data-field="report" className="flex flex-col gap-1">
            <Hint content="The display sends a touch event with the page id and this component's id. Nothing needs to be coded for it.">
              <span className="self-start text-xs text-slate-400">Tell the firmware about the touch</span>
            </Hint>
            <Pills
              value={report}
              choices={REPORTS}
              ariaLabel="Tell the firmware"
              onChange={(next) => {
                tools.apply((current, context) => setReport(current, pageIndex, name, next, context), { select: reselect });
                onEditEnd();
              }}
            />
            <span className="text-[11px] leading-snug text-slate-500">
              {report === "none"
                ? targets.length > 1
                  ? "The firmware never hears of these touches. Each piece can still do things by itself: its actions are below."
                  : "The firmware never hears of this touch. It can still do things by itself: its actions are below."
                : touchLine
                  ? `As id ${touchLine.id}${touchLine.firmwareName ? `, which the firmware calls ${touchLine.firmwareName}` : ""}.`
                  : "With the page's id and this component's id."}
            </span>
          </div>
          {spec.kind === "toggle" && drawn && (
            <>
              <Row
                label="Switched by"
                name="stateBy"
                hint="The display: touching it flips it at once, with generated code. The firmware: the display only reports the touch, and the firmware lights it (or not)."
              >
                <Pills
                  value={spec.stateBy ?? "touch"}
                  ariaLabel="Who switches it"
                  choices={[
                    { value: "touch", label: "The display" },
                    { value: "firmware", label: "The firmware" },
                  ]}
                  onChange={(stateBy) =>
                    changeNow((current) => ({
                      ...current,
                      stateBy,
                      firmware: stateBy === "firmware" ? [...new Set([...(current.firmware ?? []), "state"])] : current.firmware,
                    }))
                  }
                />
              </Row>
              <Row label="On at first" name="value">
                <Toggle checked={spec.value === 1} ariaLabel="On at first" onChange={(on) => changeNow((current) => ({ ...current, value: on ? 1 : undefined }))} />
              </Row>
            </>
          )}
          {keyboardName && (
            <p data-touch-keyboard className="text-xs leading-relaxed text-slate-400">
              Touching it opens the keyboard page <span className="font-mono text-slate-200">{keyboardName}</span>; what is typed there
              becomes its text. The touch can be reported and given actions as well.
            </p>
          )}
          {(whole && block.copies.length > 1) || targets.length > 1 ? (
            <div className="mt-1 flex flex-col gap-1.5 rounded-md border border-slate-800 bg-slate-950/40 p-2">
              <span className="text-xs text-slate-400">Each {targets.length > 1 ? "piece" : "copy"} has actions of its own. Showing:</span>
              {whole && block.copies.length > 1 && (
                <Choice
                  value={Math.min(copyAt, block.copies.length - 1)}
                  ariaLabel="Which copy"
                  choices={block.copies.map((entry, n) => ({ value: n, label: entry.instance.name }))}
                  onChange={(n) => setCopyAt(Number(n))}
                />
              )}
              {targets.length > 1 && (
                <Choice
                  value={Math.min(targetAt, targets.length - 1)}
                  ariaLabel="Which piece"
                  choices={targets.map((entry, n) => ({ value: n, label: `${entry.role} (${entry.name})` }))}
                  onChange={(n) => setTargetAt(Number(n))}
                />
              )}
            </div>
          ) : null}
          {target && eventsOf(target.index)}
          {longPress && longTimer > 0 && eventsOf(longTimer, `When held for ${longPress.ms} ms (the short press above is then skipped):`)}
        </Section>
        <Section title="Behaviours" name="behaviours">
          <Row
            label="Blinks"
            name="blink"
            hint="One timer on the page fades every block whose bit of a mask is set. The firmware sets the mask."
            footnote={
              blink
                ? (lines.find((line) => line.what === "blink" && line.instance === copy.instance.name)?.text ??
                  `Bit ${blink.bit}${spec.repeat ? ` to ${blink.bit + spec.repeat.count - 1}` : ""} of the page's blink mask.`)
                : undefined
            }
          >
            <div className="flex items-center gap-2">
              <Toggle
                checked={Boolean(blink)}
                ariaLabel="Blinks when the firmware says so"
                onChange={(on) => {
                  tools.apply(
                    (current, context) => {
                      const withEngine = on && !record.blink ? setBlink(current, pageIndex, DEFAULT_BLINK, context) : current;
                      return updateBlock(
                        withEngine,
                        pageIndex,
                        name,
                        (now) => {
                          const behaviours = { ...now.behaviours, blink: on ? { bit: freeBit() } : undefined };
                          const kept = Object.fromEntries(Object.entries(behaviours).filter(([, value]) => value !== undefined));
                          return { ...now, behaviours: Object.keys(kept).length > 0 ? kept : undefined };
                        },
                        context
                      );
                    },
                    { select: reselect }
                  );
                  onEditEnd();
                }}
              />
              {blink && (
                <NumberField
                  value={blink.bit}
                  range={{ min: 0, max: 30 }}
                  prefix="bit"
                  ariaLabel="Blink bit"
                  className="w-24"
                  onChange={(bit) => setBehaviours((now) => ({ ...now, blink: { bit } }), "blink")}
                  onEnd={onEditEnd}
                />
              )}
            </div>
          </Row>
          {canHold && (
              <Row
                label="Long press"
                name="longPress"
                hint="Holding it runs other actions than a short touch. A timer measures the hold; the actions of the short press run only if it was let go before."
                footnote={longPress ? `Timer ${instanceName(longPress.timer, copy.instance)}. Its actions are listed above, under "When held".` : undefined}
              >
                <div className="flex items-center gap-2">
                  <Toggle
                    checked={Boolean(longPress)}
                    ariaLabel="Long press"
                    onChange={(on) => {
                      setBehaviours((now) => ({ ...now, longPress: on ? { timer: timerName(name, "L"), ms: 700 } : undefined }));
                      onEditEnd();
                    }}
                  />
                  {longPress && (
                    <NumberField
                      value={longPress.ms}
                      range={{ min: 50, max: 65534 }}
                      unit="ms"
                      ariaLabel="Held for"
                      className="w-28"
                      onChange={(ms) => setBehaviours((now) => ({ ...now, longPress: { ...longPress, ms } }), "longPress")}
                      onEnd={onEditEnd}
                    />
                  )}
                </div>
              </Row>
          )}
          {canRepeat && (
              <Row
                label="Repeats while held"
                name="repeat"
                hint={
                  spec.kind === "stepper"
                    ? "While minus or plus is held, what it does when pressed runs again and again (its press actions, and its report to the firmware if it reports presses)."
                    : "While it is held, what it does when pressed runs again and again: for plus and minus, for scrolling."
                }
                footnote={repeatHeld ? `First after the delay, then at the pace given. Timer ${instanceName(repeatHeld.timer, copy.instance)}.` : undefined}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Toggle
                    checked={Boolean(repeatHeld)}
                    ariaLabel="Repeats while held"
                    onChange={(on) => {
                      setBehaviours((now) => ({ ...now, repeat: on ? { timer: timerName(name, "R"), delay: 400, every: 100 } : undefined }));
                      onEditEnd();
                    }}
                  />
                  {repeatHeld && (
                    <>
                      <NumberField
                        value={repeatHeld.delay}
                        range={{ min: 50, max: 65534 }}
                        prefix="after"
                        unit="ms"
                        ariaLabel="Delay before repeating"
                        className="w-[120px]"
                        onChange={(delay) => setBehaviours((now) => ({ ...now, repeat: { ...repeatHeld, delay } }), "repeatDelay")}
                        onEnd={onEditEnd}
                      />
                      <NumberField
                        value={repeatHeld.every}
                        range={{ min: 50, max: 65534 }}
                        prefix="every"
                        unit="ms"
                        ariaLabel="Repeat every"
                        className="w-[120px]"
                        onChange={(every) => setBehaviours((now) => ({ ...now, repeat: { ...repeatHeld, every } }), "repeatEvery")}
                        onEnd={onEditEnd}
                      />
                    </>
                  )}
                </div>
              </Row>
          )}
          {!drawn && (
              <p className={quiet}>
                Long press and repeat are written by the editor, so they come with blocks the editor draws.
              </p>
          )}
        </Section>
      </>
    );

  // ---- For the firmware ------------------------------------------------------------------------

  const known = firmware?.available === true;
  const touches = lines.filter((line) => line.what === "touch");
  const others = lines.filter((line) => line.what !== "touch");
  // One row per thing the firmware can send, not one per copy: the pattern says it for all.
  const grouped = new Map<string, InterfaceLine[]>();
  for (const line of others) {
    const key = `${line.what}/${line.pattern ?? line.command ?? line.part}`;
    grouped.set(key, [...(grouped.get(key) ?? []), line]);
  }
  const problems = [...new Set(lines.map((line) => line.problem).filter((text): text is string => Boolean(text)))];
  const pendingState = others.some((line) => line.what === "state" && line.on === undefined) && drawn;
  const pendingSenders = pendingState ? stateSenders : [];
  const touchInfo = (line: InterfaceLine) => firmware?.touches.find((touch) => touch.name === line.firmwareName && touch.value === line.id);

  const firmwareTab = (
    <>
      <Section
        title="For the firmware"
        name="firmware"
        aside={
          <Hint side="top" content={known ? `Read from ${firmware?.root ?? "the firmware's sources"}. Only read, never changed.` : "hmi-server found no firmware sources, so this shows what the block offers, not what the firmware uses."}>
            <span className="min-w-0 truncate text-[11px] text-slate-500">
              {known ? `read from ${firmware?.root?.split("/").filter(Boolean).pop() ?? "the sources"}/` : "sources not read"}
            </span>
          </Hint>
        }
      >
        <p className={quiet}>What the controller relies on. None of it moves unless you move it.</p>
        {problems.map((problem) => (
          <p key={problem} data-firmware-problem className="flex items-start gap-1.5 rounded-md border border-amber-400/30 bg-amber-400/10 px-2.5 py-2 text-xs leading-relaxed text-amber-100">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-300" />
            <span>
              <span className="font-medium">The firmware has to change.</span> {problem}.
            </span>
          </p>
        ))}
        {pendingSenders.length > 0 && problems.length === 0 && (
          <p data-firmware-pending className="flex items-start gap-1.5 rounded-md border border-amber-400/30 bg-amber-400/10 px-2.5 py-2 text-xs leading-relaxed text-amber-100">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-300" />
            <span>
              <span className="font-medium">The firmware will have to change.</span> Its lit picture gets a number at the next save;{" "}
              {pendingSenders.map((command) => `${where(command.at)} sends ${command.format}${command.values && command.values.length > 0 ? ` with ${command.values.join(" or ")}` : ""}`).join("; ")}
              , and will have to send the new numbers. They are shown here after the save.
            </span>
          </p>
        )}
        {lines.length === 0 && <p className={quiet}>The firmware has nothing to do with this block: it reports no touch and nothing of it is set from outside.</p>}
        {touches.length > 0 && (
          <div data-firmware-touches className="rounded-md border border-slate-800">
            <p className="border-b border-slate-800 px-2.5 py-1.5 text-xs text-slate-300">
              Reports its touch{touches.length > 1 ? "es" : ""}{" "}
              <span className="text-slate-500">({touches[0].text.split(", ").slice(1).join(", ") || "when touched"})</span>
            </p>
            <ul className="max-h-52 overflow-y-auto py-1">
              {touches.map((line) => {
                const info = touchInfo(line);
                return (
                  <li key={`${line.part}`} data-firmware-touch={line.id ?? ""} className="flex items-baseline gap-2 px-2.5 py-0.5 text-xs">
                    <span className="w-[84px] shrink-0 truncate font-mono text-slate-200">{line.part}</span>
                    <span className="shrink-0 text-slate-400">
                      id <span className="font-mono text-emerald-200">{line.id}</span>
                    </span>
                    <span className="min-w-0 flex-1 truncate text-right text-slate-400">
                      {line.firmwareName ? (
                        <Hint
                          side="top"
                          content={
                            info
                              ? `${where(info.at)}. ${info.handledAt.length > 0 ? `Acted on in ${info.handledAt.map(where).join(", ")}.` : "Named there, but nothing reacts to it yet."}`
                              : "The firmware's own name for this id."
                          }
                        >
                          <span>
                            <span className="font-mono text-emerald-200">{line.firmwareName}</span>
                            {info && info.handledAt.length === 0 && <span className="text-slate-500"> · not acted on</span>}
                          </span>
                        </Hint>
                      ) : known ? (
                        <span className="text-slate-500">no name in the firmware</span>
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {[...grouped.values()].map((group) => {
          const line = group[0];
          const senders = sendersOf(firmware, line);
          const all = group.length > 1;
          const text =
            line.what === "state" && all && line.pattern
              ? line.on !== undefined
                ? `Lit when the firmware sends ${line.pattern.replace("=%d", `=${line.on}`)}${line.off !== undefined ? `, dark with ${line.pattern.replace("=%d", `=${line.off}`)}` : ""}`
                : "Lit by the firmware, with the number its lit picture gets at the next save"
              : line.what === "label" && all
                ? `Each shows the text the firmware sends${/\(up to .*\)/.exec(line.text)?.[0] ? ` ${/\(up to .*\)/.exec(line.text)![0]}` : ""}`
                : line.what === "blink" && all && blink
                  ? `Each blinks while its bit of ${line.part}.val is set: bits ${blink.bit} to ${blink.bit + group.length - 1}, in the order of the copies`
                  : line.text.replace(/^./, (c) => c.toUpperCase());
          return (
            <div key={`${line.what}/${line.pattern ?? line.part}`} data-firmware-line={line.what} className="rounded-md border border-slate-800 px-2.5 py-1.5 text-xs leading-relaxed">
              <p className="text-slate-200">{text}</p>
              <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-slate-400">
                <span className="font-mono text-emerald-200">{all && line.pattern ? line.pattern : line.command}</span>
                {all && <span className="text-slate-500">for {group.map((entry) => entry.instance).slice(0, 2).join(", ")}{group.length > 2 ? ` … ${group[group.length - 1].instance}` : ""}</span>}
              </p>
              {known && (
                <p className={cn("mt-0.5", line.used ? "text-slate-400" : "text-slate-500")}>
                  {line.used
                    ? `The firmware does: ${once(senders).map((command) => where(command.at)).join(", ") || "yes"}.`
                    : "Nothing in the firmware sends this yet."}
                </p>
              )}
            </div>
          );
        })}
      </Section>
      <Section title="Made of" name="parts" aside={<span className="text-[11px] text-slate-500">ordinary components; open one to see it</span>}>
        <ul className="-mx-1">
          {(whole ? block.copies : picked.copies).slice(0, 1).concat(whole ? [] : picked.copies.slice(1)).flatMap((entry) =>
            entry.indexes.map((index) => {
              const component = page.components[index];
              const partName = componentName(component);
              const roles = Object.keys(entry.instance.parts).filter((role) => entry.instance.parts[role] === partName);
              return (
                <li key={index}>
                  <button
                    type="button"
                    data-block-part={partName}
                    className="group flex h-7 w-full items-center gap-1.5 rounded-md px-1 text-left outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500"
                    onClick={() => tools.selectPart(index)}
                  >
                    <span className="w-5 shrink-0 text-right text-[11px] tabular-nums text-slate-500">{index}</span>
                    <TypeIcon type={component.type} className="size-3.5 shrink-0 text-slate-500" />
                    <span className="min-w-0 truncate font-mono text-xs text-slate-200">{partName}</span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-slate-500">
                      {typeInfo(component.type, component.typeName).noun}
                      {roles.length > 0 ? ` · ${roles.join(", ")}` : " · timer"}
                    </span>
                    <ArrowUpRight className="size-3.5 shrink-0 text-slate-600 group-hover:text-slate-300" />
                  </button>
                </li>
              );
            })
          )}
        </ul>
        {whole && block.copies.length > 1 && (
          <p className={quiet}>Shown for {block.copies[0].instance.name}; the other {block.copies.length - 1} are made the same way.</p>
        )}
      </Section>
    </>
  );

  return (
    <div data-block-inspector={name} className="flex flex-col gap-3 text-[13px] text-slate-100">
      {header}
      {standing}
      <div role="tablist" className="flex h-8 rounded-md bg-slate-950 p-0.5">
        {(
          [
            ["look", "Look"],
            ["touch", "Touch"],
            ["firmware", "Firmware"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-block-tab={id}
            aria-selected={tab === id}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded text-xs font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-sky-500",
              tab === id ? "bg-slate-800 text-slate-50" : "text-slate-400 hover:text-slate-200"
            )}
            onClick={() => setTab(id)}
          >
            {label}
            {id === "firmware" && (problems.length > 0 || pendingSenders.length > 0) && <span className="size-1.5 rounded-full bg-amber-400" />}
          </button>
        ))}
      </div>
      <div className="flex flex-col">{tab === "look" ? lookTab : tab === "touch" ? touchTab : firmwareTab}</div>
      <footer className="flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-3">
        <Hint side="top" content={`Forget the block and keep its components and code as ordinary ones. Nothing on the page changes.${dropNote}`}>
          <button
            type="button"
            data-action="unblock"
            className={smallButton}
            onClick={() => tools.apply((current, context) => deleteBlock(current, pageIndex, name, context, { keepParts: true }))}
          >
            <Unlink className="size-3.5" /> Not a block any more
          </button>
        </Hint>
        <Hint side="top" content="Delete the block with its components. Each leaves its id free, so no other id moves.">
          <button
            type="button"
            data-action="delete-block"
            className={cn(smallButton, "text-red-300 hover:bg-red-400/10")}
            onClick={() => tools.apply((current, context) => deleteBlock(current, pageIndex, name, context, { keepParts: false }), { select: null })}
          >
            <Trash2 className="size-3.5" /> Delete
          </button>
        </Hint>
      </footer>
    </div>
  );
};
