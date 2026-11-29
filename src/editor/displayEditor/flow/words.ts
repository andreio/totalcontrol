// One line on what a control does, for the tag shown on the map.

import type { FirmwareInfo } from "../api";
import type { Doc } from "../document";
import { describeAction, phraseText, readEvent } from "../actions";
import { touchKnowledge } from "./firmwareFacts";
import { FlowGraph, nodeName, pageOfNode } from "./graph";

export function controlWords(doc: Doc, graph: FlowGraph, firmwareInfo: FirmwareInfo | null, page: number, component: number): string {
  const control = graph.controls[page]?.[component];
  const item = doc.pages[page]?.components[component];
  if (!control || !item) return "";
  const parts: string[] = [];
  for (const id of control.links) {
    const link = graph.links.find((l) => l.id === id);
    if (!link) continue;
    if (link.kind === "keyboard") parts.push("opens a keyboard");
    else if (link.kind === "return") parts.push("goes back");
    else parts.push(`goes to ${nodeName(doc, graph, link.to)}${link.conditional && pageOfNode(link.to) !== null ? " (sometimes)" : ""}`);
  }
  if (control.reports.press || control.reports.release) {
    const knowledge = touchKnowledge(firmwareInfo, page, component);
    parts.push(knowledge?.kind === "named" ? `tells the firmware (${knowledge.touch.name})` : "tells the firmware");
  }
  if (parts.length === 0) {
    const first = item.events.flatMap((event) => readEvent(event.code).items).find((i) => i.kind === "action");
    if (first?.kind === "action") parts.push(phraseText(describeAction(first.action, { doc, pageIndex: page, self: control.name })).replace(/^./, (c) => c.toLowerCase()));
    else if (item.events.some((e) => e.code.trim() !== "")) parts.push("runs custom code");
    else parts.push("does nothing yet · drag it onto a page");
  }
  return [...new Set(parts)].join(", ");
}
