// Where code still names a component: asked before deleting one, because code
// that points at nothing stops the project from compiling.

import { Doc, isPlaceholder } from "./document";
import { componentName } from "./model";

export type CodeUse = { name: string; where: string };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A line of code without its // comment (a // inside "text" is not one). */
const statement = (line: string) => {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (!quoted && line.startsWith("//", i)) return line.slice(0, i);
  }
  return line;
};

const mentions = (code: string, pattern: RegExp) => code.split("\n").some((line) => pattern.test(statement(line)));

/**
 * Code outside the given components that names one of them: by its bare name
 * on its own page, or as page.name from anywhere. Their own events don't
 * count, since those go with them.
 */
export function codeUsesOf(doc: Doc, pageIndex: number, indexes: number[]): CodeUse[] {
  const page = doc.pages[pageIndex];
  if (!page) return [];
  const going = new Set(indexes);
  const uses: CodeUse[] = [];
  for (const index of indexes) {
    const component = page.components[index];
    if (!component || index === 0 || isPlaceholder(component)) continue;
    const name = componentName(component);
    if (name === "") continue;
    const bare = new RegExp(`(?<![\\w.])${escape(name)}\\b`);
    const qualified = new RegExp(`\\b${escape(page.name)}\\.${escape(name)}\\b`);
    doc.pages.forEach((other, p) => {
      other.components.forEach((owner, c) => {
        if (p === pageIndex && going.has(c)) return;
        for (const event of owner.events) {
          if (mentions(event.code, qualified) || (p === pageIndex && mentions(event.code, bare))) {
            uses.push({
              name,
              where: `${other.name}${c === 0 ? " (page)" : `.${componentName(owner)}`}, ${event.label} event`,
            });
          }
        }
      });
    });
    if (mentions(doc.program, qualified)) uses.push({ name, where: "the startup script" });
    for (const macro of doc.macros ?? []) {
      if (mentions(macro.code, qualified)) uses.push({ name, where: `macro ${macro.name}` });
    }
  }
  return uses;
}
