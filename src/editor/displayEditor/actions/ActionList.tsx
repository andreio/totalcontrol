// What an event does, as rows that can be read, changed, added and removed.
// The inspector and the flow view both show this list; the code box stays the
// truth and is one click away (`onOpenCode`).
//
// Every change is made in the code (edit.ts) and handed up as the new code,
// so the list never holds anything the code does not.

import React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Braces, Check, ChevronsUpDown, Lock, LucideIcon, Plus, TriangleAlert, X } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { CodeDoc, objName } from "../code/context";
import { Hint } from "../inspector/ui";
import { insertAction, removeAction, replaceAction } from "./edit";
import { Action, ActionItem, CodeItem, EventItem } from "./model";
import { actionIcon, addActionButtonClass, ICONS } from "./icons";
import { actionOf, readEvent, statementFor } from "./parse";
import { Choice, currentValue, defaultAction, namesOf, settableOf } from "./picks";
import { resolvePage } from "./resolve";
import {
  ACTION_CHOICES,
  attributeWord,
  describeAction,
  describeCondition,
  Phrase,
  splitTarget,
  standingNote,
  WordContext,
} from "./words";

export type ActionListProps = {
  code: string;
  doc: CodeDoc;
  /** The page the code is on; null for a macro or the startup script. */
  pageIndex: number | null;
  /** The component the event belongs to (its name), so rows can say "its own". */
  self?: string;
  /** The new code after a change. Each call is one change. */
  onChange: (code: string) => void;
  /** Show the code at a line (from 1). */
  onOpenCode?: (line: number) => void;
  /** Rows that come from attributes rather than code, shown first. */
  facts?: React.ReactNode;
  /** A row is being changed right after it was added: its line, from 0. */
  editing?: number | null;
  onEditing?: (line: number | null) => void;
  readOnly?: boolean;
  /** What to say when there is nothing; nothing is said without it. */
  empty?: React.ReactNode;
  className?: string;
};

// ---- small parts ----------------------------------------------------------------------

export const PhraseText = ({ phrase, className }: { phrase: Phrase; className?: string }) => (
  <span className={className}>
    {phrase.map((part, index) =>
      part.tone === "name" ? (
        <span key={index} className="font-mono text-[12px] font-medium text-slate-50">
          {part.text}
        </span>
      ) : part.tone === "value" ? (
        <span key={index} className="break-all font-mono text-[12px] text-sky-200">
          {part.text}
        </span>
      ) : part.tone === "warn" ? (
        <span key={index} className="text-amber-400">
          {part.text}
        </span>
      ) : (
        <React.Fragment key={index}>{part.text}</React.Fragment>
      )
    )}
  </span>
);

/** "if sys0==1": drawn dashed, as the links that only sometimes happen are. */
export const ConditionChip = ({ condition }: { condition: string | null }) => {
  const words = describeCondition(condition);
  if (words === null) return null;
  return (
    <span
      data-condition
      title="This does not always run"
      className="ml-1.5 inline-block max-w-full truncate rounded border border-dashed border-slate-600 px-1 align-baseline font-mono text-[11px] leading-[15px] text-slate-400"
    >
      {words}
    </span>
  );
};

/** "inside edit": the line stands in a brace that the block's generated lines
 *  open and close (the short press of a block with a long press). */
export const WithinChip = ({ within }: { within: string | null }) =>
  within === null ? null : (
    <span
      data-within={within}
      title={`Between the lines the block ${within} wrote, inside the brace they open and close. With a long press on the block, this runs on a short press only.`}
      className="ml-1.5 inline-block max-w-full truncate rounded border border-slate-700 px-1 align-baseline text-[11px] leading-[15px] text-slate-400"
    >
      inside <span className="font-mono">{within}</span>
    </span>
  );

