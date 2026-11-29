// The inspector: what the selected component is, how it looks (Design) and
// what it does (Behaviour), in plain words. Built on the attribute schema.

import React from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ChevronRight,
  Search,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Attribute, DisplayComponent, DisplayPage, DisplayProject } from "../api";
import type { CodeContext } from "../code/context";
import { TypeIcon } from "../shell/typeIcon";
import { ColourField } from "./colourField";
import { seriesOf, TYPE, typeInfo } from "./componentTypes";
import { EventList, EventReveal } from "./events";
import { NameField, NumberField, TextField } from "./fields";
import { byteLength, Range, unstorable, useRemembered, useScrub } from "./hooks";
import { FontField, PageField, PictureField } from "./resourceFields";
import {
  AttributeGroup,
  AttributeSpec,
  AttributeTab,
  describeAttribute,
  describeComponent,
  SchemaOptions,
} from "./schema";
import { fieldClass, headingClass, Hint, Segmented, Select, Toggle, TooltipProvider } from "./ui";

export type InspectorProps = {
  project: DisplayProject;
  component: DisplayComponent;
  /** Names that `call` may use. */
  macroNames: ReadonlySet<string>;
  /** One attribute changed (or a few that belong together); `key` groups an undo step. */
  onChange: (values: Record<string, number | string>, key: string) => void;
  onEventChange: (section: string, code: string) => void;
  /** Closes the undo step that the last changes belong to. */
  onEditEnd: () => void;
  /**
   * Every selected component, `component` among them, when several are
   * selected. Their shared attributes are shown and a change goes to all.
   */
  components?: DisplayComponent[];
  /** The page the component is on: its other names must stay unique. */
  page?: DisplayPage;
  /** The document's pages as they are now; the project's saved pages otherwise. */
  pages?: DisplayPage[];
  /** Passed on to the code editor of every event: completion and name checks. */
  codeContext?: CodeContext;
  /**
   * Renames the component (or, for the page itself, the page) together with
   * the code that refers to it. With it the name is changed in one go, on
   * Enter or on leaving the field, instead of with every key through `onChange`.
   */
  onRename?: (name: string) => void;
  /** Why the component can't be called this, or null; replaces the inspector's own rules. */
  nameProblemOf?: (name: string) => string | null;
  /** Why the name can't be changed at all (a keyboard page), if it can't. */
  nameLocked?: string;
  /**
   * Nextion's keyboard pages that are in the project, for the Keyboard
   * property: `value` is what the `key` attribute takes to use the page.
   * Without it the property is a plain number.
   */
  keyboards?: KeyboardChoice[];
  /** Something to put under an event's code box: the tools that act on that code. */
  renderEventTools?: (
    section: string,
    selectedLines: () => { fromLine: number; toLine: number } | null
  ) => React.ReactNode;
  /** Show this event and put the cursor on this line of its code. A new object asks again. */
  reveal?: EventReveal | null;
  /** Called once `reveal` has been shown. */
  onRevealed?: () => void;
  /** Whether the canvas shows buttons pressed; offered when the handler is given. */
  pressedPreview?: boolean;
  onPressedPreviewChange?: (pressed: boolean) => void;
  className?: string;
};

export type KeyboardChoice = { value: number; label: string; page: string };

/** `key` holds this when no keyboard is bound. */
const NO_KEYBOARD = 255;

type Row = {
  spec: AttributeSpec;
  attribute: Attribute;
  /** The selected components differ in this value. */
  mixed: boolean;
  /** Has an effect for at least one selected component. */
  applies: boolean;
  range: Range;
};

type RowGroup = { id: AttributeGroup; label: string; tab: AttributeTab; rows: Row[] };

const rangeOf = (attribute: Attribute, spec: AttributeSpec): Range =>
  attribute.kind === "int"
    ? { min: Math.max(attribute.min, spec.min ?? attribute.min), max: Math.min(attribute.max, spec.max ?? attribute.max) }
    : { min: 0, max: 0 };

