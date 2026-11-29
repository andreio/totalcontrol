// The firmware interface of blocks: which names and ids the controller uses
// and for what, in its own terms ("reports touch as id 14", "send r3.picc=3
// to light it"). For the inspector, the Ids view and the C output.
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent, DisplayPage, FirmwareInfo } from "../api";
import type { Doc } from "../document";
import { componentName, intAttr, TYPE } from "../model";
import { stateAttribute } from "./blocks";
import { componentNamed, effectiveArt, indexNamed, instancesOf, KIND_TRAITS, reportOf } from "./plan";
import { readPageBlocks } from "./storage";
import { BlockSpec, NO_PICTURE, PageRecord } from "./types";

export type InterfaceLine = {
  /** The block (its stored name, a pattern for a repeater) and the copy this line is about. */
  block: string;
  instance: string;
  /** The component the firmware names or hears from, and its id on the page (null if it is gone). */
  part: string;
  id: number | null;
  what: "touch" | "state" | "label" | "value" | "blink";
  /** What the firmware sends, where it sends something: `r3.picc=3`. */
  command?: string;
  /** The same for every copy of a repeater, as the firmware would format it: `r%d.picc=3`. */
  pattern?: string;
  /** A sentence for the inspector: "lights up when the firmware sends r3.picc=3". */
  text: string;
  /** The firmware's own name for this id, when its sources were read: `L3` (src/nextion_main.h:56). */
  firmwareName?: string;
  /** False: the firmware could do this but its sources never do. Absent when unknown. */
  used?: boolean;
  /** For "state": the picture ids (or values) that light the block and put it out. */
  on?: number;
  off?: number;
  /**
   * The firmware line that has to change, in words: its sources send other
   * numbers than this block needs ("rack.cpp:8 sends r%d.picc=%d with 3 or 2;
   * this block is lit with 5 and dark with 4").
   */
  problem?: string;
};

const REPORT_WORDS = {
  none: "",
  press: "when pressed",
  release: "when released",
  both: "when pressed and when released",
} as const;

function pictureIds(spec: BlockSpec, record: PageRecord): { off?: number; on?: number } {
  if (spec.art === "sheet" && effectiveArt(spec) === "sheet") return { off: record.sheets?.normal, on: record.sheets?.lit };
  const pictures = spec.pictures ?? {};
  return { off: pictures.normal, on: pictures.on ?? pictures.pressed };
}

const idText = (id: number | undefined) => (id === undefined || id === NO_PICTURE ? "its picture (made at the next save)" : String(id));

function stateLines(
  spec: BlockSpec,
  component: DisplayComponent,
  pattern: string,
  record: PageRecord
): Pick<InterfaceLine, "command" | "pattern" | "text" | "what" | "on" | "off">[] {
  const name = componentName(component);
  if (component.type === TYPE.PROGRESS_BAR || component.type === TYPE.SLIDER) {
    const max = component.type === TYPE.SLIDER ? (intAttr(component, "maxval") ?? 100) : 100;
    return [
      {
        what: "value",
        command: `${name}.val=N`,
        pattern: `${pattern}.val=%d`,
        text: `shows a level: the firmware sends ${name}.val=0 … ${max}`,
      },
    ];
  }
  if (component.type === TYPE.DUAL_STATE_BUTTON) {
    return [
      {
        what: "state",
        command: `${name}.val=1`,
        pattern: `${pattern}.val=%d`,
        on: 1,
        off: 0,
        text: `lights up when the firmware sends ${name}.val=1, goes dark with ${name}.val=0`,
      },
    ];
  }
  const attribute = stateAttribute(component);
  const { off, on } = pictureIds(spec, record);
  if (!attribute || (on === undefined && spec.art === "wrap")) return [];
  if (on !== undefined && on === off) return [];
  return [
    {
      what: "state",
      command: `${name}.${attribute}=${on ?? NO_PICTURE}`,
      pattern: `${pattern}.${attribute}=%d`,
      on,
      off,
      text: `lights up when the firmware sends ${name}.${attribute}=${idText(on)}, goes dark with ${name}.${attribute}=${idText(off)}`,
    },
  ];
}

