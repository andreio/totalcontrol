// The events of a component: when each one runs, and what it does. Each event
// reads as a list of actions ("Go to page settings", "Hide b0", "Tell the
// firmware (touch id 14)") that can be added to, changed and removed; the
// code behind them is one click away and stays the truth (actions/README.md).

import React from "react";
import { ChevronRight, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { EventCode } from "../api";
import { insertAction, keyboardOf, readEvent, RELEASE, SENDKEY_BIT, sendKeyWith } from "../actions";
import { ActionList, AddActionMenu } from "../actions/ActionList";
import { KeyboardRow, ReportRow } from "../actions/TouchFacts";
import type { CodeContext } from "../code/context";
import { objName } from "../code/context";
import { CodeEditor, CodeEditorHandle } from "../codeEditor";
import { knowledgeWords, touchKnowledge } from "../flow/firmwareFacts";
import { useFirmware } from "../flow/useFirmware";
import { eventInfo } from "./schema";
import { useRemembered } from "./hooks";
import { Hint } from "./ui";

type Props = {
  events: EventCode[];
  macroNames: ReadonlySet<string>;
  /** What the code editor may know of the project, for completion and checks. */
  codeContext?: CodeContext;
  /** The component's `sendkey`, when it has one: bit 1 release, bit 2 press. */
  sendKey?: number;
  /** Events that are always shown open (a timer's only event). */
  alwaysOpen?: boolean;
  onEventChange: (section: string, code: string) => void;
  onEditEnd: () => void;
  /** Something to put under an event's code box: the tools that act on that code. */
  renderTools?: (section: string, selectedLines: () => LineSelection) => React.ReactNode;
  /** An event to open and a line of it to show and put the cursor on. */
  reveal?: EventReveal | null;
  /** Called when `reveal` has been shown, so that it is not shown again. */
  onRevealed?: () => void;
  /**
   * Change attributes of the component the events belong to. With it, "Tell
   * the firmware" can be turned off from its row (it is the component's
   * `sendkey`); without it the row only says so.
   */
  onAttributeChange?: (values: Record<string, number>) => void;
};

export type EventReveal = { section: string; line: number; from?: number; to?: number };
type LineSelection = { fromLine: number; toLine: number } | null;
type Mode = "actions" | "code";

/** Events longer than this open as code: a list that long is no easier to read. */
const LIST_LIMIT = 12;

/** The code box of one open event, with the tools under it. */
const EventCodeBox = ({
  section,
  code,
  ariaLabel,
  autoFocus,
  macroNames,
  codeContext,
  reveal,
  onRevealed,
  renderTools,
  onChange,
  onBlur,
}: {
  section: string;
  code: string;
  ariaLabel: string;
  autoFocus: boolean;
  macroNames: ReadonlySet<string>;
  codeContext?: CodeContext;
  reveal: EventReveal | null;
  onRevealed?: () => void;
  renderTools?: Props["renderTools"];
  onChange: (code: string) => void;
  onBlur: () => void;
}) => {
  const codeRef = React.useRef<CodeEditorHandle>(null);
  const boxRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!reveal) return;
    boxRef.current?.scrollIntoView({ block: "nearest" });
    if (reveal.line > 0) codeRef.current?.reveal(reveal.line, reveal.from, reveal.to);
    onRevealed?.();
    // Only a new `reveal` asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);
  return (
    <div ref={boxRef} className="flex flex-col gap-1.5 px-2 pb-2">
      <CodeEditor
        ref={codeRef}
        className="w-full"
        rows={3}
        code={code}
        macroNames={macroNames}
        context={codeContext}
        ariaLabel={ariaLabel}
        autoFocus={autoFocus}
        maxRows={18}
        onChange={onChange}
        onBlur={onBlur}
      />
      {renderTools?.(section, () => codeRef.current?.selectedLines() ?? null)}
    </div>
  );
};

const lineCount = (code: string) => code.split("\n").filter((line) => line.trim() !== "").length;

/** Actions | Code, for one event. */
const ModeSwitch = ({ mode, lines, onChange }: { mode: Mode; lines: number; onChange: (mode: Mode) => void }) => (
  <span role="radiogroup" aria-label="Show as" className="flex h-[22px] shrink-0 rounded-md border border-slate-700 bg-slate-950 p-px">
    {(["actions", "code"] as const).map((option) => (
      <button
        key={option}
        type="button"
        role="radio"
        aria-checked={mode === option}
        data-event-mode={option}
        className={cn(
          "rounded px-1.5 text-[11px] leading-none outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
          mode === option ? "bg-slate-700 text-slate-50" : "text-slate-400 hover:text-slate-200"
        )}
        onClick={() => onChange(option)}
      >
        {option === "actions" ? "Actions" : `Code${lines > 0 ? ` · ${lines}` : ""}`}
      </button>
    ))}
  </span>
);

/**
 * Actions or Code, as chosen for one event of one component ("page.component/section").
 * Kept while the pane is open and not beyond: a choice made for one button's
 * release event says nothing about the next button's, and an event of more
 * than a dozen lines opens as code by itself.
 */
