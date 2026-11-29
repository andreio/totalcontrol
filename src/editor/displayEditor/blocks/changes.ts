// What a save would change about blocks, in words: one line per block that
// was added, taken away or described differently. A block's description is a
// comment line in the page's first event, so without this every block edit
// of a page would show as one change of that event's code.
//
// Pure, so it runs under Node for the tests.

import type { Doc } from "../document";
import { readPageBlocks, stableJson } from "./storage";
import type { BlockSpec } from "./types";

export type BlockChange = { text: string; structural: boolean };

/** What the members of a block's description are called. Absent: not worth a word (a consequence of the others). */
const WORDS: Partial<Record<keyof BlockSpec, string>> = {
  kind: "kind",
  art: "where its art goes",
  look: "look",
  repeat: "copies",
  behaviours: "behaviours",
  report: "touch report",
  stateBy: "who switches it",
  value: "state at first",
  firmware: "what the firmware sets",
  textLength: "room for text",
  font: "font",
  fonts: "fonts",
  keyboard: "keyboard",
};

const differing = (was: BlockSpec, now: BlockSpec): string[] =>
  (Object.keys(WORDS) as (keyof BlockSpec)[]).filter((key) => stableJson(was[key] ?? null) !== stableJson(now[key] ?? null)).map((key) => WORDS[key]!);

/** The blocks a save would add, remove or change, page by page. */
export function blockChanges(saved: Doc, doc: Doc): BlockChange[] {
  if (saved === doc) return [];
  const out: BlockChange[] = [];
  const before = new Map(saved.pages.map((page) => [page.key, page]));
  for (const page of doc.pages) {
    const was = page.key == null ? undefined : before.get(page.key);
    if (was === page) continue;
    const now = readPageBlocks(page).blocks;
    const old = new Map((was ? readPageBlocks(was).blocks : []).map((spec) => [spec.name, spec]));
    for (const spec of now) {
      const earlier = old.get(spec.name);
      old.delete(spec.name);
      if (!earlier) out.push({ text: `${page.name}: new block ${spec.name} (${spec.kind})`, structural: false });
      else if (earlier !== spec) {
        const what = differing(earlier, spec);
        if (what.length > 0) out.push({ text: `${page.name}: block ${spec.name}: ${what.join(", ")}`, structural: false });
      }
    }
    for (const spec of old.values()) out.push({ text: `${page.name}: block ${spec.name} is no block any more`, structural: false });
  }
  // The theme lives in the startup script, which `describeChanges` names already.
  return out;
}
