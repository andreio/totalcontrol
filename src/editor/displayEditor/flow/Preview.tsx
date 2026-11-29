// Trying the flow by touching it: the page as it looks, every control a spot
// to press. A page change written in the project is followed at once; what
// only the firmware decides (it hears the touch and may answer with a page
// command) is offered as a choice, because nothing here can know its answer.
// Nothing is run: this follows the links of the graph, not the code.

import React from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Cpu, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DisplayPage, DisplayProject, FirmwareInfo } from "../api";
import { Btn, Modal, ModalBody } from "../code/ui";
import type { Doc } from "../document";
import type { FontProvider, PictureImages } from "../render";
import { PageThumb } from "../shell/pageThumb";
import { describeAction, describeCondition, phraseText, PRESS, readEvent, RELEASE } from "../actions";
import { knowledgeWords, touchKnowledge } from "./firmwareFacts";
import { computedOf, FlowGraph, nodeName, pageNode, pageOfNode } from "./graph";

type Props = {
  project: DisplayProject;
  doc: Doc;
  /** The pages as they are to be drawn, where that differs from the document (see FlowViewProps). */
  drawn?: DisplayPage[];
  graph: FlowGraph;
  firmwareInfo: FirmwareInfo | null;
  images: PictureImages;
  fontProvider?: FontProvider;
  onClose: () => void;
};

type Choice = { label: string; page: number };
type Step = {
  /** "pageLeft on main", "swipe left on main". */
  what: string;
  lines: string[];
  /** What the firmware makes of it, when the touch is reported. */
  firmware: string | null;
  /** Pages it may lead to, for the user to pick. */
  choices: Choice[];
  /** The page it went to by itself. */
  went: number | null;
};

const SWIPE = {
  left: { icon: ArrowLeft, place: "left-1 top-1/2 -translate-y-1/2" },
  right: { icon: ArrowRight, place: "right-1 top-1/2 -translate-y-1/2" },
  up: { icon: ArrowUp, place: "left-1/2 top-1 -translate-x-1/2" },
  down: { icon: ArrowDown, place: "bottom-1 left-1/2 -translate-x-1/2" },
} as const;

const WIDTH = 480;

