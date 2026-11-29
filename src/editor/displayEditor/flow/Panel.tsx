// The side of the flow view that answers "what happens when I touch this?"
// in words, for whatever is picked on the map: a control, a page, a link or
// the firmware. With nothing picked it says what is wrong with the flow.

import React from "react";
import { ArrowRight, Braces, CircleCheck, Cpu, Info, PanelTop, Radio, SquareArrowOutUpRight, Trash2, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DisplayProject } from "../api";
import { CodePlace, EventPlace, placeTitle } from "../code/context";
import { Btn, Heading } from "../code/ui";
import type { Doc } from "../document";
import { typeInfo } from "../inspector/componentTypes";
import { eventInfo } from "../inspector/schema";
import { TypeIcon } from "../shell/typeIcon";
import {
  applyCode,
  canSwipe,
  describeAction,
  dropAction,
  keyboardOf,
  linkToPage,
  NO_SWIPE,
  PRESS,
  readEvent,
  RELEASE,
  SENDKEY_BIT,
  sendKeyWith,
  setAttributes,
  statementFor,
  SWIPES,
} from "../actions";
import { ActionList, ConditionChip, PhraseText } from "../actions/ActionList";
import { KeyboardRow, ReportRow } from "../actions/TouchFacts";
import type { FirmwareInfo } from "../api";
import { knowledgeWords, touchKnowledge } from "./firmwareFacts";
import { Control, eventWords, FIRMWARE, FlowGraph, FlowLink, FlowProblem, isFreeSlot, nodeName, pageNode, pageOfNode, shortRoot } from "./graph";

export type Selection =
  | { kind: "page"; page: number }
  | { kind: "control"; page: number; component: number }
  | { kind: "link"; id: string }
  | { kind: "firmware"; touch?: number }
  | null;

type Props = {
  project: DisplayProject;
  doc: Doc;
  graph: FlowGraph;
  firmwareInfo: FirmwareInfo | null;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  /** Take a changed document as one undo step, with a line on what was done. */
  onApply: (doc: Doc, done: string) => void;
  onShowPage: (pageIndex: number) => void;
  onShowComponent: (pageIndex: number, index: number) => void;
  onJump: (place: CodePlace, line: number, from?: number, to?: number) => void;
};

const mono = "font-mono text-[12px]";
const linkButton = "rounded text-left outline-none hover:text-sky-300 focus-visible:ring-1 focus-visible:ring-sky-500";

const Title = ({
  icon,
  eyebrow,
  title,
  children,
}: {
  icon: React.ReactNode;
  eyebrow: React.ReactNode;
  title: React.ReactNode;
  children?: React.ReactNode;
}) => (
  <header className="border-b border-slate-800 px-3.5 pb-3 pt-3">
    <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
      {icon}
      <span className="truncate">{eyebrow}</span>
    </p>
    <h2 data-panel-title className="mt-1 truncate text-[15px] font-semibold text-slate-50">
      {title}
    </h2>
    {children && <div className="mt-2.5 flex flex-wrap gap-1.5">{children}</div>}
  </header>
);

const Block = ({ title, aside, children }: { title: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }) => (
  <section className="border-b border-slate-800/70 px-3.5 py-3 last:border-b-0">
    <div className="mb-1.5 flex items-center gap-2">
      <Heading className="min-w-0 flex-1 truncate">{title}</Heading>
      {aside}
    </div>
    {children}
  </section>
);

const quietButton =
  "inline-flex h-5 shrink-0 items-center gap-1 rounded px-1 text-[11px] text-slate-500 outline-none hover:bg-slate-800 hover:text-slate-200 focus-visible:ring-1 focus-visible:ring-sky-500 [&_svg]:size-3";