/** What the firmware can do with one block and what it hears from it. */
export function blockInterface(page: DisplayPage, spec: BlockSpec): InterfaceLine[] {
  const { record } = readPageBlocks(page);
  const lines: InterfaceLine[] = [];
  const traits = KIND_TRAITS[spec.kind];
  const may = (what: string) => spec.firmware?.includes(what) ?? false;
  for (const instance of instancesOf(spec)) {
    const base = { block: spec.name, instance: instance.name };
    const done = new Set<string>();
    const at = (name: string) => {
      const index = indexNamed(page, name);
      return index > 0 ? index : null;
    };
    // Every part that reports touches: the block's touch target, or each piece of a block made of several.
    const reported = new Set<string>();
    for (const [role, name] of Object.entries(instance.parts)) {
      const component = componentNamed(page, name);
      if (!component || reported.has(name)) continue;
      const report = reportOf(intAttr(component, "sendkey"));
      if (report === "none") continue;
      reported.add(name);
      const piece = name === instance.parts.touch ? "" : `${role}: `;
      lines.push({
        ...base,
        part: name,
        id: at(name),
        what: "touch",
        text: `${piece}reports its touch as id ${at(name)}, ${REPORT_WORDS[report]}`,
      });
    }
    const stateful = may("state") || may("value") || spec.kind === "toggle" || traits?.level;
    if (stateful) {
      for (const [role, name] of Object.entries(instance.parts)) {
        if (role !== "state" && role !== "art" && role !== "label") continue;
        const component = componentNamed(page, name);
        if (!component || done.has(name)) continue;
        if (role === "label" && !(spec.art !== "wrap" && stateAttribute(component))) continue;
        done.add(name);
        for (const line of stateLines(spec, component, spec.parts[role], record)) {
          lines.push({ ...base, part: name, id: at(name), ...line });
        }
      }
    }
    // One of several: each segment is a piece that shows the lit sheet while it is the chosen one.
    const segments = Object.entries(instance.parts).filter(([role]) => /^segment\d+$/.test(role));
    if (segments.length > 1 && spec.art !== "wrap") {
      const { off, on } = pictureIds(spec, record);
      const names = segments.map(([, name]) => name);
      const example = names[Math.min(1, names.length - 1)];
      lines.push({
        ...base,
        part: names[0],
        id: at(names[0]),
        what: "state",
        command: `${example}.picc=${on ?? NO_PICTURE}`,
        on,
        off,
        text:
          `one segment is lit at a time. Touching one lights it and puts the others out, on the display itself. ` +
          `The firmware does the same by number: ${example}.picc=${idText(on)} lights ${example}, and .picc=${idText(off)} puts each of the others out ` +
          `(${names[0]} … ${names[names.length - 1]})`,
      });
    }
    // Every live text: the label, and the other texts of a block made of several (detail, field0, ...).
    const texts = new Set<string>();
    for (const [role, labelName] of Object.entries(instance.parts)) {
      const label = componentNamed(page, labelName);
      if (!label || texts.has(labelName) || role === "art" || role === "touch" || role === "state") continue;
      if (label.type !== TYPE.TEXT && label.type !== TYPE.SCROLLING_TEXT && label.type !== TYPE.BUTTON && label.type !== TYPE.DUAL_STATE_BUTTON) continue;
      if (role === "label" && !(may("label") || spec.look?.labelLive)) continue;
      texts.add(labelName);
      const room = intAttr(label, "txt_maxl");
      lines.push({
        ...base,
        part: labelName,
        id: at(labelName),
        what: "label",
        command: `${labelName}.txt="…"`,
        pattern: `${spec.parts[role]}.txt="%s"`,
        text: `${role === "label" ? "" : `${role}: `}shows the text the firmware sends with ${labelName}.txt="…"${room === undefined ? "" : ` (up to ${room} characters)`}`,
      });
    }
    const blink = spec.behaviours?.blink;
    if (blink && record.blink) {
      const bit = blink.bit + instance.index;
      lines.push({
        ...base,
        part: record.blink.mask,
        id: at(record.blink.mask),
        what: "blink",
        command: `${record.blink.mask}.val=${2 ** bit}`,
        pattern: `${record.blink.mask}.val=%d`,
        text: `blinks while bit ${bit} of ${record.blink.mask}.val is set (${record.blink.mask}.val=${2 ** bit} blinks only this one)`,
      });
    }
  }
  return lines;
}