export const Preview = ({ project, doc, drawn, graph, firmwareInfo, images, fontProvider, onClose }: Props) => {
  const [page, setPage] = React.useState(graph.start);
  // The pages that opened a keyboard, to go back to.
  const [callers, setCallers] = React.useState<number[]>([]);
  const [trail, setTrail] = React.useState<number[]>([graph.start]);
  const [step, setStep] = React.useState<Step | null>(null);
  const shown = doc.pages[page] ?? doc.pages[0];
  const scale = WIDTH / project.width;

  const go = (to: number) => {
    setPage(to);
    setTrail((previous) => [...previous, to].slice(-8));
  };

  const touch = (component: number) => {
    const control = graph.controls[page]?.[component];
    const item = shown.components[component];
    if (!control || !item) return;
    const lines: string[] = [];
    const choices: Choice[] = [];
    let went: number | null = null;
    let stack = callers;
    for (const section of [PRESS, RELEASE]) {
      const event = item.events.find((e) => e.section === section);
      if (!event) continue;
      for (const entry of readEvent(event.code).items) {
        if (entry.kind === "code") {
          lines.push(`${section === PRESS ? "Pressed" : "Released"}: custom code (${entry.statements} ${entry.statements === 1 ? "line" : "lines"})`);
        } else if (entry.action.kind !== "page") {
          const condition = describeCondition(entry.condition);
          lines.push(
            `${section === PRESS ? "Pressed" : "Released"}: ${phraseText(describeAction(entry.action, { doc, pageIndex: page, self: control.name })).replace(/^./, (c) => c.toLowerCase())}${condition ? ` (${condition})` : ""}`
          );
        }
      }
    }
    for (const id of control.links) {
      const link = graph.links.find((l) => l.id === id);
      if (!link) continue;
      const to = pageOfNode(link.to);
      if (link.kind === "keyboard" && to !== null) {
        lines.push(`Opens the keyboard ${doc.pages[to].name}`);
        stack = [...stack, page];
        went = to;
      } else if (link.kind === "return") {
        const back = stack[stack.length - 1];
        if (back !== undefined) {
          lines.push("Goes back to the page that opened this one");
          stack = stack.slice(0, -1);
          went = back;
        } else {
          lines.push("Goes back to the page that opened this one: none did here, so it stays");
        }
      } else if (link.kind === "page") {
        const condition = describeCondition(link.condition);
        if (to === null) {
          lines.push(computedOf(link.to) !== null ? `Goes to ${nodeName(doc, graph, link.to)}: only known when it runs` : `Goes to ${nodeName(doc, graph, link.to)}, which does not exist`);
        } else if (!link.conditional && went === null) {
          lines.push(`Goes to page ${doc.pages[to].name}`);
          went = to;
        } else {
          choices.push({ label: `${doc.pages[to].name}${condition ? `, ${condition}` : ""}`, page: to });
        }
      }
    }
    let firmware: string | null = null;
    if (control.reports.press || control.reports.release) {
      const knowledge = touchKnowledge(firmwareInfo, page, component);
      firmware = knowledgeWords(knowledge) ?? "The touch is reported to the firmware.";
      const acts = knowledge === null || (knowledge.kind === "named" && knowledge.handled && !knowledge.elsewhere);
      if (acts && went === null) {
        for (const open of graph.firmware?.opens ?? []) {
          for (const target of open.pages) {
            if (target !== page && !choices.some((c) => c.page === target)) choices.push({ label: doc.pages[target].name, page: target });
          }
        }
      }
    }
    if (lines.length === 0 && firmware === null) lines.push("Nothing happens.");
    setCallers(stack);
    setStep({ what: `${control.name} on ${shown.name}`, lines, firmware, choices, went });
    if (went !== null) go(went);
  };

  const swipes = graph.links.filter((l) => l.kind === "swipe" && l.from === pageNode(page));
  const spots = (graph.controls[page] ?? []).filter((c) => c.component > 0 && c.rect && c.rect.w > 0 && c.rect.h > 0 && (c.linkable || c.reports.press || c.reports.release));

  return (
    <Modal open onOpenChange={(open) => !open && onClose()} title="Try the flow" description="Touch the controls. Page changes written in the project are followed; where the firmware decides, you choose its answer." width={860}>
      <ModalBody>
        <div data-flow-preview className="flex gap-4">
          <div className="shrink-0">
            <div className="mb-2 flex items-center gap-1.5 text-xs text-slate-500">
              {trail.map((visited, index) => (
                <React.Fragment key={index}>
                  {index > 0 && <ArrowRight className="size-3 shrink-0 text-slate-600" />}
                  <span className={cn("font-mono", index === trail.length - 1 ? "text-slate-50" : "text-slate-500")}>{doc.pages[visited]?.name}</span>
                </React.Fragment>
              ))}
            </div>
            <div data-preview-page={shown.name} className="relative overflow-hidden rounded-md ring-1 ring-slate-700" style={{ width: WIDTH, height: Math.round(project.height * scale) }}>
              <PageThumb project={project} page={drawn?.[doc.pages.indexOf(shown)] ?? shown} images={images} fontProvider={fontProvider} width={WIDTH} />
              {spots.map((control) => (
                <button
                  key={control.component}
                  type="button"
                  data-preview-control={control.name}
                  title={control.name}
                  className="absolute rounded-sm border border-transparent outline-none transition-colors hover:border-sky-300 hover:bg-white/10 focus-visible:border-sky-300 active:bg-sky-400/30"
                  style={{
                    left: control.rect!.x * scale,
                    top: control.rect!.y * scale,
                    width: Math.max(8, control.rect!.w * scale),
                    height: Math.max(8, control.rect!.h * scale),
                  }}
                  onClick={() => touch(control.component)}
                />
              ))}
              {swipes.map((link) => {
                const to = pageOfNode(link.to);
                const { icon: Icon, place } = SWIPE[link.swipe!];
                return (
                  <button
                    key={link.id}
                    type="button"
                    data-preview-swipe={link.swipe}
                    disabled={to === null}
                    title={`Swipe ${link.swipe}: ${nodeName(doc, graph, link.to)}`}
                    className={cn(
                      "absolute flex size-7 items-center justify-center rounded-full border border-sky-400/60 bg-slate-950/80 text-sky-300 outline-none hover:bg-sky-500/30 focus-visible:ring-1 focus-visible:ring-sky-400 disabled:opacity-40",
                      place
                    )}
                    onClick={() => {
                      if (to === null) return;
                      setStep({ what: `Swipe ${link.swipe} on ${shown.name}`, lines: [`Goes to page ${doc.pages[to].name}`], firmware: null, choices: [], went: to });
                      go(to);
                    }}
                  >
                    <Icon className="size-4" />
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Btn
                tone="quiet"
                data-action="preview-restart"
                onClick={() => {
                  setPage(graph.start);
                  setTrail([graph.start]);
                  setCallers([]);
                  setStep(null);
                }}
              >
                <RotateCcw /> Start again
              </Btn>
              <span className="text-xs text-slate-500">Nothing is run or sent: this follows the links on the map.</span>
            </div>
          </div>

          <div data-preview-step className="min-w-0 flex-1 text-[13px] leading-relaxed text-slate-300">
            {step === null ? (
              <p className="text-slate-400">
                The display starts on <span className="font-mono text-slate-100">{doc.pages[graph.start]?.name}</span>. Touch something.
              </p>
            ) : (
              <>
                <p className="font-mono text-[12px] text-slate-50">{step.what}</p>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {step.lines.map((line, index) => (
                    <li key={index} className="flex gap-2">
                      <span className="mt-[7px] size-1 shrink-0 rounded-full bg-slate-500" />
                      <span className="min-w-0 break-words">{line}</span>
                    </li>
                  ))}
                </ul>
                {step.firmware && (
                  <p className="mt-2 flex gap-2 rounded-md border border-emerald-400/25 bg-emerald-400/5 px-2.5 py-2 text-emerald-100/90">
                    <Cpu className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />
                    <span>{step.firmware}</span>
                  </p>
                )}
                {step.choices.length > 0 && (
                  <div className="mt-2.5">
                    <p className="mb-1.5 text-xs text-slate-500">
                      {step.firmware && step.went === null ? "If the firmware answers with a page command, it opens:" : "It can also lead to:"}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {step.choices.map((choice) => (
                        <Btn
                          key={`${choice.page}/${choice.label}`}
                          data-preview-choice={doc.pages[choice.page]?.name}
                          onClick={() => {
                            setStep({ ...step, choices: [], went: choice.page });
                            go(choice.page);
                          }}
                        >
                          <ArrowRight /> <span className="font-mono">{choice.label}</span>
                        </Btn>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </ModalBody>
    </Modal>
  );
};