/** A link in one line: where it comes from, when, where it goes. */
const LinkLine = ({
  link,
  doc,
  graph,
  side,
  onSelect,
}: {
  link: FlowLink;
  doc: Doc;
  graph: FlowGraph;
  /** Which end to name: the other one is the page being looked at. */
  side: "from" | "to" | "both";
  onSelect: (selection: Selection) => void;
}) => {
  const source = link.source && link.source.component > 0 ? graph.controls[link.source.page]?.[link.source.component] : undefined;
  const firmware = link.kind === "report" || link.kind === "firmware";
  return (
    <li>
      <button
        type="button"
        data-panel-link={link.id}
        className={cn("flex w-full items-baseline gap-1.5 py-[3px] text-[13px] text-slate-300", linkButton)}
        onClick={() => onSelect({ kind: "link", id: link.id })}
      >
        <span className={cn("mt-1 size-1.5 shrink-0 self-start rounded-full", firmware ? "bg-emerald-400" : "bg-sky-400", link.conditional && "opacity-50")} />
        <span className="min-w-0 flex-1">
          {side !== "to" && <span className={cn(mono, "text-slate-50")}>{nodeName(doc, graph, link.from)}</span>}
          {side === "both" && <span className="text-slate-500"> → </span>}
          {side !== "from" && <span className={cn(mono, "text-slate-50")}>{nodeName(doc, graph, link.to)}</span>}
          <span className="text-slate-500">
            {" · "}
            {source ? (
              <>
                <span className={mono}>{source.name}</span> {link.label}
              </>
            ) : link.kind === "page" || link.kind === "return" ? (
              `the page, ${link.label}`
            ) : (
              link.label
            )}
            {link.via ? `, through macro ${link.via}` : ""}
          </span>
          {link.conditional && link.kind !== "firmware" && <ConditionChip condition={link.condition ?? "sometimes"} />}
        </span>
      </button>
    </li>
  );
};

const ProblemList = ({ problems, onPick }: { problems: FlowProblem[]; onPick: (problem: FlowProblem) => void }) => (
  <ul className="flex flex-col gap-1">
    {problems.map((problem, index) => (
      <li key={index}>
        <button
          type="button"
          data-flow-problem={problem.kind}
          data-severity={problem.severity}
          className="flex w-full items-start gap-2 rounded-md px-1.5 py-1.5 text-left outline-none hover:bg-slate-800/60 focus-visible:ring-1 focus-visible:ring-sky-500"
          onClick={() => onPick(problem)}
        >
          {problem.severity === "warn" ? (
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-400" />
          ) : (
            <Info className="mt-0.5 size-3.5 shrink-0 text-slate-500" />
          )}
          <span className="min-w-0">
            <span className="block text-[13px] leading-snug text-slate-200">{problem.text}</span>
            {problem.detail && <span className="mt-0.5 block text-xs leading-snug text-slate-500">{problem.detail}</span>}
          </span>
        </button>
      </li>
    ))}
  </ul>
);

const pickProblem = (problem: FlowProblem, onSelect: (selection: Selection) => void) => {
  if (problem.control) onSelect({ kind: "control", ...problem.control });
  else if (problem.link) onSelect({ kind: "link", id: problem.link });
  else if (problem.node === FIRMWARE) onSelect({ kind: "firmware" });
  else if (problem.node && pageOfNode(problem.node) !== null) onSelect({ kind: "page", page: pageOfNode(problem.node)! });
};

/** A plain drop-down of pages, with "nowhere" first when that is a choice. */
const PagePick = ({
  doc,
  value,
  none,
  exclude,
  ariaLabel,
  onChange,
}: {
  doc: Doc;
  /** A page index; -1 for none. */
  value: number;
  none?: string;
  exclude?: number;
  ariaLabel: string;
  onChange: (page: number) => void;
}) => (
  <select
    aria-label={ariaLabel}
    className="h-7 min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-950 px-1.5 font-mono text-xs text-slate-100 outline-none hover:border-slate-600 focus:border-sky-500"
    value={value}
    onChange={(event) => onChange(Number(event.target.value))}
  >
    {none !== undefined && <option value={-1}>{none}</option>}
    {value >= doc.pages.length && <option value={value}>page {value} (missing)</option>}
    {doc.pages.map((page, index) => (index === exclude ? null : <option key={index} value={index}>{page.name}</option>))}
  </select>
);

// ---- a control ----------------------------------------------------------------------------