/** The attributes all the components have, grouped; one component is the plain case. */
function sharedGroups(components: DisplayComponent[], options: SchemaOptions): RowGroup[] {
  const [first, ...others] = components;
  const described = others.map(
    (component) =>
      new Map(
        describeComponent(component, options)
          .flatMap((group) => group.attributes)
          .map((entry) => [entry.spec.name, entry])
      )
  );
  return describeComponent(first, options)
    .map((group) => ({
      id: group.id,
      label: group.label,
      tab: group.tab,
      rows: group.attributes.flatMap(({ spec, attribute, applies }): Row[] => {
        const twins = described.map((byName) => byName.get(spec.name));
        if (twins.some((t) => !t || t.attribute.kind !== attribute.kind || t.spec.control !== spec.control)) return [];
        const range = rangeOf(attribute, spec);
        for (const twin of twins) {
          const other = rangeOf(twin!.attribute, twin!.spec);
          range.min = Math.max(range.min, other.min);
          range.max = Math.min(range.max, other.max);
        }
        return [
          {
            spec,
            attribute,
            mixed: twins.some((t) => t!.attribute.value !== attribute.value),
            applies: applies || twins.some((t) => t!.applies),
            range,
          },
        ];
      }),
    }))
    .filter((group) => group.rows.length > 0);
}

