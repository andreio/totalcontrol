// Renaming a block, and giving a single block copies or taking them away
// again, as the pane offers it: the name is judged while it is typed, the
// firmware lines that send the old name are shown before anything changes,
// and what was renamed is said afterwards. One undo step each.

import type { CodePlace } from "../../code";
import type { Confirm } from "../../shell/confirm";
import type { DisplayEditor } from "../../useDisplayEditor";
import { BlockRename, blockRenameProblem, FirmwareNaming, firmwareNamings, renameBlock, repeaterName, respecified, toRepeater, toSingle } from "../rename";
import { readPageBlocks } from "../storage";
import type { BlockSpec } from "../types";
import type { BlockTools } from "./useBlockTools";

type Notice = { text: string; error: boolean; action?: { label: string; run: () => void } };

type Args = {
  editor: DisplayEditor;
  tools: BlockTools;
  confirm: Confirm;
  notify: (notice: Notice | null) => void;
  /** Show a place in the code. */
  jump: (place: CodePlace, line: number) => void;
};

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const mono = "font-mono text-slate-100";

/** The firmware lines that send a name the rename takes away, with what each has to send instead. */
const namingList = (namings: FirmwareNaming[]) => (
  <ul data-firmware-namings className="mt-3 max-h-48 overflow-y-auto rounded-md border border-slate-800 bg-slate-950 py-1">
    {namings.map((naming) => (
      <li key={`${naming.at}/${naming.sends}`} className="px-2.5 py-1 text-xs leading-relaxed text-slate-300">
        <span className="text-slate-400">{naming.at}</span> sends <span className={mono}>{naming.sends}</span>
        <br />
        it has to send <span className="font-mono text-emerald-200">{naming.becomes}</span>
      </li>
    ))}
  </ul>
);

export function useBlockNaming({ editor, tools, confirm, notify, jump }: Args) {
  const { doc, pageIndex, page } = editor;

  /** True if the firmware's sources send none of the names that change, or the user goes ahead anyway. */
  const agreed = async (name: string, next: BlockSpec | string, title: string, action: string) => {
    const namings = firmwareNamings(doc, pageIndex, name, next, tools.firmware);
    if (namings.length === 0) return true;
    return confirm({
      title,
      body: (
        <>
          The firmware addresses this block by name. Once it is renamed, {namings.length === 1 ? "this line sets" : "these lines set"}{" "}
          something the display no longer has, and nothing happens until the firmware is changed, built and flashed.
          {namingList(namings)}
          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            Touches are reported by id, and no id changes: what the firmware hears from the display stays the same.
          </p>
        </>
      ),
      confirm: action,
      danger: true,
    });
  };

  const say = (result: BlockRename, what: string) => {
    const here = page?.name;
    const parts = result.renamed.filter((entry) => entry.page === here);
    const elsewhere = [...new Set(result.renamed.filter((entry) => entry.page !== here).map((entry) => entry.page))];
    const places = new Set(result.changes.map((change) => change.title)).size;
    const first = result.notes[0];
    const said = [
      what,
      parts.length > 1 ? `Its ${parts.length} components follow the name (${parts.slice(0, 4).map((entry) => entry.to).join(", ")}${parts.length > 4 ? ", …" : ""}); every id stays.` : parts.length === 1 ? "Its id stays." : "",
      result.changes.length > 0 ? `Updated ${count(result.changes.length, "line")} of code in ${count(places, "place")}.` : "",
      elsewhere.length > 0 ? `Also on ${elsewhere.join(" and ")}, which ${elsewhere.length === 1 ? "shares" : "share"} its components.` : "",
      result.notes.length > 0
        ? `${count(result.notes.length, "line")} could not be judged and ${result.notes.length === 1 ? "was" : "were"} left as ${result.notes.length === 1 ? "it is" : "they are"}:\n${result.notes
            .slice(0, 4)
            .map((note) => `${note.title}, line ${note.line}: ${note.text.trim()}  (${note.reason})`)
            .join("\n")}${result.notes.length > 4 ? `\nand ${result.notes.length - 4} more.` : ""}`
        : "",
    ].filter(Boolean);
    notify({ text: said.join(" "), error: false, action: first && { label: "Show the first", run: () => jump(first.place, first.line) } });
  };

  /** Why the block can't be called that, or null. */
  const problem = (name: string, newName: string) => blockRenameProblem(doc, pageIndex, name, newName);

  /** Rename a block of the page being shown: its parts, its markers and the code that names them. */
  const rename = async (name: string, newName: string) => {
    if (newName === name) return;
    const refused = problem(name, newName);
    if (refused) {
      notify({ text: `${name} was not renamed to “${newName}”. ${refused}`, error: true });
      return;
    }
    if (!(await agreed(name, newName, `The firmware sends ${name} by name`, "Rename it"))) return;
    let result: BlockRename | null = null as BlockRename | null;
    const done = tools.apply(
      (current, ctx) => {
        result = renameBlock(current, pageIndex, name, newName, ctx);
        return result.doc;
      },
      { select: () => newName }
    );
    if (done && result) say(result, `Renamed the block ${name} to ${newName}.`);
  };

  /** Give a single block copies: it becomes the first of a numbered row. */
  const repeat = async (name: string) => {
    const spec = page && readPageBlocks(page).blocks.find((block) => block.name === name);
    if (!spec) return;
    const { pattern, start } = repeaterName(name);
    const next = respecified(spec, pattern, { count: 1, ...(start > 0 ? { start } : {}) });
    if (!(await agreed(name, next, `The firmware sends ${name} by name`, "Number it"))) return;
    let result: BlockRename | null = null as BlockRename | null;
    const done = tools.apply(
      (current, ctx) => {
        result = toRepeater(current, pageIndex, name, ctx);
        return result.doc;
      },
      { select: () => pattern }
    );
    if (done && result) {
      const first = pattern.replace("%d", String(start));
      say(result, `${name} is now ${pattern}, a block with copies; this one is ${first}. Set how many under Copies.`);
    }
  };

  /** A repeater with one copy becomes a single block again. */
  const single = (name: string) => {
    let result: BlockRename | null = null as BlockRename | null;
    const done = tools.apply(
      (current, ctx) => {
        result = toSingle(current, pageIndex, name, ctx);
        return result.doc;
      },
      { select: () => result?.name ?? name }
    );
    if (done && result) notify({ text: `${name} is a single block again, called ${result.name}. Nothing was renamed and no id moved.`, error: false });
  };

  return { problem, rename, repeat, single };
}

export type BlockNaming = ReturnType<typeof useBlockNaming>;