/** A small drop-down of names. A value that is not listed is listed first. */
const Pick = ({
  value,
  choices,
  ariaLabel,
  mono = true,
  onChange,
}: {
  value: string;
  choices: Choice[];
  ariaLabel: string;
  mono?: boolean;
  onChange: (value: string) => void;
}) => {
  const listed = choices.some((c) => c.value === value) ? choices : [{ value, label: value }, ...choices];
  return (
    <SelectPrimitive.Root value={value} onValueChange={onChange}>
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        className={cn(
          "flex h-6 min-w-0 max-w-[170px] items-center gap-1 rounded border border-slate-700 bg-slate-950 pl-1.5 pr-1 text-left text-xs text-slate-100 outline-none hover:border-slate-600 focus:border-sky-500",
          mono && "font-mono"
        )}
      >
        <span className="truncate">
          <SelectPrimitive.Value />
        </span>
        <SelectPrimitive.Icon>
          <ChevronsUpDown className="size-3 shrink-0 text-slate-500" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className="z-[70] max-h-[min(var(--radix-select-content-available-height),320px)] min-w-[var(--radix-select-trigger-width)] max-w-[280px] overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-100 shadow-xl shadow-black/50"
        >
          <SelectPrimitive.Viewport className="p-1">
            {listed.map((choice) => (
              <SelectPrimitive.Item
                key={choice.value}
                value={choice.value}
                className="relative flex cursor-default select-none items-baseline gap-2 rounded py-1 pl-6 pr-2 outline-none data-[highlighted]:bg-slate-800"
              >
                <span className="absolute left-1.5 top-1.5">
                  <SelectPrimitive.ItemIndicator>
                    <Check className="size-3 text-sky-400" />
                  </SelectPrimitive.ItemIndicator>
                </span>
                <SelectPrimitive.ItemText>
                  <span className={cn(mono && "font-mono")}>{choice.label}</span>
                </SelectPrimitive.ItemText>
                {choice.help && <span className="ml-auto pl-3 font-sans text-[11px] text-slate-500">{choice.help}</span>}
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
};

/** Two words side by side, one of them chosen: Show | Hide. */
const Either = ({
  value,
  on,
  off,
  ariaLabel,
  onChange,
}: {
  value: boolean;
  on: string;
  off: string;
  ariaLabel: string;
  onChange: (value: boolean) => void;
}) => (
  <span role="radiogroup" aria-label={ariaLabel} className="inline-flex h-6 shrink-0 rounded border border-slate-700 bg-slate-950 p-px">
    {[true, false].map((option) => (
      <button
        key={String(option)}
        type="button"
        role="radio"
        aria-checked={value === option}
        className={cn(
          "rounded-[3px] px-1.5 text-xs outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
          value === option ? "bg-slate-700 text-slate-50" : "text-slate-400 hover:text-slate-200"
        )}
        onClick={() => value !== option && onChange(option)}
      >
        {option ? on : off}
      </button>
    ))}
  </span>
);

/** A value typed as code; taken on Enter or when the field is left. */
const ValueField = ({
  value,
  ariaLabel,
  placeholder,
  onCommit,
}: {
  value: string;
  ariaLabel: string;
  placeholder?: string;
  onCommit: (value: string) => void;
}) => {
  const [text, setText] = React.useState(value);
  React.useEffect(() => setText(value), [value]);
  const commit = () => {
    const next = text.trim();
    if (next !== "" && next !== value && !next.includes("\n")) onCommit(next);
    else setText(value);
  };
  return (
    <input
      aria-label={ariaLabel}
      spellCheck={false}
      autoComplete="off"
      placeholder={placeholder}
      className="h-6 min-w-0 flex-1 basis-24 rounded border border-slate-700 bg-slate-950 px-1.5 font-mono text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-sky-500"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        if (event.key === "Escape") {
          setText(value);
          event.stopPropagation();
        }
      }}
    />
  );
};

// ---- one row's editor -----------------------------------------------------------------

/** The choice "a page by its number" in the list of pages; no page can be called this. */
const COMPUTED_PAGE = "\u0000computed";

const ActionEditor = ({
  action,
  doc,
  pageIndex,
  onChange,
}: {
  action: Action;
  doc: CodeDoc;
  pageIndex: number | null;
  onChange: (action: Action) => void;
}) => {
  const names = React.useMemo(() => namesOf(doc, pageIndex), [doc, pageIndex]);
  switch (action.kind) {
    case "page": {
      const { target } = action;
      const resolved = resolvePage(target, doc);
      const written = target.by === "name" ? target.name : target.by === "number" ? String(target.number) : target.expression;
      // A page that is worked out when the line runs: `page sys0`, `page loadpageid.val`.
      const computed = resolved.kind === "computed" || resolved.kind === "caller";
      const value = computed ? COMPUTED_PAGE : resolved.kind === "page" ? doc.pages[resolved.index].name : written;
      return (
        <>
          <span>Go to</span>
          <Pick
            ariaLabel="Page"
            value={value}
            choices={[...names.pages, { value: COMPUTED_PAGE, label: "a page by its number…", help: "In a variable: page sys0" }]}
            onChange={(name) => {
              if (name !== COMPUTED_PAGE) onChange({ kind: "page", target: { by: "name", name } });
              // A start that compiles as it stands (sys0 is one of the display's own variables); the user types over it.
              else if (!computed) onChange({ kind: "page", target: { by: "name", name: "sys0" } });
            }}
          />
          {computed && (
            <ValueField
              ariaLabel="Where the page's number is"
              placeholder="sys0"
              value={written}
              onCommit={(text) => {
                // Only what reads back as the same line: a variable or an attribute, no spaces.
                const action = actionOf(`page ${text}`);
                if (action && action.kind === "page" && statementFor(action) === `page ${text}`) onChange(action);
              }}
            />
          )}
        </>
      );
    }
    case "show":
      return (
        <>
          <Either ariaLabel="Show or hide" value={action.show} on="Show" off="Hide" onChange={(show) => onChange({ ...action, show })} />
          <Pick ariaLabel="Component" value={action.component} choices={names.all} onChange={(component) => onChange({ ...action, component })} />
        </>
      );
    case "touch":
      return (
        <>
          <span>Touch on</span>
          <Pick ariaLabel="Component" value={action.component} choices={names.touchable} onChange={(component) => onChange({ ...action, component })} />
          <Either ariaLabel="Touch on or off" value={action.enable} on="On" off="Off" onChange={(enable) => onChange({ ...action, enable })} />
        </>
      );
    case "click":
      return (
        <>
          <span>As if</span>
          <Pick ariaLabel="Component" value={action.component} choices={names.touchable} onChange={(component) => onChange({ ...action, component })} />
          <span>was</span>
          <Either ariaLabel="Pressed or released" value={action.press} on="pressed" off="released" onChange={(press) => onChange({ ...action, press })} />
        </>
      );
    case "run":
      return (
        <>
          <Either ariaLabel="Start or stop" value={action.start} on="Start" off="Stop" onChange={(start) => onChange({ ...action, start })} />
          <Pick ariaLabel="Timer" value={action.component} choices={names.timers} onChange={(component) => onChange({ ...action, component })} />
        </>
      );
    case "call":
      return (
        <>
          <span>Run macro</span>
          <Pick ariaLabel="Macro" value={action.macro} choices={names.macros} onChange={(macro) => onChange({ kind: "call", macro })} />
        </>
      );
    case "send":
      return (
        <>
          <Pick
            ariaLabel="How to send"
            mono={false}
            value={action.with}
            choices={[
              { value: "printh", label: "Bytes", help: "printh" },
              { value: "prints", label: "A value or text", help: "prints" },
              { value: "sendme", label: "Which page this is", help: "sendme" },
              ...(action.with === "print" || action.with === "get" ? [{ value: action.with, label: action.with }] : []),
            ]}
            onChange={(how) => {
              if (how === action.with) return;
              onChange(
                how === "sendme"
                  ? { kind: "send", with: "sendme", data: "" }
                  : how === "printh"
                    ? { kind: "send", with: "printh", data: "00" }
                    : { kind: "send", with: "prints", data: '"",0' }
              );
            }}
          />
          {action.with !== "sendme" && (
            <ValueField
              ariaLabel="What to send"
              placeholder={action.with === "printh" ? "65 01 ff" : "t0.txt,0"}
              value={action.data}
              onCommit={(data) => {
                // printh takes pairs of hex digits and nothing else.
                if (action.with === "printh" && !/^[0-9a-fA-F]{2}( [0-9a-fA-F]{2})*$/.test(data)) return;
                onChange({ ...action, data });
              }}
            />
          )}
        </>
      );
    case "set": {
      const { owner, attribute } = splitTarget(action.target);
      const component = names.components.find((c) => objName(c) === owner);
      const attributes = settableOf(component);
      return (
        <>
          <span>Set</span>
          <Pick
            ariaLabel="Component"
            value={owner}
            choices={names.all.filter((c) => settableOf(names.components.find((x) => objName(x) === c.value)).length > 0)}
            onChange={(next) => {
              const to = names.components.find((c) => objName(c) === next);
              const keep = attribute !== null && settableOf(to).includes(attribute) ? attribute : settableOf(to)[0];
              if (!to || !keep) return;
              onChange({ kind: "set", target: `${next}.${keep}`, operator: "=", value: keep === attribute ? action.value : currentValue(to, keep) });
            }}
          />
          {attribute !== null && (
            <Pick
              ariaLabel="Attribute"
              mono={false}
              value={attribute}
              choices={(attributes.includes(attribute) ? attributes : [attribute, ...attributes]).map((name) => ({
                value: name,
                label: attributeWord(name),
                help: name,
              }))}
              onChange={(next) =>
                onChange({ kind: "set", target: `${owner}.${next}`, operator: "=", value: component ? currentValue(component, next) : "0" })
              }
            />
          )}
          {action.operator !== "++" && action.operator !== "--" && (
            <>
              <span>{action.operator === "=" ? "to" : action.operator}</span>
              <ValueField ariaLabel="Value" value={action.value} onCommit={(value) => onChange({ ...action, value })} />
            </>
          )}
        </>
      );
    }
  }
};

// ---- rows -------------------------------------------------------------------------------

const rowClass = "group relative flex items-start gap-2 rounded-md px-1.5 py-[5px] text-[13px] leading-[18px] text-slate-300";
const rowButton =
  "inline-flex size-[18px] shrink-0 items-center justify-center rounded text-slate-500 opacity-0 outline-none transition-opacity hover:bg-slate-700 hover:text-slate-100 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-sky-500 group-hover:opacity-100";

const ActionRow = ({
  item,
  doc,
  pageIndex,
  self,
  editing,
  readOnly,
  onEdit,
  onChange,
  onRemove,
  onOpenCode,
}: {
  item: ActionItem;
  doc: CodeDoc;
  pageIndex: number | null;
  self?: string;
  editing: boolean;
  readOnly: boolean;
  onEdit: (open: boolean) => void;
  onChange: (action: Action) => void;
  onRemove: () => void;
  onOpenCode?: () => void;
}) => {
  const context: WordContext = { doc, pageIndex, self };
  const Icon = actionIcon(item.action, doc);
  const locked = readOnly || item.generated !== null;
  const note = standingNote(item);
  return (
    <li
      data-action-row={item.line}
      data-action-kind={item.action.kind}
      className={cn(rowClass, editing ? "bg-slate-800/70" : "hover:bg-slate-800/40")}
    >
      <Icon className={cn("mt-[2px] size-3.5 shrink-0", item.action.kind === "page" ? "text-sky-400" : item.action.kind === "send" ? "text-emerald-400" : "text-slate-400")} />
      <div className="min-w-0 flex-1">
        {editing && !locked ? (
          <div data-action-editor className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
            <ActionEditor action={item.action} doc={doc} pageIndex={pageIndex} onChange={onChange} />
          </div>
        ) : (
          <button
            type="button"
            disabled={locked}
            title={locked ? undefined : "Change"}
            className="block w-full rounded text-left outline-none focus-visible:ring-1 focus-visible:ring-sky-500 enabled:cursor-pointer"
            onClick={() => onEdit(true)}
          >
            <PhraseText phrase={describeAction(item.action, context)} />
            <ConditionChip condition={item.condition} />
            {item.generated === null && <WithinChip within={item.within} />}
          </button>
        )}
        {editing && !locked && item.condition !== null && (
          <div className="mt-1">
            <ConditionChip condition={item.condition} />
          </div>
        )}
        {item.generated !== null && (
          <span className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
            <Lock className="size-3" /> written by the block {item.generated}
          </span>
        )}
      </div>
      {note && (
        <Hint content={note}>
          <TriangleAlert data-after-page className="mt-[2px] size-3.5 shrink-0 text-amber-400" />
        </Hint>
      )}
      {editing && !locked ? (
        <button type="button" aria-label="Done" title="Done" className={cn(rowButton, "opacity-100")} onClick={() => onEdit(false)}>
          <Check className="size-3.5" />
        </button>
      ) : (
        onOpenCode && (
          <button type="button" aria-label="Show in the code" title="Show in the code" className={rowButton} onClick={onOpenCode}>
            <Braces className="size-3" />
          </button>
        )
      )}
      {!locked && (
        <button type="button" data-action-remove aria-label="Remove" title="Remove this line" className={rowButton} onClick={onRemove}>
          <X className="size-3.5" />
        </button>
      )}
    </li>
  );
};

const CodeRow = ({ item, onOpenCode }: { item: CodeItem; onOpenCode?: () => void }) => (
  <li data-code-row={item.line} className={cn(rowClass, onOpenCode && "hover:bg-slate-800/40")}>
    <Braces className="mt-[2px] size-3.5 shrink-0 text-slate-500" />
    <button
      type="button"
      disabled={!onOpenCode}
      title={onOpenCode ? "Open in the code" : undefined}
      className="block min-w-0 flex-1 rounded text-left outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
      onClick={onOpenCode}
    >
      <span className="text-slate-400">
        {item.generated !== null ? `Code of the block ${item.generated}` : "Custom code"}
        <span className="text-slate-500">
          {" · "}
          {item.statements} {item.statements === 1 ? "line" : "lines"}
        </span>
      </span>
      <ConditionChip condition={item.condition} />
      {item.generated === null && <WithinChip within={item.within} />}
      <span className="block truncate font-mono text-[11px] text-slate-500">
        {item.preview}
        {item.statements > 1 ? " …" : ""}
      </span>
    </button>
  </li>
);

/** The "+ Action" menu. `children` is the button. */
export const AddActionMenu = ({
  doc,
  pageIndex,
  self,
  children,
  onAdd,
}: {
  doc: CodeDoc;
  pageIndex: number | null;
  self?: string;
  children: React.ReactElement;
  onAdd: (action: Action) => void;
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="min-w-64" data-add-action-menu>
      {ACTION_CHOICES.map((choice) => {
        const action = choice.make ?? defaultAction(choice.kind, doc, pageIndex, self);
        const Icon = ICONS[choice.kind];
        return (
          <DropdownMenuItem key={choice.id ?? choice.kind} data-add-action={choice.id ?? choice.kind} disabled={action === null} onSelect={() => action && onAdd(action)}>
            <Icon />
            <span className="flex-1">{choice.label}</span>
            <span className="font-mono text-[11px] text-slate-500">{choice.help}</span>
          </DropdownMenuItem>
        );
      })}
    </DropdownMenuContent>
  </DropdownMenu>
);

/**
 * The actions of one block of code. Rows are in code order; custom code
 * shows as a row that leads to the code box.
 */
export const ActionList = ({
  code,
  doc,
  pageIndex,
  self,
  onChange,
  onOpenCode,
  facts,
  editing: editingProp,
  onEditing,
  readOnly = false,
  empty,
  className,
}: ActionListProps) => {
  const model = React.useMemo(() => readEvent(code), [code]);
  const [ownEditing, setOwnEditing] = React.useState<number | null>(null);
  const editing = editingProp !== undefined ? editingProp : ownEditing;
  const setEditing = (line: number | null) => {
    setOwnEditing(line);
    onEditing?.(line);
  };
  const add = (action: Action) => {
    const inserted = insertAction(code, action);
    onChange(inserted.code);
    setEditing(inserted.line);
  };
  const row = (item: EventItem) =>
    item.kind === "action" ? (
      <ActionRow
        key={`a${item.line}`}
        item={item}
        doc={doc}
        pageIndex={pageIndex}
        self={self}
        editing={editing === item.line}
        readOnly={readOnly}
        onEdit={(open) => setEditing(open ? item.line : null)}
        onChange={(action) => onChange(replaceAction(code, item.line, action))}
        onRemove={() => {
          setEditing(null);
          onChange(removeAction(code, item.line));
        }}
        onOpenCode={onOpenCode && (() => onOpenCode(item.line + 1))}
      />
    ) : (
      <CodeRow key={`c${item.line}`} item={item} onOpenCode={onOpenCode && (() => onOpenCode(item.line + 1))} />
    );
  return (
    <div data-action-list className={cn("flex flex-col", className)}>
      {(facts || model.items.length > 0) && (
        <ul className="flex flex-col">
          {facts}
          {model.items.map(row)}
        </ul>
      )}
      {!facts && model.items.length === 0 && empty}
      {!readOnly && (
        <div className="mt-0.5 flex items-center">
          <AddActionMenu doc={doc} pageIndex={pageIndex} self={self} onAdd={add}>
            <button type="button" data-action="add-action" className={addActionButtonClass}>
              <Plus /> Add action
            </button>
          </AddActionMenu>
        </div>
      )}
    </div>
  );
};

/** A row for something a component does by an attribute, not by code. */
export const FactRow = ({
  icon: Icon,
  tone = "plain",
  children,
  after,
}: {
  icon: LucideIcon;
  tone?: "plain" | "firmware";
  children: React.ReactNode;
  after?: React.ReactNode;
}) => (
  <li data-fact-row className={rowClass}>
    <Icon className={cn("mt-[2px] size-3.5 shrink-0", tone === "firmware" ? "text-emerald-400" : "text-slate-400")} />
    <div className="min-w-0 flex-1">{children}</div>
    {after}
  </li>
);