const matches = (row: Row, groupLabel: string, query: string) =>
  [row.spec.label, row.spec.name, groupLabel, row.spec.help].some((text) => text.toLowerCase().includes(query));

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : noun.endsWith("x") || noun.endsWith("ch") ? "es" : "s"}`;

/** "20 times a second" for a timer's interval. */
const rhythm = (milliseconds: number) => {
  if (milliseconds <= 0) return undefined;
  if (milliseconds < 1000) {
    const rate = 1000 / milliseconds;
    return `${Number.isInteger(rate) ? rate : rate.toFixed(1)} times a second`;
  }
  const seconds = milliseconds / 1000;
  return `every ${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} s`;
};

const ALIGN_X = [
  { value: 0, label: "Left", icon: <AlignLeft className="h-3.5 w-3.5" /> },
  { value: 1, label: "Centre", icon: <AlignCenter className="h-3.5 w-3.5" /> },
  { value: 2, label: "Right", icon: <AlignRight className="h-3.5 w-3.5" /> },
];
const ALIGN_Y = [
  { value: 0, label: "Top", icon: <AlignVerticalJustifyStart className="h-3.5 w-3.5" /> },
  { value: 1, label: "Middle", icon: <AlignVerticalJustifyCenter className="h-3.5 w-3.5" /> },
  { value: 2, label: "Bottom", icon: <AlignVerticalJustifyEnd className="h-3.5 w-3.5" /> },
];

/** The plain name of a row; hovering explains it and gives Nextion's name. */
const RowLabel = ({
  row,
  names,
  showName,
  onScrub,
  onEnd,
}: {
  row: Row;
  /** Nextion's names, when the row edits more than one attribute. */
  names?: string;
  showName: boolean;
  onScrub: (name: string, value: number) => void;
  onEnd: () => void;
}) => {
  const { spec } = row;
  // Number labels can be dragged sideways to change the value.
  const scrub = useScrub({
    value: row.attribute.kind === "int" && !row.mixed && spec.control === "number" ? row.attribute.value : undefined,
    range: row.range,
    disabled: spec.readOnly,
    onChange: (value) => onScrub(spec.name, value),
    onEnd,
  });
  return (
    <Hint
      content={
        <>
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-slate-100">{spec.label}</span>
            {spec.known && <span className="font-mono text-[11px] text-sky-300">{names ?? spec.name}</span>}
          </span>
          {spec.help}
          {!row.applies && spec.unless && <span className="mt-1 block text-amber-300">{spec.unless}.</span>}
        </>
      }
    >
      <span className="flex min-w-0 flex-col justify-center self-stretch py-0.5" {...scrub}>
        <span className={cn("truncate text-xs text-slate-400", !spec.known && "font-mono")}>{spec.label}</span>
        {showName && spec.known && (
          <span className="truncate font-mono text-[10px] leading-tight text-slate-600">{names ?? spec.name}</span>
        )}
      </span>
    </Hint>
  );
};

// Groups that start closed until the user opens them.
const CLOSED_AT_FIRST: Partial<Record<AttributeGroup, boolean>> = { advanced: true };

export const Inspector = ({
  project,
  component,
  macroNames,
  onChange,
  onEventChange,
  onEditEnd,
  components,
  page,
  pages,
  codeContext,
  onRename,
  nameProblemOf,
  nameLocked,
  keyboards,
  renderEventTools,
  reveal,
  onRevealed,
  pressedPreview,
  onPressedPreviewChange,
  className,
}: InspectorProps) => {
  const selection = React.useMemo(
    () => (components && components.length > 0 ? components : [component]),
    [components, component]
  );
  const several = selection.length > 1;
  const type = typeInfo(component.type, component.typeName);
  const sameType = selection.every((c) => c.type === component.type);
  const isPage = !several && component.type === TYPE.PAGE;
  const visual = selection.some((c) => typeInfo(c.type, c.typeName).visual && c.attributes.some((a) => a.name === "x"));
  const allPages = pages ?? project.pages;

  const options = React.useMemo<SchemaOptions>(() => ({ series: seriesOf(project.model) }), [project.model]);
  const groups = React.useMemo(() => sharedGroups(selection, options), [selection, options]);
  const rowByName = React.useMemo(
    () => new Map(groups.flatMap((g) => g.rows).map((row) => [row.spec.name, row])),
    [groups]
  );

  const [tab, setTab] = useRemembered<AttributeTab>("tab", "design");
  const [showAll, setShowAll] = useRemembered("showAll", false);
  const [closed, setClosed] = useRemembered<Partial<Record<AttributeGroup, boolean>>>("closedGroups", CLOSED_AT_FIRST);
  const [query, setQuery] = React.useState("");
  const [nameProblem, setNameProblem] = React.useState<string>();
  const [textProblem, setTextProblem] = React.useState<{ message: string; text: string }>();
  const needle = query.trim().toLowerCase();

  // Asked to show a line of an event's code: the events are on the Behaviour
  // tab, and hidden while a property is searched for.
  React.useEffect(() => {
    if (!reveal) return;
    setQuery("");
    if (visual) setTab("behaviour");
    // Only a new `reveal` asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);

  // Colours already used anywhere in the project, most used first.
  const projectColours = React.useMemo(() => {
    const counts = new Map<number, number>();
    for (const projectPage of allPages) {
      for (const item of projectPage.components) {
        for (const attribute of item.attributes) {
          if (attribute.kind === "int" && describeAttribute(item, attribute, options).control === "colour") {
            counts.set(attribute.value, (counts.get(attribute.value) ?? 0) + 1);
          }
        }
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([value]) => value);
  }, [allPages, options]);

  const set = (name: string, value: number | string) => onChange({ [name]: value }, name);
  const setNow = (name: string, value: number | string) => {
    onChange({ [name]: value }, name);
    onEditEnd();
  };

  // ---- Header -----------------------------------------------------------------------

  const name = component.attributes.find((a) => a.name === "objname");
  const id = component.attributes.find((a) => a.name === "id");
  const takenNames = React.useMemo(() => {
    const index = page ? page.components.indexOf(component) : -1;
    if (isPage) {
      const own = page ? allPages.indexOf(page) : -1;
      return new Set(allPages.filter((_, i) => i !== own).map((p) => p.name));
    }
    return new Set(
      (page?.components ?? [])
        .filter((_, i) => i !== index && i !== 0)
        .map((c) => c.attributes.find((a) => a.name === "objname")?.value as string)
    );
  }, [page, component, isPage, allPages]);
  const nameValue = name?.kind === "text" ? name.value : "";
  const validateName = (text: string) => {
    if (text === "") return "A name is needed.";
    if (unstorable(text).length > 0) return `${unstorable(text)[0]} can't be stored in a name.`;
    if (byteLength(text) > 14) return `${byteLength(text)} bytes long; names hold 14 at most.`;
    if (takenNames.has(text) && text !== nameValue) return isPage ? `Another page is called ${text}.` : `${text} is already used on this page.`;
    return undefined;
  };
  const nameAdvice =
    !nameProblem && /[\s."',;()[\]{}=+\-*/%&|^<>!]/.test(nameValue)
      ? "Spaces and operators in a name break code that refers to it."
      : undefined;

  const typeCounts = new Map<string, number>();
  for (const item of selection) {
    const noun = typeInfo(item.type, item.typeName).noun;
    typeCounts.set(noun, (typeCounts.get(noun) ?? 0) + 1);
  }

  const header = (
    <header className="flex flex-col gap-2">
      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-800 text-sky-400">
          <TypeIcon type={sameType ? component.type : -1} className="h-4 w-4" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-medium leading-tight text-slate-100">
            {several ? `${selection.length} components` : type.label}
          </span>
          <span className="truncate text-xs leading-tight text-slate-400">
            {several
              ? [...typeCounts.entries()].map(([noun, count]) => plural(count, noun)).join(", ")
              : type.summary}
          </span>
        </div>
        {!several && id?.kind === "int" && (
          <Hint side="bottom" content="The component's ID: its place in the page's drawing order. Code can use it instead of the name.">
            <span className="shrink-0 rounded-md border border-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-400">
              id {id.value}
            </span>
          </Hint>
        )}
      </div>
      {!several && name?.kind === "text" && (
        <div className="flex flex-col gap-1">
          {onRename ? (
            <Hint
              side="bottom"
              content={
                nameLocked ??
                "Enter renames. Code that refers to the old name is changed with it, in one undo step."
              }
            >
              <div>
                <NameField
                  value={name.value}
                  disabled={nameLocked !== undefined}
                  ariaLabel="Name"
                  placeholder="Name"
                  className="h-8 text-[13px]"
                  validate={(text) => (nameProblemOf ? (nameProblemOf(text) ?? undefined) : validateName(text))}
                  onProblem={setNameProblem}
                  onCommit={onRename}
                />
              </div>
            </Hint>
          ) : (
            <TextField
              value={name.value}
              monospace
              ariaLabel="Name"
              placeholder="Name"
              className="h-8 text-[13px]"
              validate={validateName}
              onProblem={(problem) => setNameProblem(problem)}
              onChange={(value) => set("objname", value)}
              onEnd={onEditEnd}
            />
          )}
          {(nameProblem ?? nameAdvice) && (
            <p data-name-problem className={cn("text-xs", nameProblem ? "text-red-400" : "text-amber-400")}>
              {nameProblem ? `${nameProblem} The name stays ${name.value} until this is fixed.` : nameAdvice}
            </p>
          )}
        </div>
      )}
      {several && (
        <p className="text-xs text-slate-400">
          Showing what they have in common. A change goes to all of them.
        </p>
      )}
    </header>
  );

  // ---- Controls ---------------------------------------------------------------------

  const numberOf = (row: Row) => (row.attribute.kind === "int" ? row.attribute.value : 0);

  const control = (row: Row, compact = false): React.ReactNode => {
    const { spec, attribute, mixed, range } = row;
    const label = spec.label;
    if (attribute.kind === "text") {
      return (
        <TextField
          value={attribute.value}
          mixed={mixed}
          ariaLabel={label}
          onChange={(value) => set(spec.name, value)}
          onEnd={onEditEnd}
        />
      );
    }
    const value = attribute.value;
    const disabled = spec.readOnly;
    if (spec.name === "key" && keyboards) {
      // Which keyboard page opens: `key` holds the keyboard's number, and the
      // editor wants a component with a keyboard to be global.
      const scope = rowByName.get("vscope");
      const local = scope?.attribute.kind === "int" && (scope.mixed || scope.attribute.value !== 1);
      return (
        <Select
          value={value}
          mixed={mixed}
          disabled={disabled}
          ariaLabel={label}
          options={[
            { value: NO_KEYBOARD, label: "None" },
            ...keyboards.map((k) => ({ value: k.value, label: k.label, help: `The page ${k.page}` })),
          ]}
          onChange={(next) => {
            onChange(next !== NO_KEYBOARD && local ? { key: next, vscope: 1 } : { key: next }, "key");
            onEditEnd();
          }}
        />
      );
    }
    switch (spec.control) {
      case "colour":
        return (
          <ColourField
            value={value}
            mixed={mixed}
            disabled={disabled}
            compact={compact}
            ariaLabel={label}
            projectColours={projectColours}
            onChange={(next) => set(spec.name, next)}
            onEnd={onEditEnd}
          />
        );
      case "picture":
        return (
          <PictureField
            project={project}
            value={value}
            mixed={mixed}
            disabled={disabled}
            compact={compact}
            fullScreenOnly={spec.name.startsWith("picc")}
            ariaLabel={label}
            onChange={(next) => set(spec.name, next)}
            onEnd={onEditEnd}
          />
        );
      case "font":
        return (
          <FontField
            fonts={project.fonts}
            value={value}
            mixed={mixed}
            disabled={disabled}
            ariaLabel={label}
            onChange={(next) => set(spec.name, next)}
            onEnd={onEditEnd}
          />
        );
      case "toggle":
        return value === 0 || value === 1 || mixed ? (
          <Toggle
            checked={value === 1}
            mixed={mixed}
            disabled={disabled}
            ariaLabel={label}
            onChange={(checked) => setNow(spec.name, checked ? 1 : 0)}
          />
        ) : (
          // Not 0 or 1: shown as it is rather than forced into a switch.
          <NumberField value={value} range={range} ariaLabel={label} onChange={(next) => set(spec.name, next)} onEnd={onEditEnd} />
        );
      case "page":
        return (
          <PageField
            project={{ ...project, pages: allPages }}
            value={value}
            mixed={mixed}
            disabled={disabled}
            noneValue={spec.specials?.[0]?.value ?? 255}
            noneLabel={spec.specials?.[0]?.label ?? "None"}
            ariaLabel={label}
            onChange={(next) => setNow(spec.name, next)}
          />
        );
      case "choice": {
        const choices = spec.choices ?? [];
        if (spec.name === "sendkey") {
          return (
            <div className="flex gap-1.5">
              {[
                { bit: 2, label: "On press" },
                { bit: 1, label: "On release" },
              ].map(({ bit, label: text }) => {
                const on = !mixed && (value & bit) !== 0;
                return (
                  <button
                    key={bit}
                    type="button"
                    aria-pressed={on}
                    className={cn(
                      "h-7 flex-1 rounded-md border px-2 text-xs outline-none transition-colors focus-visible:border-sky-500",
                      on
                        ? "border-sky-500/60 bg-sky-500/15 text-sky-200"
                        : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                    )}
                    onClick={() => setNow(spec.name, on ? value & ~bit : (mixed ? 0 : value) | bit)}
                  >
                    {text}
                  </button>
                );
              })}
            </div>
          );
        }
        const known = mixed || choices.some((c) => c.value === value);
        const short = choices.length <= 3 && choices.reduce((sum, c) => sum + c.label.length, 0) <= 26;
        return short && known && !compact ? (
          <Segmented
            value={value}
            mixed={mixed}
            disabled={disabled}
            ariaLabel={label}
            segments={choices}
            onChange={(next) => setNow(spec.name, next)}
          />
        ) : (
          <Select
            value={value}
            mixed={mixed}
            disabled={disabled}
            ariaLabel={label}
            options={choices}
            onChange={(next) => setNow(spec.name, next)}
          />
        );
      }
      default: {
        const special = mixed ? undefined : spec.specials?.find((s) => s.value === value)?.label;
        const field = (
          <NumberField
            value={value}
            mixed={mixed}
            range={range}
            readOnly={spec.readOnly}
            unit={spec.unit}
            special={special}
            ariaLabel={label}
            className={spec.bar ? "w-[84px] shrink-0" : undefined}
            onChange={(next) => set(spec.name, next)}
            onEnd={onEditEnd}
          />
        );
        if (!spec.bar) return field;
        return (
          <div className="flex items-center gap-2">
            <input
              type="range"
              aria-label={label}
              className="h-1 min-w-0 flex-1 cursor-pointer accent-sky-500"
              min={range.min}
              max={range.max}
              value={mixed ? range.min : value}
              onChange={({ target }) => set(spec.name, Number(target.value))}
              onPointerUp={onEditEnd}
              onKeyUp={onEditEnd}
              onBlur={onEditEnd}
            />
            {field}
          </div>
        );
      }
    }
  };

  // ---- Rows -------------------------------------------------------------------------

  const visibleRow = (row: Row, groupLabel: string) =>
    needle ? matches(row, groupLabel, needle) : showAll || row.applies;

  const rowShell = (row: Row, children: React.ReactNode, footnote?: React.ReactNode, names?: string) => (
    <div
      key={row.spec.name}
      data-attribute={row.spec.name}
      className={cn("grid grid-cols-[104px_minmax(0,1fr)] items-center gap-x-2", !row.applies && "opacity-50")}
    >
      <RowLabel row={row} names={names} showName={showAll || needle !== ""} onScrub={set} onEnd={onEditEnd} />
      <div className="flex min-h-7 min-w-0 flex-col justify-center gap-1">
        {children}
        {footnote && <span className="text-[11px] text-slate-500">{footnote}</span>}
      </div>
    </div>
  );

  const textRow = (row: Row) => {
    const { spec, attribute } = row;
    if (attribute.kind !== "text") return rowShell(row, control(row));
    const limit = rowByName.get("txt_maxl");
    const maximum = limit && limit.attribute.kind === "int" && !limit.mixed ? limit.attribute.value : undefined;
    const wraps = rowByName.get("isbr")?.attribute.value === 1 || component.type === TYPE.VARIABLE || component.type === TYPE.QR_CODE;
    const validate = (text: string) => {
      if (unstorable(text).length > 0) return `${unstorable(text)[0]} can't be stored yet (Latin-1 only).`;
      if (maximum !== undefined && byteLength(text) > maximum) return `${byteLength(text)} bytes; the maximum length is ${maximum}.`;
      return undefined;
    };
    const used = byteLength(attribute.value);
    const tooLong = textProblem && maximum !== undefined && byteLength(textProblem.text) > maximum && unstorable(textProblem.text).length === 0;
    return (
      <div key={spec.name} data-attribute={spec.name} className={cn("flex flex-col gap-1", !row.applies && "opacity-50")}>
        <div className="flex items-baseline justify-between">
          <RowLabel row={row} showName={showAll || needle !== ""} onScrub={set} onEnd={onEditEnd} />
          {maximum !== undefined && !row.mixed && (
            <span className="text-[11px] tabular-nums text-slate-500">
              {used} of {maximum} bytes
            </span>
          )}
        </div>
        <TextField
          value={attribute.value}
          mixed={row.mixed}
          multiline={wraps}
          ariaLabel={spec.label}
          validate={validate}
          onProblem={(message, text) => setTextProblem(message ? { message, text } : undefined)}
          onChange={(value) => set(spec.name, value)}
          onEnd={onEditEnd}
        />
        {textProblem && (
          <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-red-400">
            {textProblem.message}
            {tooLong && (
              <button
                type="button"
                className="rounded text-sky-400 underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-sky-500"
                // Before the text box loses focus and forgets what was typed.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange({ txt_maxl: byteLength(textProblem.text), [spec.name]: textProblem.text }, spec.name);
                  setTextProblem(undefined);
                }}
              >
                Raise the maximum to {byteLength(textProblem.text)}
              </button>
            )}
          </p>
        )}
      </div>
    );
  };

  const layoutBlock = (rows: Row[]) => {
    if (isPage) {
      return (
        <p className="text-xs text-slate-400">
          {project.width} × {project.height} px, the size of the display.
        </p>
      );
    }
    const prefixes: Record<string, string> = { x: "X", y: "Y", w: "W", h: "H" };
    const grid = rows.filter((row) => row.spec.name in prefixes);
    const rest = rows.filter((row) => !(row.spec.name in prefixes));
    return (
      <>
        {grid.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5">
            {grid.map((row) => (
              <Hint
                key={row.spec.name}
                side="top"
                content={
                  <>
                    <span className="text-slate-100">{row.spec.label}</span>{" "}
                    <span className="font-mono text-[11px] text-sky-300">{row.spec.name}</span>
                    <br />
                    {row.spec.help} Drag the letter to change it.
                  </>
                }
              >
                <div data-attribute={row.spec.name}>
                  <NumberField
                    value={numberOf(row)}
                    mixed={row.mixed}
                    // Nextion Editor does not open a project with a component under 2 by 2.
                    range={row.spec.name === "w" || row.spec.name === "h" ? { ...row.range, min: Math.max(2, row.range.min) } : row.range}
                    prefix={prefixes[row.spec.name]}
                    ariaLabel={row.spec.label}
                    onChange={(value) => set(row.spec.name, value)}
                    onEnd={onEditEnd}
                  />
                </div>
              </Hint>
            ))}
          </div>
        )}
        {rest.map((row) => rowShell(row, control(row)))}
      </>
    );
  };

  const isButton = selection.every((c) => c.type === TYPE.BUTTON || c.type === TYPE.DUAL_STATE_BUTTON);

  const groupBody = (group: RowGroup, rows: Row[]) => {
    if (group.id === "layout") return layoutBlock(rows);
    const byName = new Map(rows.map((row) => [row.spec.name, row]));
    const done = new Set<string>();
    let pairHeaderShown = false;
    const out: React.ReactNode[] = [];
    for (const row of rows) {
      const { spec } = row;
      if (done.has(spec.name)) continue;
      // A pressed twin is drawn beside its normal look, when that comes up.
      const paired = isButton && (spec.control === "colour" || spec.control === "picture");
      if (paired && spec.pressedOf && byName.has(spec.pressedOf) && !done.has(spec.pressedOf)) continue;
      done.add(spec.name);
      // Left/centre/right and top/middle/bottom share a row.
      if (spec.name === "xcen" && byName.has("ycen")) {
        const vertical = byName.get("ycen")!;
        done.add("ycen");
        out.push(
          rowShell(
            row,
            <div className="flex gap-1.5">
              <Segmented className="flex-1" value={numberOf(row)} mixed={row.mixed} ariaLabel="Horizontal align"
                segments={ALIGN_X} onChange={(value) => setNow("xcen", value)} />
              <Segmented className="flex-1" value={numberOf(vertical)} mixed={vertical.mixed} ariaLabel="Vertical align"
                segments={ALIGN_Y} onChange={(value) => setNow("ycen", value)} />
            </div>,
            undefined,
            "xcen ycen"
          )
        );
        continue;
      }
      // A normal look and its pressed twin sit side by side.
      const twin = rows.find((r) => r.spec.pressedOf === spec.name);
      if (twin && paired) {
        done.add(twin.spec.name);
        if (!pairHeaderShown) {
          pairHeaderShown = true;
          out.push(
            <div key={`${spec.name}/states`} className="grid grid-cols-[104px_minmax(0,1fr)] gap-x-2">
              <span />
              <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-500">
                <span>Normal</span>
                <span>{selection.every((c) => c.type === TYPE.DUAL_STATE_BUTTON) ? "On" : "Pressed"}</span>
              </div>
            </div>
          );
        }
        out.push(
          rowShell(
            { ...row, spec: { ...spec, help: `${spec.help} The second box is the same for the pressed look.` } },
            <div className="grid grid-cols-2 gap-1.5">
              {control(row, true)}
              <div data-attribute={twin.spec.name} className="min-w-0">
                {control(twin, true)}
              </div>
            </div>,
            undefined,
            `${spec.name} ${twin.spec.name}`
          )
        );
        continue;
      }
      if (spec.control === "multiline" || (spec.name === "txt" && row.attribute.kind === "text")) {
        out.push(textRow(row));
        continue;
      }
      let footnote: React.ReactNode =
        spec.name === "tim" && component.type === TYPE.TIMER && !row.mixed ? rhythm(numberOf(row)) : undefined;
      if (spec.name === "key" && keyboards && !row.mixed) {
        const bound = numberOf(row) !== NO_KEYBOARD;
        const scope = rowByName.get("vscope");
        const local = scope?.attribute.kind === "int" && scope.attribute.value !== 1;
        const known = keyboards.some((k) => k.value === numberOf(row));
        if (bound && !known) {
          footnote = <span className="text-amber-400">The project has no keyboard page with this number; it won't compile.</span>;
        } else if (bound && local) {
          footnote = (
            <span className="text-amber-400">
              A component with a keyboard has to be global.{" "}
              <button
                type="button"
                className="rounded text-sky-400 underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-sky-500"
                onClick={() => setNow("vscope", 1)}
              >
                Make it global
              </button>
            </span>
          );
        } else if (bound) {
          footnote = "Touching it opens that page to type the value. Its scope is Global, as a keyboard needs.";
        } else if (keyboards.length === 0) {
          footnote = "To use one, add one of Nextion's keyboard pages with + above the page list.";
        }
      }
      out.push(rowShell(row, control(row), footnote));
    }
    return out;
  };

  const groupSection = (group: RowGroup) => {
    const rows = group.rows.filter((row) => visibleRow(row, group.label));
    const unused = group.rows.length - rows.length;
    if (rows.length === 0 && !(group.id === "layout" && isPage && !needle)) return null;
    const open = needle !== "" || !closed[group.id];
    const pressedSwitch = group.id === "fill" && isButton && onPressedPreviewChange !== undefined && open;
    return (
      <section key={group.id} data-group={group.id} className="border-t border-slate-800 first:border-t-0">
        <div className="flex h-8 items-center gap-2">
          <button
            type="button"
            aria-expanded={open}
            className="flex h-full min-w-0 flex-1 items-center gap-1 rounded text-left outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
            onClick={() => setClosed((previous) => ({ ...previous, [group.id]: !previous[group.id] }))}
          >
            <ChevronRight className={cn("h-3.5 w-3.5 text-slate-500 transition-transform", open && "rotate-90")} />
            <span className={headingClass}>{group.label}</span>
          </button>
          {pressedSwitch ? (
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-slate-400">
              Show pressed
              <Toggle checked={!!pressedPreview} ariaLabel="Show buttons pressed on the canvas" onChange={onPressedPreviewChange!} />
            </label>
          ) : (
            !needle && !showAll && unused > 0 && (
              <Hint content="Attributes that have no effect right now, for example the colour of a picture fill. Turn on All to see them.">
                <span className="shrink-0 text-[11px] text-slate-600">{unused} not in use</span>
              </Hint>
            )
          )}
        </div>
        {open && <div className="flex flex-col gap-1.5 pb-3">{groupBody(group, rows)}</div>}
      </section>
    );
  };

  // ---- Assembly ---------------------------------------------------------------------

  const events = several ? [] : component.events;
  const eventsWithCode = events.filter((event) => event.code.trim() !== "").length;
  const sendKey = rowByName.get("sendkey");
  const eventList = events.length > 0 && (
    <section data-group="events" className="flex flex-col gap-2 pb-3">
      {visual && <span className={cn(headingClass, "flex h-8 items-center")}>Events</span>}
      <EventList
        events={events}
        macroNames={macroNames}
        codeContext={codeContext}
        sendKey={sendKey?.attribute.kind === "int" ? sendKey.attribute.value : undefined}
        alwaysOpen={!visual && events.length === 1}
        onEventChange={onEventChange}
        onEditEnd={onEditEnd}
        renderTools={renderEventTools}
        reveal={reveal}
        onRevealed={onRevealed}
        // "Tell the firmware" can be taken away from its row: it is the component's `sendkey`.
        onAttributeChange={(values) => {
          onChange(values, "sendkey");
          onEditEnd();
        }}
      />
    </section>
  );

  const sections = (which: AttributeTab) => groups.filter((g) => g.tab === which).map(groupSection);
  const nothingFound =
    needle !== "" && groups.every((g) => g.rows.every((row) => !matches(row, g.label, needle)));

  let body: React.ReactNode;
  if (needle) {
    body = nothingFound ? (
      <p className="py-6 text-center text-xs text-slate-400">
        No property matches “{query.trim()}”. Try a plain word or Nextion's name, like bco.
      </p>
    ) : (
      groups.map(groupSection)
    );
  } else if (!visual) {
    // Timers and variables have no look: one short list, code included.
    const timing = groups.filter((g) => g.id === "timing" || g.id === "value");
    const others = groups.filter((g) => g.id !== "timing" && g.id !== "value");
    body = (
      <>
        {timing.map(groupSection)}
        {eventList}
        {others.map(groupSection)}
      </>
    );
  } else if (tab === "behaviour") {
    body = (
      <>
        {eventList}
        {several && (
          <p className="pb-2 text-xs text-slate-400">Select a single component to edit its events.</p>
        )}
        {sections("behaviour")}
      </>
    );
  } else {
    body = sections("design");
  }

  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={200}>
      <div className={cn("flex flex-col gap-3 text-[13px] text-slate-100", className)} data-inspector={component.type}>
        {header}

        {visual && !needle && (
          <div role="tablist" className="flex h-8 rounded-md bg-slate-950 p-0.5">
            {(["design", "behaviour"] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded text-xs font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-sky-500",
                  tab === id ? "bg-slate-800 text-slate-50" : "text-slate-400 hover:text-slate-200"
                )}
                onClick={() => setTab(id)}
              >
                {id === "design" ? "Design" : "Behaviour"}
                {id === "behaviour" && eventsWithCode > 0 && (
                  <Hint side="top" content={`${plural(eventsWithCode, "event")} with code`}>
                    <span className="rounded-full bg-sky-500/20 px-1.5 text-[10px] leading-4 text-sky-300">
                      {eventsWithCode}
                    </span>
                  </Hint>
                )}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              className={cn(fieldClass, "pl-7 pr-7")}
              placeholder="Find a property"
              aria-label="Find a property"
              spellCheck={false}
              value={query}
              onChange={({ target }) => setQuery(target.value)}
              onKeyDown={(event) => event.key === "Escape" && setQuery("")}
            />
            {query !== "" && (
              <button
                type="button"
                aria-label="Clear the search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 outline-none hover:text-slate-200 focus-visible:ring-1 focus-visible:ring-sky-500"
                onClick={() => setQuery("")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </label>
          <Hint content="Show every attribute, with Nextion's own names, including those that have no effect right now.">
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-slate-400">
              All
              <Toggle checked={showAll} ariaLabel="Show all attributes" onChange={setShowAll} />
            </label>
          </Hint>
        </div>

        <div className="flex flex-col">{body}</div>
      </div>
    </TooltipProvider>
  );
};
