// What the firmware makes of one touch, for the rows that say "tells the
// firmware" in the inspector and the flow view.
//
// Pure, so it runs under Node for the tests.

import type { FirmwareInfo, FirmwareTouch } from "../api";

export type TouchKnowledge =
  /** The firmware's sources are known and have no name for this id. */
  | { kind: "unnamed" }
  | {
      kind: "named";
      touch: FirmwareTouch;
      /** A `case` reacts to it. */
      handled: boolean;
      /** It is handled, but not for touches from this page. */
      elsewhere: boolean;
    };

/** Null when nothing is known: no firmware sources, or none that name touches. */
export function touchKnowledge(info: FirmwareInfo | null | undefined, pageIndex: number, id: number): TouchKnowledge | null {
  if (!info || !info.available || info.touches.length === 0) return null;
  const touch = info.touches.find((t) => t.value === id);
  if (!touch) return { kind: "unnamed" };
  const limited = touch.pages.flatMap((name) => {
    const page = info.pages.find((p) => p.name === name);
    return page ? [page.value] : [];
  });
  return {
    kind: "named",
    touch,
    handled: touch.handledAt.length > 0,
    elsewhere: touch.handledAt.length > 0 && limited.length > 0 && !limited.includes(pageIndex),
  };
}

/** One sentence on it. */
export function knowledgeWords(knowledge: TouchKnowledge | null): string | null {
  if (knowledge === null) return null;
  if (knowledge.kind === "unnamed") return "The firmware has no name for this id.";
  const { touch } = knowledge;
  const at = touch.handledAt[0];
  if (!knowledge.handled) return `The firmware calls it ${touch.name} and does nothing with it yet.`;
  if (knowledge.elsewhere) return `The firmware calls it ${touch.name}, but acts on it only on ${touch.pages.join(", ")}.`;
  return `The firmware calls it ${touch.name} and acts on it (${at.file}:${at.line}).`;
}
