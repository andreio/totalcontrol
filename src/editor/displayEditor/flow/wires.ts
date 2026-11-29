// Every link of the graph as a line to draw: where it starts and ends, its
// colour and its stroke. Lines that arrive at the same edge are spread along
// it in the order they come from, so they fan in instead of crossing.
//
// Pure, so it runs under Node for the tests.

import { Wire, wire, sameRow } from "./geometry";
import { FIRMWARE, FlowGraph, FlowLink, NodeId, pageOfNode } from "./graph";
import { Box, Point } from "./layout";
import { controlPoint } from "./metrics";

export type DrawnLink = {
  link: FlowLink;
  wire: Wire;
  /** sky: the display changes the page. emerald: the conversation with the
   *  firmware. amber: it leads nowhere. */
  tone: "sky" | "emerald" | "amber";
  /** dashed: not always. dotted: a swipe. */
  stroke: "solid" | "dashed" | "dotted";
  width: number;
  /** It starts at a control's place on its page's picture. */
  fromControl: boolean;
  label: string;
  /** Which side of the line its label stands on. */
  labelSide: "left" | "right" | "over";
  /** A swipe that is answered by a swipe back: one line for both, with this
   *  as the id of the other link. */
  twin?: string;
};

// A swipe to the left brings in the page that lies to the right: the line
// leaves on the side the next page comes from.
const SWIPE_SIDE = { left: 0.88, right: 0.12, up: 0.6, down: 0.4 };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function drawLinks(
  graph: FlowGraph,
  boxes: Readonly<Record<NodeId, Box>>,
  display: { width: number; height: number }
): DrawnLink[] {
  type Plan = { link: FlowLink; source: Box; target: Box; from?: Point; leave?: number; arrive?: number; twin?: string; side: "top" | "bottom"; x: number };
  const plans: Plan[] = [];
  // A swipe and the swipe that leads back are drawn as one line.
  const twins = new Map<string, FlowLink>();
  const answered = new Set<string>();
  for (const link of graph.links) {
    if (link.kind !== "swipe" || answered.has(link.id) || link.from === link.to) continue;
    const back = graph.links.find((other) => other.kind === "swipe" && other.from === link.to && other.to === link.from && !answered.has(other.id) && !twins.has(other.id));
    if (back) {
      twins.set(link.id, back);
      answered.add(back.id);
    }
  }
  for (const link of graph.links) {
    if (answered.has(link.id)) continue;
    const source = boxes[link.from];
    const target = boxes[link.to];
    if (!source || !target) continue;
    let from: Point | undefined;
    let leave: number | undefined;
    let fixed: number | undefined;
    if (link.kind === "report") {
      leave = 0.38;
    } else if (link.kind === "firmware") {
      leave = clamp((target.x + target.w * 0.62 - source.x) / source.w, 0.02, 0.98);
    } else if (link.kind === "swipe" && link.swipe) {
      leave = SWIPE_SIDE[link.swipe];
      const back = twins.get(link.id);
      fixed = back?.swipe ? SWIPE_SIDE[back.swipe] : 1 - leave;
    } else if (link.source && link.source.component > 0) {
      const page = pageOfNode(link.from);
      const rect = page === null ? null : graph.controls[page]?.[link.source.component]?.rect;
      if (rect && rect.w > 0) {
        const point = controlPoint(rect, display.width, display.height);
        from = { x: source.x + point.x, y: source.y + point.y };
      }
    }
    const side: Plan["side"] = source === target || sameRow(source, target) || target.y >= source.y ? "top" : "bottom";
    plans.push({ link, source, target, from, leave, arrive: fixed, twin: twins.get(link.id)?.id, side, x: from?.x ?? source.x + source.w * (leave ?? 0.5) });
  }

  // Spread arrivals along each edge, in the order of where the lines come from.
  const arrive = new Map<string, number>();
  const groups = new Map<string, Plan[]>();
  for (const plan of plans) {
    if (plan.link.kind === "report" || plan.link.kind === "firmware" || plan.arrive !== undefined) continue;
    const key = `${plan.link.to}/${plan.side}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(plan);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.x - b.x);
    group.forEach((plan, index) => arrive.set(plan.link.id, 0.14 + (0.72 * (index + 0.5)) / group.length));
  }

  // Lines between the same two nodes get lanes, so their arcs nest.
  const lanes = new Map<string, number>();
  return plans.map((plan): DrawnLink => {
    const { link, source, target } = plan;
    const pair = [link.from, link.to].sort().join("|");
    const lane = lanes.get(pair) ?? 0;
    lanes.set(pair, lane + 1);
    let at = plan.arrive ?? arrive.get(link.id);
    if (link.kind === "report") at = clamp((source.x + source.w * 0.38 - target.x) / target.w, 0.02, 0.98);
    else if (link.kind === "firmware") at = 0.62;
    const missing = link.to.startsWith("missing:");
    return {
      link,
      wire: wire(source, target, { from: plan.from, leave: plan.leave, arrive: at, lane }),
      tone: missing ? "amber" : link.kind === "report" || link.kind === "firmware" ? "emerald" : "sky",
      stroke: link.kind === "swipe" ? "dotted" : link.conditional || link.kind === "return" ? "dashed" : "solid",
      width: link.kind === "report" ? 1.5 + Math.min(3, Math.log2((link.count ?? 1) + 1) * 0.6) : 1.5,
      fromControl: plan.from !== undefined,
      label:
        link.kind === "page" || link.kind === "keyboard" || link.kind === "return"
          ? link.source && link.source.component > 0
            ? (graph.controls[link.source.page]?.[link.source.component]?.name ?? "")
            : link.label
          : plan.twin !== undefined
            ? "swipe"
            : link.label,
      labelSide: link.kind === "report" ? "left" : link.kind === "firmware" ? "right" : "over",
      twin: plan.twin,
    };
  });
}

/** The links that have to do with a node, a control or a touch id. */
export function linksOf(
  graph: FlowGraph,
  what: { node?: NodeId; control?: { page: number; component: number }; link?: string }
): Set<string> {
  const out = new Set<string>();
  for (const link of graph.links) {
    if (what.link !== undefined && link.id === what.link) out.add(link.id);
    if (what.node !== undefined && (link.from === what.node || link.to === what.node)) out.add(link.id);
    if (what.control && link.source?.page === what.control.page && link.source.component === what.control.component) out.add(link.id);
    // A control that reports: its page's line to the firmware.
    if (what.control && link.kind === "report" && pageOfNode(link.from) === what.control.page) {
      const control = graph.controls[what.control.page]?.[what.control.component];
      if (control && (control.reports.press || control.reports.release)) out.add(link.id);
    }
  }
  return out;
}

export { FIRMWARE };