const ControlPanel = ({ doc, graph, firmwareInfo, page, component, onSelect, onApply, onShowComponent, onJump }: Props & { page: number; component: number }) => {
  const control = graph.controls[page]?.[component];
  const item = doc.pages[page]?.components[component];
  const [editing, setEditing] = React.useState<{ section: string; line: number } | null>(null);
  if (!control || !item) return null;
  const type = typeInfo(item.type, item.typeName);
  const sendkey = item.attributes.find((a) => a.name === "sendkey");
  const keyboard = keyboardOf(item);
  const knowledge = touchKnowledge(firmwareInfo, page, component);
  const shown = item.events.filter((event) => event.section === PRESS || event.section === RELEASE || event.code.trim() !== "");
  const links = control.links.map((id) => graph.links.find((l) => l.id === id)!).filter(Boolean);
  const goesTo = (() => {
    const release = item.events.find((e) => e.section === RELEASE);
    if (!release) return -1;
    const leave = readEvent(release.code).items.find((i) => i.kind === "action" && i.action.kind === "page" && !i.conditional);
    const link = leave && links.find((l) => l.place?.section === RELEASE && l.line === leave.line);
    return link ? (pageOfNode(link.to) ?? -1) : -1;
  })();
  const nothing = links.length === 0 && !control.reports.press && !control.reports.release && !keyboard && item.events.every((e) => e.code.trim() === "");

  return (
    <>
      <Title
        icon={<TypeIcon type={item.type} className="size-3.5" />}
        eyebrow={
          <>
            {type.label} on <span className="font-mono">{doc.pages[page].name}</span> · id {component}
          </>
        }
        title={<span className="font-mono">{control.name}</span>}
      >
        <Btn data-action="open-in-page" onClick={() => onShowComponent(page, component)}>
          <SquareArrowOutUpRight /> Open in the page
        </Btn>
        <Btn tone="quiet" onClick={() => onSelect({ kind: "page", page })}>
          <PanelTop /> Its page
        </Btn>
      </Title>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {nothing && (
          <p data-panel-nothing className="border-b border-slate-800/70 px-3.5 py-3 text-[13px] leading-relaxed text-slate-400">
            Touching it does nothing yet. Drag it onto a page to make it go there, or add an action below.
          </p>
        )}
        {shown.map((event) => {
          const place: EventPlace = { kind: "event", page, component, section: event.section };
          const info = eventInfo(event.section, event.label);
          const bit = SENDKEY_BIT[event.section];
          const reporting = bit !== undefined && sendkey?.kind === "int" && (sendkey.value & bit) !== 0;
          const canReport = bit !== undefined && sendkey?.kind === "int";
          const setReport = (on: boolean) =>
            sendkey?.kind === "int" &&
            onApply(
              setAttributes(doc, page, component, { sendkey: sendKeyWith(sendkey.value, event.section, on) }),
              on ? `${control.name} now reports its ${event.section === PRESS ? "press" : "release"} to the firmware.` : `${control.name} no longer reports its ${event.section === PRESS ? "press" : "release"}.`
            );
          const facts =
            reporting || (keyboard && event.section === RELEASE) ? (
              <>
                {reporting && (
                  <ReportRow
                    id={component}
                    name={knowledge?.kind === "named" ? knowledge.touch.name : undefined}
                    note={knowledgeWords(knowledge)}
                    onStop={() => setReport(false)}
                  />
                )}
                {keyboard && event.section === RELEASE && <KeyboardRow page={keyboard.page} number={keyboard.number} />}
              </>
            ) : undefined;
          return (
            <Block
              key={event.section}
              title={info.label}
              aside={
                <>
                  {canReport && !reporting && (
                    <button type="button" data-action="report" className={quietButton} title="Report this touch to the firmware, without code" onClick={() => setReport(true)}>
                      <Radio /> Tell the firmware
                    </button>
                  )}
                  <button type="button" data-action="open-code" className={quietButton} title="Open the code" onClick={() => onJump(place, 1)}>
                    <Braces /> Code
                  </button>
                </>
              }
            >
              <div data-panel-event={event.section}>
                <ActionList
                  code={event.code}
                  doc={doc}
                  pageIndex={page}
                  self={control.name}
                  facts={facts}
                  editing={editing?.section === event.section ? editing.line : null}
                  onEditing={(line) => setEditing(line === null ? null : { section: event.section, line })}
                  onChange={(code) => onApply(applyCode(doc, place, code), `Changed ${placeTitle(doc, place)}.`)}
                  onOpenCode={(line) => onJump(place, line)}
                  empty={<p className="px-1.5 py-1 text-xs text-slate-500">Nothing.</p>}
                />
              </div>
            </Block>
          );
        })}

        {control.linkable && doc.pages.length > 1 && (
          <Block title="Go to a page when released">
            <div className="flex items-center gap-2">
              <ArrowRight className="size-3.5 shrink-0 text-sky-400" />
              <PagePick
                doc={doc}
                ariaLabel="Go to a page when released"
                value={goesTo}
                none="stay on this page"
                onChange={(target) => {
                  if (target < 0) {
                    const release = item.events.find((e) => e.section === RELEASE)!;
                    const leave = readEvent(release.code).items.find((i) => i.kind === "action" && i.action.kind === "page" && !i.conditional);
                    if (leave) {
                      onApply(
                        dropAction(doc, { kind: "event", page, component, section: RELEASE }, leave.line),
                        `${control.name} no longer changes the page.`
                      );
                    }
                    return;
                  }
                  const linked = linkToPage(doc, { page, component }, target);
                  if (linked && linked.outcome !== "unchanged") onApply(linked.doc, `${control.name} now goes to ${doc.pages[target].name}.`);
                }}
              />
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              The same as dragging it onto a page: one line, <span className="font-mono">page NAME</span>, at the end of its release event.
            </p>
          </Block>
        )}
      </div>
    </>
  );
};