export type PageInterface = {
  page: string;
  /** The page's id: what `page N` opens and what touch reports carry. */
  pageId: number;
  lines: InterfaceLine[];
  /** Touch ids the firmware names that no block of this page reports. */
  unmatched: { name: string; value: number; component: string | null }[];
};

const formatMatches = (format: string, pattern: string | undefined, command: string | undefined) => {
  const head = (text: string) => text.split("=")[0];
  return (pattern !== undefined && head(format) === head(pattern)) || (command !== undefined && head(format) === head(command));
};

/**
 * Everything the firmware uses of a page's blocks. With `firmware` (the
 * controller's sources as the server read them) each touch gets the
 * firmware's own name for its id, and each command says whether the firmware
 * really sends it.
 */
export function pageInterface(doc: Doc, pageIndex: number, firmware?: FirmwareInfo): PageInterface | null {
  const page = doc.pages[pageIndex];
  if (!page) return null;
  const lines = readPageBlocks(page).blocks.flatMap((spec) => blockInterface(page, spec));
  const unmatched: PageInterface["unmatched"] = [];
  if (firmware?.available) {
    const pageNames = new Set(firmware.pages.filter((p) => p.value === pageIndex).map((p) => p.name));
    const here = firmware.touches.filter((t) => t.pages.length === 0 || t.pages.some((name) => pageNames.has(name)));
    for (const line of lines) {
      if (line.what === "touch") {
        const entry = here.find((t) => t.value === line.id);
        if (entry) line.firmwareName = entry.name;
        line.used = Boolean(entry);
      } else {
        const sent = firmware.commands.filter((c) => c.kind === "set" && formatMatches(c.format, line.pattern, line.command));
        line.used = sent.length > 0;
        if (line.what !== "state" || line.on === undefined) continue;
        // The numbers the firmware writes there, as far as its sources spell them out.
        for (const command of sent) {
          const numbers = [...`${command.format.split("=")[1] ?? ""} ${command.args}`.matchAll(/(?<![A-Za-z0-9_%.])(\d+)(?![A-Za-z0-9_.])/g)].map((m) => Number(m[1]));
          if (numbers.length === 0 || numbers.includes(line.on)) continue;
          line.problem = `${command.at.file}:${command.at.line} sends ${command.format} with ${[...new Set(numbers)].join(" or ")}; this block is lit with ${line.on}${line.off === undefined ? "" : ` and dark with ${line.off}`}`;
        }
      }
    }
    const reported = new Set(lines.filter((l) => l.what === "touch").map((l) => l.id));
    for (const touch of here) {
      if (reported.has(touch.value)) continue;
      const component = page.components[touch.value];
      unmatched.push({ name: touch.name, value: touch.value, component: component ? componentName(component) : null });
    }
  }
  return { page: page.name, pageId: pageIndex, lines, unmatched };
}

/** The interface lines of a page by component name, for showing beside each id. */
export function interfaceByComponent(doc: Doc, pageIndex: number, firmware?: FirmwareInfo): Map<string, InterfaceLine[]> {
  const out = new Map<string, InterfaceLine[]>();
  for (const line of pageInterface(doc, pageIndex, firmware)?.lines ?? []) {
    out.set(line.part, [...(out.get(line.part) ?? []), line]);
  }
  return out;
}