const MODES = new Map<string, Mode>();

const headerButton =
  "flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs text-sky-400 outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500";

export const EventList = ({
  events,
  macroNames,
  codeContext,
  sendKey,
  alwaysOpen,
  onEventChange,
  onEditEnd,
  renderTools,
  reveal,
  onRevealed,
  onAttributeChange,
}: Props) => {
  // Open or closed by the user, per kind of event; until then, events with
  // code are open and empty ones are a single line.
  const [choices, setChoices] = useRemembered<Record<string, boolean>>("eventsOpen", {});
  // Shown as a list of actions or as code: chosen per event of one component (see `MODES`).
  const [, redraw] = React.useReducer((count: number) => count + 1, 0);
  const [justAdded, setJustAdded] = React.useState<string | null>(null);
  // A line of an event's code asked for from its action list.
  const [ownReveal, setOwnReveal] = React.useState<EventReveal | null>(null);
  // The event that shows its code because a line of it was asked for; it
  // stays that way until the user chooses otherwise.
  const [codeShown, setCodeShown] = React.useState<string | null>(null);
  // The action row whose editor is open, so that a new action can be set up at once.
  const [editingRow, setEditingRow] = React.useState<{ section: string; line: number } | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const { info: firmware } = useFirmware();

  // The component these events belong to, found in the document by identity.
  const doc = codeContext?.doc;
  const pageIndex = codeContext?.pageIndex ?? null;
  const ownerIndex = doc && pageIndex !== null ? (doc.pages[pageIndex]?.components.findIndex((c) => c.events === events) ?? -1) : -1;
  const owner = ownerIndex >= 0 && doc && pageIndex !== null ? doc.pages[pageIndex].components[ownerIndex] : undefined;
  const self = owner && ownerIndex > 0 ? objName(owner) : undefined;
  const keyboard = owner && ownerIndex > 0 ? keyboardOf(owner) : null;
  const knowledge = owner && pageIndex !== null ? touchKnowledge(firmware, pageIndex, ownerIndex) : null;

  const modeKey = (section: string) => `${doc && pageIndex !== null ? (doc.pages[pageIndex]?.name ?? "") : ""}.${ownerIndex === 0 ? "" : (self ?? "?")}/${section}`;

  const shownReveal = reveal ?? ownReveal;

  // Asked to show a line: open that event first; its code box does the rest.
  React.useEffect(() => {
    if (!reveal) return;
    const event = events.find((e) => e.section === reveal.section);
    if (!event) {
      onRevealed?.();
      return;
    }
    setCodeShown(reveal.section);
    if (event.code.trim() === "") setJustAdded(reveal.section);
    else setChoices((previous) => (previous[reveal.section] === false ? { ...previous, [reveal.section]: true } : previous));
    // Only a new `reveal` asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);

  // An event opened with "Add code" closes again if it is left empty, but
  // only once focus has really left it: the code box swaps its lightweight
  // view for the full editor on focus, and that swap blurs for an instant.
  const closeIfLeft = (section: string) => {
    window.setTimeout(() => {
      const box = rootRef.current?.querySelector(`[data-event-section="${section}"]`);
      if (box && box.contains(document.activeElement)) return;
      setJustAdded((current) => (current === section ? null : current));
    }, 200);
  };

  return (
    <div ref={rootRef} className="flex flex-col gap-1.5">
      {events.map((event) => {
        const info = eventInfo(event.section, event.label);
        const empty = event.code.trim() === "";
        const reporting =
          info.sendKeyBit !== undefined && sendKey !== undefined && (sendKey & info.sendKeyBit) !== 0;
        const canList = doc !== undefined;
        const opensKeyboard = keyboard !== null && event.section === RELEASE;
        // What the touch does without code (it is reported, it opens a keyboard)
        // is an action like any other: an event with only that is not empty.
        const hasContent = !empty || (canList && ((reporting && ownerIndex > 0) || opensKeyboard));
        const open =
          alwaysOpen || justAdded === event.section || (hasContent && (choices[event.section] ?? true));
        const lines = lineCount(event.code);
        const model = readEvent(event.code);
        // "Add code" and a line asked for always show the code.
        const mode: Mode =
          justAdded === event.section || shownReveal?.section === event.section || codeShown === event.section
            ? "code"
            : (MODES.get(modeKey(event.section)) ?? (model.items.length > LIST_LIMIT ? "code" : "actions"));
        const setMode = (next: Mode) => {
          setOwnReveal(null);
          setCodeShown(null);
          // Leaving the code box of an event opened with "Add code": with code in
          // it the event now stays open by itself; still empty, it closes again.
          setJustAdded((current) => (current === event.section && (!empty || next === "actions") ? null : current));
          MODES.set(modeKey(event.section), next);
          redraw();
        };
        const facts =
          (reporting && ownerIndex > 0) || opensKeyboard ? (
            <>
              {reporting && ownerIndex > 0 && (
                <ReportRow
                  id={ownerIndex}
                  name={knowledge?.kind === "named" ? knowledge.touch.name : undefined}
                  note={knowledgeWords(knowledge) ?? (onAttributeChange ? null : "The display reports it by itself, without code. Change it under Touch, “Report touches”.")}
                  onStop={
                    onAttributeChange && sendKey !== undefined && SENDKEY_BIT[event.section] !== undefined
                      ? () => onAttributeChange({ sendkey: sendKeyWith(sendKey, event.section, false) })
                      : undefined
                  }
                />
              )}
              {opensKeyboard && <KeyboardRow page={keyboard.page} number={keyboard.number} />}
            </>
          ) : undefined;
        const addAction =
          canList && doc ? (
            <AddActionMenu
              doc={doc}
              pageIndex={pageIndex}
              self={self}
              onAdd={(action) => {
                const inserted = insertAction(event.code, action);
                setJustAdded(null);
                setCodeShown(null);
                if (MODES.get(modeKey(event.section)) === "code") MODES.set(modeKey(event.section), "actions");
                setChoices((previous) => (previous[event.section] === false ? { ...previous, [event.section]: true } : previous));
                setEditingRow({ section: event.section, line: inserted.line });
                onEventChange(event.section, inserted.code);
                onEditEnd();
              }}
            >
              <button type="button" data-action="add-action" className={headerButton}>
                <Plus className="h-3.5 w-3.5" />
                Action
              </button>
            </AddActionMenu>
          ) : null;
        return (
          <section
            key={event.section}
            data-event-section={event.section}
            data-event-mode={open ? mode : undefined}
            className={cn("rounded-md border", open ? "border-slate-700 bg-slate-950/40" : "border-slate-800")}
          >
            <div className="flex h-8 items-center gap-1 pl-1 pr-1.5">
              <Hint
                content={
                  <>
                    <span className="text-slate-100">{info.nextionName}</span>
                    <br />
                    {info.help}
                  </>
                }
              >
                <button
                  type="button"
                  aria-expanded={open}
                  disabled={alwaysOpen || !hasContent}
                  className="flex min-w-0 flex-1 items-center gap-1 rounded py-1 text-left text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-sky-500 disabled:cursor-default"
                  onClick={() => {
                    setJustAdded(null);
                    setChoices((previous) => ({ ...previous, [event.section]: !open }));
                  }}
                >
                  <ChevronRight
                    className={cn(
                      "h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform",
                      open && "rotate-90",
                      (alwaysOpen || !hasContent) && "invisible"
                    )}
                  />
                  <span className={cn("truncate", !hasContent && !open ? "text-slate-400" : "text-slate-100")}>
                    {info.label}
                  </span>
                </button>
              </Hint>
              {!hasContent && !open ? (
                <>
                  {addAction}
                  <button type="button" data-action="add-code" className={headerButton} onClick={() => setJustAdded(event.section)}>
                    <Plus className="h-3.5 w-3.5" />
                    Add code
                  </button>
                </>
              ) : open && canList ? (
                <ModeSwitch mode={mode} lines={lines} onChange={setMode} />
              ) : (
                <span className="shrink-0 pr-0.5 text-[11px] tabular-nums text-slate-500">
                  {lines === 0 ? (hasContent ? "no code" : "empty") : `${lines} ${lines === 1 ? "line" : "lines"}`}
                </span>
              )}
            </div>
            {/* What the touch does without code shows even while the event is closed. */}
            {facts && !(open && mode === "actions" && canList) && <ul className="flex flex-col px-1 pb-1">{facts}</ul>}
            {open &&
              (mode === "actions" && canList && doc ? (
                <div className="flex flex-col gap-1.5 px-1 pb-1.5">
                  <ActionList
                    code={event.code}
                    doc={doc}
                    pageIndex={pageIndex}
                    self={self}
                    facts={facts}
                    editing={editingRow?.section === event.section ? editingRow.line : null}
                    onEditing={(line) => setEditingRow(line === null ? null : { section: event.section, line })}
                    onChange={(code) => {
                      onEventChange(event.section, code);
                      onEditEnd();
                    }}
                    onOpenCode={(line) => {
                      setCodeShown(event.section);
                      setOwnReveal({ section: event.section, line });
                    }}
                  />
                  {renderTools && <div className="px-1 empty:hidden">{renderTools(event.section, () => null)}</div>}
                </div>
              ) : (
                <EventCodeBox
                  section={event.section}
                  code={event.code}
                  ariaLabel={info.nextionName}
                  autoFocus={justAdded === event.section}
                  macroNames={macroNames}
                  codeContext={codeContext}
                  reveal={shownReveal?.section === event.section ? shownReveal : null}
                  onRevealed={reveal ? onRevealed : () => setOwnReveal(null)}
                  renderTools={renderTools}
                  onChange={(code) => onEventChange(event.section, code)}
                  onBlur={() => {
                    onEditEnd();
                    closeIfLeft(event.section);
                  }}
                />
              ))}
          </section>
        );
      })}
    </div>
  );
};