// ---- a page -------------------------------------------------------------------------------

const controlSummary = (control: Control, graph: FlowGraph, doc: Doc): string => {
  const parts: string[] = [];
  const links = control.links.map((id) => graph.links.find((l) => l.id === id)!).filter((l) => l && l.kind !== "report");
  for (const link of links.slice(0, 2)) {
    const to = pageOfNode(link.to);
    parts.push(link.kind === "keyboard" ? "opens a keyboard" : `goes to ${to !== null ? doc.pages[to].name : link.kind === "return" ? "the caller" : "a page"}`);
  }
  if (control.reports.press || control.reports.release) parts.push("tells the firmware");
  return parts.join(", ");
};

const PagePanel = ({ doc, graph, page, onSelect, onApply, onShowPage, onJump }: Props & { page: number }) => {
  const item = doc.pages[page];
  if (!item) return null;
  const node = pageNode(page);
  const into = graph.links.filter((l) => l.to === node && l.from !== node);
  const out = graph.links.filter((l) => l.from === node && (l.kind !== "return" || l.to !== ""));
  const returns = graph.links.filter((l) => l.from === node && l.kind === "return" && l.to === "");
  const problems = graph.problems.filter((p) => p.node === node);
  const own = item.components[0];
  const events = own.events.filter((e) => e.code.trim() !== "");
  const controls = graph.controls[page].filter((c) => c.component > 0 && !isFreeSlot(item.components[c.component]) && (c.linkable || c.links.length > 0));
  return (
    <>
      <Title icon={<PanelTop className="size-3.5" />} eyebrow={`Page ${page}${graph.start === page ? " · the display starts here" : ""}`} title={<span className="font-mono">{item.name}</span>}>
        <Btn data-action="open-page" onClick={() => onShowPage(page)}>
          <SquareArrowOutUpRight /> Open the page
        </Btn>
      </Title>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {problems.length > 0 && (
          <div className="border-b border-slate-800/70 px-2 py-2">
            <ProblemList problems={problems} onPick={() => undefined} />
          </div>
        )}
        <Block title={`Ways in (${into.length})`}>
          {into.length === 0 ? (
            <p className="text-xs text-slate-500">{graph.start === page ? "None: the display shows it first." : "None."}</p>
          ) : (
            <ul>{into.map((link) => <LinkLine key={link.id} link={link} doc={doc} graph={graph} side="from" onSelect={onSelect} />)}</ul>
          )}
        </Block>
        <Block title={`Ways out (${out.length + (returns.length > 0 ? 1 : 0)})`}>
          {out.length === 0 && returns.length === 0 ? (
            <p className="text-xs text-slate-500">None.</p>
          ) : (
            <ul>
              {out.map((link) => <LinkLine key={link.id} link={link} doc={doc} graph={graph} side="to" onSelect={onSelect} />)}
              {returns.length > 0 && <LinkLine link={returns[0]} doc={doc} graph={graph} side="to" onSelect={onSelect} />}
            </ul>
          )}
        </Block>
        {canSwipe(item) && (
          <Block title="Swiping leads to">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5">
              {SWIPES.map((direction) => {
                const attribute = own.attributes.find((a) => a.name === direction);
                const value = attribute?.kind === "int" ? attribute.value : NO_SWIPE;
                return (
                  <React.Fragment key={direction}>
                    <span className="text-xs capitalize text-slate-400">{direction}</span>
                    <PagePick
                      doc={doc}
                      ariaLabel={`Swipe ${direction}`}
                      value={value === NO_SWIPE ? -1 : value}
                      none="nowhere"
                      onChange={(target) =>
                        onApply(
                          setAttributes(doc, page, 0, { [direction]: target < 0 ? NO_SWIPE : target }),
                          target < 0 ? `Swiping ${direction} on ${item.name} leads nowhere now.` : `Swiping ${direction} on ${item.name} now opens ${doc.pages[target].name}.`
                        )
                      }
                    />
                  </React.Fragment>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              The page's own <span className="font-mono">left</span>, <span className="font-mono">right</span>, <span className="font-mono">up</span> and{" "}
              <span className="font-mono">down</span> attributes: page ids, so they follow the page order.
            </p>
          </Block>
        )}
        {events.map((event) => {
          const place: EventPlace = { kind: "event", page, component: 0, section: event.section };
          return (
            <Block
              key={event.section}
              title={eventInfo(event.section, event.label).label}
              aside={
                <button type="button" className={quietButton} onClick={() => onJump(place, 1)}>
                  <Braces /> Code
                </button>
              }
            >
              <ActionList
                code={event.code}
                doc={doc}
                pageIndex={page}
                onChange={(code) => onApply(applyCode(doc, place, code), `Changed ${placeTitle(doc, place)}.`)}
                onOpenCode={(line) => onJump(place, line)}
              />
            </Block>
          );
        })}
        <Block title={`Controls (${controls.length})`}>
          <ul className="-mx-1.5 flex flex-col">
            {controls.map((control) => {
              const summary = controlSummary(control, graph, doc);
              return (
                <li key={control.component}>
                  <button
                    type="button"
                    data-panel-control={control.component}
                    className="flex w-full items-baseline gap-2 rounded px-1.5 py-[3px] text-left outline-none hover:bg-slate-800/60 focus-visible:ring-1 focus-visible:ring-sky-500"
                    onClick={() => onSelect({ kind: "control", page, component: control.component })}
                  >
                    <span className="w-5 shrink-0 text-right font-mono text-[11px] tabular-nums text-slate-500">{control.component}</span>
                    <span className={cn(mono, "shrink-0 text-slate-100")}>{control.name}</span>
                    <span className="min-w-0 truncate text-xs text-slate-500">{summary}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Block>
      </div>
    </>
  );
};

// ---- a link -------------------------------------------------------------------------------

const LinkPanel = ({ doc, graph, link, onSelect, onApply, onJump }: Props & { link: FlowLink }) => {
  const from = pageOfNode(link.from);
  const to = pageOfNode(link.to);
  const source = link.source ? graph.controls[link.source.page]?.[link.source.component] : undefined;
  const toName = nodeName(doc, graph, link.to);
  const fromName = nodeName(doc, graph, link.from);
  const code = link.place ? doc.pages[link.place.page]?.components[link.place.component]?.events.find((e) => e.section === link.place!.section)?.code : undefined;
  const item = code !== undefined && link.line !== undefined ? readEvent(code).items.find((i) => i.kind === "action" && i.line === link.line) : undefined;
  const reporting = link.kind === "report" && from !== null ? graph.controls[from].filter((c) => c.reports.press || c.reports.release) : [];
  const firmware = link.kind === "report" || link.kind === "firmware";
  return (
    <>
      <Title
        icon={firmware ? <Cpu className="size-3.5 text-emerald-400" /> : <ArrowRight className="size-3.5 text-sky-400" />}
        eyebrow={
          link.kind === "swipe" ? "Swipe" : link.kind === "report" ? "Touches reported" : link.kind === "firmware" ? "Opened by the firmware" : link.kind === "keyboard" ? "Keyboard" : link.kind === "return" ? "Going back" : "Link in code"
        }
        title={
          <>
            <span className="font-mono">{fromName}</span> <span className="text-slate-500">→</span> <span className="font-mono">{toName}</span>
          </>
        }
      >
        {link.removable && link.place && link.line !== undefined && (
          <Btn
            data-action="remove-link"
            tone="danger"
            onClick={() => {
              onApply(dropAction(doc, link.place!, link.line!), `Removed the link from ${source?.name ?? fromName} to ${toName}.`);
              onSelect(link.source ? { kind: "control", ...link.source } : null);
            }}
          >
            <Trash2 /> Remove link
          </Btn>
        )}
        {link.place && link.line !== undefined && (
          <Btn data-action="open-code" onClick={() => onJump(link.place!, link.line! + 1)}>
            <Braces /> Open the code
          </Btn>
        )}
        {link.source && link.source.component > 0 && (
          <Btn tone="quiet" onClick={() => onSelect({ kind: "control", ...link.source! })}>
            Show the control
          </Btn>
        )}
      </Title>
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3 text-[13px] leading-relaxed text-slate-300">
        {(link.kind === "page" || link.kind === "return") && item?.kind === "action" && (
          <>
            <p>
              {source && link.source!.component > 0 ? (
                <>
                  <span className={cn(mono, "text-slate-50")}>{source.name}</span>, {eventWords(link.place!.section)}:
                </>
              ) : (
                <>The page itself, {eventWords(link.place!.section)}:</>
              )}
            </p>
            <p className="mt-1.5 rounded-md border border-slate-800 bg-slate-950 px-2.5 py-2">
              <PhraseText phrase={describeAction(item.action, { doc, pageIndex: link.place!.page, self: source?.name })} />
              <ConditionChip condition={item.condition} />
              <span className="mt-1 block font-mono text-[11px] text-slate-500">
                {link.via ? `call ${link.via}` : statementFor(item.action)} · line {link.line! + 1}
              </span>
            </p>
            {link.via && <p className="mt-2 text-xs text-slate-500">The page change is inside the macro {link.via}; this event only calls it. Remove it there, or remove the call in the code.</p>}
            {link.conditional && <p className="mt-2 text-xs text-slate-500">Drawn dashed because it does not always happen.</p>}
            {link.removable && <p className="mt-2 text-xs text-slate-500">Removing the link removes this one line. Everything else in the event stays as it is.</p>}
            {item.generated !== null && <p className="mt-2 text-xs text-slate-500">This line was written by the block {item.generated}; change the block to change it.</p>}
          </>
        )}
        {link.kind === "swipe" && from !== null && (
          <>
            <p>
              Swiping {link.swipe} on <span className={cn(mono, "text-slate-50")}>{fromName}</span> opens <span className={cn(mono, "text-slate-50")}>{toName}</span>, without any code.
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <span className="text-xs capitalize text-slate-400">{link.swipe}</span>
              <PagePick
                doc={doc}
                ariaLabel={`Swipe ${link.swipe}`}
                value={to ?? Number(/\d+/.exec(toName ?? "")?.[0] ?? -1)}
                none="nowhere"
                onChange={(target) => {
                  onApply(
                    setAttributes(doc, from, 0, { [link.swipe!]: target < 0 ? NO_SWIPE : target }),
                    target < 0 ? `Swiping ${link.swipe} on ${fromName} leads nowhere now.` : `Swiping ${link.swipe} on ${fromName} now opens ${doc.pages[target].name}.`
                  );
                  onSelect({ kind: "page", page: from });
                }}
              />
            </div>
          </>
        )}
        {link.kind === "keyboard" && source && (
          <p>
            Touching <span className={cn(mono, "text-slate-50")}>{source.name}</span> opens the keyboard page <span className={cn(mono, "text-slate-50")}>{toName}</span>. That is its Keyboard setting, under Touch; the keyboard page writes the typed text back and returns to this page.
          </p>
        )}
        {link.kind === "report" && (
          <>
            <p>
              {reporting.length} {reporting.length === 1 ? "component" : "components"} on <span className={cn(mono, "text-slate-50")}>{fromName}</span> report {reporting.length === 1 ? "its touch" : "their touches"} to the firmware: the display sends the page id and the component id, no code involved.
            </p>
            <ul className="-mx-1.5 mt-2 flex flex-col">
              {reporting.map((control) => {
                const row = graph.firmware?.touches.find((t) => t.touch.value === control.component);
                return (
                  <li key={control.component}>
                    <button
                      type="button"
                      className="flex w-full items-baseline gap-2 rounded px-1.5 py-[3px] text-left outline-none hover:bg-slate-800/60 focus-visible:ring-1 focus-visible:ring-sky-500"
                      onClick={() => onSelect({ kind: "control", page: control.page, component: control.component })}
                    >
                      <span className="w-5 shrink-0 text-right font-mono text-[11px] tabular-nums text-slate-500">{control.component}</span>
                      <span className={cn(mono, "shrink-0 text-slate-100")}>{control.name}</span>
                      <span className={cn("min-w-0 truncate font-mono text-[11px]", row?.handled ? "text-emerald-300" : "text-slate-500")}>
                        {row ? row.touch.name : graph.firmware?.available ? "no name" : ""}
                      </span>
                      <span className="ml-auto shrink-0 text-[11px] text-slate-500">
                        {control.reports.press && control.reports.release ? "press, release" : control.reports.press ? "press" : "release"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {link.kind === "firmware" && link.command && (
          <>
            <p>
              The firmware sends <span className={cn(mono, "text-emerald-200")}>{link.command.format}</span> ({link.command.at.file}:{link.command.at.line}
              {link.command.args ? `, with ${link.command.args}` : ""}).
            </p>
            <p className="mt-2 text-xs text-slate-500">
              {link.conditional
                ? "The page number is worked out when it runs, so the line is dashed: it can open any page it has a number for. Which touch leads to which page is decided in the firmware, not here."
                : "It always opens this page."}
            </p>
          </>
        )}
      </div>
    </>
  );
};

// ---- the firmware -------------------------------------------------------------------------

const FirmwarePanel = ({ doc, graph, touch, onSelect }: Props & { touch?: number }) => {
  const model = graph.firmware;
  const focus = React.useRef<HTMLLIElement>(null);
  React.useEffect(() => {
    focus.current?.scrollIntoView({ block: "nearest" });
  }, [touch]);
  if (!model) return null;
  const problems = graph.problems.filter((p) => p.node === FIRMWARE || p.kind === "silentTouch" || p.kind === "unnamedTouch");
  const at = (ref: { file: string; line: number }) => `${ref.file}:${ref.line}`;
  return (
    <>
      <Title
        icon={<Cpu className="size-3.5 text-emerald-400" />}
        eyebrow={model.available ? `Read from ${shortRoot(model.root)} · never changed from here` : "No sources to read"}
        title="Firmware"
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!model.available && (
          <p className="px-3.5 py-3 text-[13px] leading-relaxed text-slate-400">
            Touches are reported to it, but the server has no firmware sources to read, so what it does with them can't be shown.
          </p>
        )}
        {problems.length > 0 && (
          <div className="border-b border-slate-800/70 px-2 py-2">
            <ProblemList problems={problems} onPick={(problem) => pickProblem(problem, onSelect)} />
          </div>
        )}
        {model.touches.length > 0 && (
          <Block title={`Touches it names (${model.touches.length})`}>
            <ul className="-mx-1.5 flex flex-col">
              {model.touches.map((row) => {
                const picked = touch === row.touch.value;
                return (
                  <li
                    key={row.touch.name}
                    ref={picked ? focus : undefined}
                    data-panel-touch={row.touch.value}
                    className={cn("rounded px-1.5 py-1", picked && "bg-emerald-400/10 ring-1 ring-emerald-400/40")}
                  >
                    <div className="flex items-baseline gap-2">
                      <span className="w-5 shrink-0 text-right font-mono text-[11px] tabular-nums text-slate-500">{row.touch.value}</span>
                      <span className={cn(mono, row.handled ? "text-emerald-200" : "text-slate-300")}>{row.touch.name}</span>
                      <span className="ml-auto shrink-0 text-[11px] text-slate-500">
                        {row.handled ? `acts on it · ${row.touch.handledAt.map(at).join(", ")}` : "does nothing with it"}
                      </span>
                    </div>
                    <div className="ml-7 flex flex-wrap gap-x-3 text-[11px] leading-[17px] text-slate-500">
                      {row.touch.pages.length > 0 && <span className="w-full">only when it comes from {row.touch.pages.join(", ")}</span>}
                      {row.on.length > 1 && row.on.every((match) => match.state === "reports" && match.name === row.on[0].name) ? (
                        <button type="button" className={cn(linkButton, "text-slate-400")} onClick={() => onSelect({ kind: "control", page: row.on[0].page, component: row.touch.value })}>
                          <span className="font-mono">{row.on[0].name}</span> on {row.on.length === 2 ? "both" : `all ${row.on.length}`} pages that report
                        </button>
                      ) : (
                        row.on.map((match) => (
                          <button
                            key={match.page}
                            type="button"
                            disabled={match.name === null}
                            className={cn(linkButton, match.state === "reports" ? "text-slate-400" : "text-amber-400")}
                            onClick={() => onSelect({ kind: "control", page: match.page, component: row.touch.value })}
                          >
                            {doc.pages[match.page].name}:{" "}
                            <span className="font-mono">
                              {match.state === "reports" ? match.name : match.state === "silent" ? `${match.name}, silent` : match.state === "free" ? "free id" : "nothing"}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Block>
        )}
        {model.pages.length > 0 && (
          <Block title="Pages it names">
            <ul className="flex flex-col gap-0.5">
              {model.pages.map((entry) => (
                <li key={entry.id.name} className="flex items-baseline gap-2 text-[12px]">
                  <span className="w-5 shrink-0 text-right font-mono text-[11px] tabular-nums text-slate-500">{entry.id.value}</span>
                  <span className={cn(mono, "text-slate-300")}>{entry.id.name}</span>
                  <span className="text-slate-600">is</span>
                  {entry.page === null ? (
                    <span className="text-amber-400">no page</span>
                  ) : (
                    <button type="button" className={cn(mono, linkButton, "text-slate-50")} onClick={() => onSelect({ kind: "page", page: entry.page! })}>
                      {doc.pages[entry.page].name}
                    </button>
                  )}
                  <span className="ml-auto shrink-0 text-[11px] text-slate-600">{at(entry.id.at)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">Matched by number: a page id is the page's place in the list, whatever either side calls it.</p>
          </Block>
        )}
        {(model.opens.length > 0 || model.sets.length > 0 || model.others.length > 0) && (
          <Block title="What it sends">
            <ul className="flex flex-col gap-1">
              {[...model.opens.map((o) => o.command), ...model.sets.flatMap((s) => s.commands), ...model.others].map((command, index) => (
                <li key={index} className="flex items-baseline gap-2 text-[12px]">
                  <span className={cn(mono, "min-w-0 break-all text-emerald-200")}>{command.format}</span>
                  <span className="ml-auto shrink-0 text-[11px] text-slate-600">{at(command.at)}</span>
                </li>
              ))}
            </ul>
          </Block>
        )}
      </div>
    </>
  );
};

// ---- nothing picked -----------------------------------------------------------------------

const Overview = ({ graph, onSelect }: Props) => {
  const warnings = graph.problems.filter((p) => p.severity === "warn");
  const notes = graph.problems.filter((p) => p.severity === "info");
  return (
    <>
      <header className="border-b border-slate-800 px-3.5 pb-3 pt-3">
        <h2 data-panel-title className="text-[15px] font-semibold text-slate-50">
          What happens when I touch this?
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
          Pick a control on a page's picture to read what it does. Drag it onto another page to make it go there.
        </p>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Block title={warnings.length > 0 ? `To look at (${warnings.length})` : "To look at"}>
          {warnings.length === 0 ? (
            <p data-flow-ok className="flex items-start gap-2 text-[13px] leading-snug text-slate-400">
              <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />
              Every page can be reached and left, and every link leads to a page that exists.
            </p>
          ) : (
            <div className="-mx-1.5">
              <ProblemList problems={warnings} onPick={(problem) => pickProblem(problem, onSelect)} />
            </div>
          )}
        </Block>
        {notes.length > 0 && (
          <Block title="Worth knowing">
            <div className="-mx-1.5">
              <ProblemList problems={notes} onPick={(problem) => pickProblem(problem, onSelect)} />
            </div>
          </Block>
        )}
      </div>
    </>
  );
};

export const Panel = (props: Props) => {
  const { selection, graph } = props;
  const link = selection?.kind === "link" ? graph.links.find((l) => l.id === selection.id) : undefined;
  return (
    <aside data-flow-panel={selection?.kind ?? "overview"} className="flex w-[340px] shrink-0 flex-col border-l border-slate-800 bg-slate-900">
      {selection?.kind === "control" ? (
        <ControlPanel key={`${selection.page}/${selection.component}`} {...props} page={selection.page} component={selection.component} />
      ) : selection?.kind === "page" ? (
        <PagePanel {...props} page={selection.page} />
      ) : link ? (
        <LinkPanel {...props} link={link} />
      ) : selection?.kind === "firmware" && graph.firmware ? (
        <FirmwarePanel {...props} touch={selection.touch} />
      ) : (
        <Overview {...props} />
      )}
    </aside>
  );
};
