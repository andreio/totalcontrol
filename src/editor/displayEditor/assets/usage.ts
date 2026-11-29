// Who uses a picture or a font, and what a delete moves. Components and code
// name pictures and fonts by id, and an id is a position. Deleting a font
// moves every later font down. Deleting a picture moves nothing on a server
// with stable picture ids (`status.stablePictureIds`): the id stays taken by
// a free slot, until the gaps are closed on request (`compactEffect`). On an
// older server pictures behave as fonts do. The rules mirror
// `Project.references`, `Project.remove_picture` and
// `Project.compact_pictures` of the library (tools/nextion-hmi, firmware
// repo), so that what is shown here beforehand is what the server then does.

import { DisplayComponent, DisplayPage, FirmwareCommand, FirmwareInfo } from "../api";
import { Doc } from "../document";
import { componentName, TYPE } from "../model";

export type ResourceKind = "picture" | "font";

/** An attribute that holds a picture or font id. */
export type AttributeUse = {
  id: number;
  page: string;
  pageIndex: number;
  component: string;
  componentIndex: number;
  attribute: string;
  /**
   * False when the component holds the id without showing it: a `pic` under
   * a fill that is not "picture", a `picc` under one that is not "crop".
   * The server lets such a picture go without asking.
   */
  shown: boolean;
};

/** A line of code that names a picture or font id as a plain number. */
export type CodeUse = {
  id: number;
  /** "main.b0 codesup", "Program.s", "macro blink". */
  where: string;
  line: number;
  text: string;
  /** Set when the code belongs to a component. */
  pageIndex?: number;
  componentIndex?: number;
};

const PICTURE_ATTRIBUTE = /^[bp]?picc?\d*$/;
const FONT_ATTRIBUTE = /^font$/;

const holdsId = (kind: ResourceKind, name: string) =>
  (kind === "picture" ? PICTURE_ATTRIBUTE : FONT_ATTRIBUTE).test(name);

/** "None" is all ones in the attribute's width. */
const isNone = (value: number, max: number) => value === max && (max === 255 || max === 65535 || max === 4294967295);

const STA_CHECKED: number[] = [TYPE.PAGE, TYPE.TEXT, TYPE.BUTTON];

/** Whether the component, as set up, shows the picture the attribute names (the editor's own test). */
function isShown(component: DisplayComponent, attribute: string) {
  if (!STA_CHECKED.includes(component.type)) return true;
  if (!["pic", "pic2", "picc", "picc2"].includes(attribute)) return true;
  const fill = component.attributes.find((a) => a.name === "sta");
  if (fill?.kind !== "int") return true;
  return fill.value === (attribute.startsWith("picc") ? 0 : 2);
}

/** Every attribute that holds a picture (or font) id. */
export function attributeUses(pages: DisplayPage[], kind: ResourceKind): AttributeUse[] {
  const uses: AttributeUse[] = [];
  pages.forEach((page, pageIndex) => {
    page.components.forEach((component, componentIndex) => {
      for (const attribute of component.attributes) {
        if (attribute.kind !== "int" || !holdsId(kind, attribute.name)) continue;
        if (isNone(attribute.value, attribute.max)) continue;
        uses.push({
          id: attribute.value,
          page: page.name,
          pageIndex,
          component: componentName(component),
          componentIndex,
          attribute: attribute.name,
          shown: kind === "font" || isShown(component, attribute.name),
        });
      }
    });
  });
  return uses;
}

/** A code line without its // comment and with its "texts" emptied. */
function bareCode(line: string) {
  let out = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === "\\" && i + 1 < line.length) i++;
      else if (char === '"') {
        quoted = false;
        out += char;
      }
    } else if (char === '"') {
      quoted = true;
      out += char;
    } else if (char === "/" && line[i + 1] === "/") {
      break;
    } else {
      out += char;
    }
  }
  return out;
}

const COMPARE = String.raw`\s*(?:==|!=|<=|>=|=|<|>)\s*(\d+)\b`;
const PICTURE_IN_CODE = new RegExp(String.raw`(?<![A-Za-z0-9_])[bp]?picc?\d*` + COMPARE, "g");
const FONT_IN_CODE = new RegExp(String.raw`(?<![A-Za-z0-9_])font` + COMPARE, "g");
// Drawing instructions that take ids: instruction -> index of the argument.
const PICTURE_ARGUMENT: Record<string, number> = { pic: 2, picq: 4, xpic: 6 };
const FONT_ARGUMENT: Record<string, number> = { xstr: 4 };

/** Picture or font ids a line of code names as plain numbers. */
export function idsInCode(kind: ResourceKind, line: string): number[] {
  const bare = bareCode(line);
  const ids = [...bare.matchAll(kind === "picture" ? PICTURE_IN_CODE : FONT_IN_CODE)].map((m) => Number(m[1]));
  const trimmed = bare.trim();
  const space = trimmed.indexOf(" ");
  const instruction = space < 0 ? trimmed : trimmed.slice(0, space);
  const argumentIndex = (kind === "picture" ? PICTURE_ARGUMENT : FONT_ARGUMENT)[instruction];
  if (argumentIndex !== undefined || instruction === "xstr") {
    const values = (space < 0 ? "" : trimmed.slice(space + 1)).split(",").map((v) => v.trim());
    if (argumentIndex !== undefined && /^\d+$/.test(values[argumentIndex] ?? "")) ids.push(Number(values[argumentIndex]));
    // xstr x,y,w,h,font,pco,bco,xcen,ycen,sta,text: with sta 0 (crop) or 2
    // (picture) the bco argument is a picture id.
    if (kind === "picture" && instruction === "xstr" && ["0", "2"].includes(values[9]) && /^\d+$/.test(values[6] ?? "")) {
      ids.push(Number(values[6]));
    }
  }
  return ids;
}

/** Every line of code that names a picture (or font) id. A line is listed once per id it names. */
export function codeUses(doc: Doc, kind: ResourceKind): CodeUse[] {
  const uses: CodeUse[] = [];
  const scan = (where: string, code: string, place: { pageIndex?: number; componentIndex?: number } = {}) => {
    code.split("\n").forEach((text, index) => {
      for (const id of new Set(idsInCode(kind, text))) {
        uses.push({ id, where, line: index + 1, text: text.trim(), ...place });
      }
    });
  };
  doc.pages.forEach((page, pageIndex) => {
    page.components.forEach((component, componentIndex) => {
      for (const event of component.events) {
        if (event.code !== "") scan(`${page.name}.${componentName(component)} ${event.section}`, event.code, { pageIndex, componentIndex });
      }
    });
  });
  scan("Program.s", doc.program);
  for (const macro of doc.macros ?? []) scan(`macro ${macro.name}`, macro.code);
  return uses;
}

export type Usage = { attributes: AttributeUse[]; code: CodeUse[] };

/** Everything that names a picture (or font) id, to be filtered per id. */
export const usageOf = (doc: Doc, kind: ResourceKind): Usage => ({
  attributes: attributeUses(doc.pages, kind),
  code: codeUses(doc, kind),
});

export type UsageOfOne = {
  /** Components that show it (what the server lists when it refuses a delete). */
  shown: AttributeUse[];
  /** Components that hold its id without showing it. */
  held: AttributeUse[];
  code: CodeUse[];
};

export const usageOfId = (usage: Usage, id: number): UsageOfOne => ({
  shown: usage.attributes.filter((use) => use.id === id && use.shown),
  held: usage.attributes.filter((use) => use.id === id && !use.shown),
  code: usage.code.filter((use) => use.id === id),
});

/** What deleting one picture (or font) does to everything else. */
export type DeleteEffect = {
  /** Later pictures (or fonts) and the id each gets. Empty when ids are kept. */
  moved: { from: number; to: number }[];
  /** Attributes that point at a later id; the server rewrites them, so they keep showing the same thing. */
  followed: AttributeUse[];
  /** Attributes that say the deleted id. They keep their number, and so show whatever takes its place. */
  left: AttributeUse[];
  /** Code that names the deleted id (or, when ids move, a later one). Code is not rewritten. */
  code: CodeUse[];
};

/**
 * `keepsIds`: the deleted one leaves a free slot (pictures on a server with
 * stable picture ids), so nothing else moves and nothing is rewritten.
 */
export function deleteEffect(usage: Usage, id: number, count: number, keepsIds = false): DeleteEffect {
  const left = usage.attributes.filter((use) => use.id === id);
  if (keepsIds) return { moved: [], followed: [], left, code: usage.code.filter((use) => use.id === id) };
  const moved = [];
  for (let from = id + 1; from < count; from++) moved.push({ from, to: from - 1 });
  return {
    moved,
    followed: usage.attributes.filter((use) => use.id > id && use.id < count),
    left,
    code: usage.code.filter((use) => use.id >= id && use.id < count),
  };
}

/** What closing the gaps in the picture ids does to everything that names a picture. */
export type CompactEffect = {
  /** Attributes that name a picture that moves; the server rewrites them. */
  followed: (AttributeUse & { to: number })[];
  /** Attributes that still name a free id. They keep the number, which then means another picture or none. */
  stale: AttributeUse[];
  /** Code that names a moving picture or a free id. Code is not rewritten. */
  code: (CodeUse & { to: number | null })[];
};

/** `moves` as the server lists them; `free` the ids that are free now. */
export function compactEffect(usage: Usage, moves: { from: number; to: number }[], free: number[]): CompactEffect {
  const target = new Map(moves.map((move) => [move.from, move.to]));
  const gone = new Set(free);
  return {
    followed: usage.attributes.flatMap((use) => (target.has(use.id) ? [{ ...use, to: target.get(use.id)! }] : [])),
    stale: usage.attributes.filter((use) => gone.has(use.id)),
    code: usage.code.flatMap((use): (CodeUse & { to: number | null })[] =>
      target.has(use.id) ? [{ ...use, to: target.get(use.id)! }] : gone.has(use.id) ? [{ ...use, to: null }] : []
    ),
  };
}

/** A firmware command that writes a picture id as a number: `r%d.picc=%d` with 3 or 2. */
export type FirmwarePictureUse = { id: number; command: FirmwareCommand };

/**
 * The picture ids the firmware's sources send to picture attributes, one
 * entry per command and id (`values` of `GET /api/firmware`). The firmware is
 * never rewritten by anything here.
 */
export function firmwarePictureUses(info: FirmwareInfo | null | undefined): FirmwarePictureUse[] {
  if (!info?.available) return [];
  return info.commands.flatMap((command) =>
    command.kind === "set" && command.attribute && PICTURE_ATTRIBUTE.test(command.attribute)
      ? [...new Set(command.values ?? [])].map((id) => ({ id, command }))
      : []
  );
}

/** The users the server names when it refuses a delete: "picture 2 is still used by: a, b". */
export const usersInRefusal = (message: string): string[] => {
  const at = message.indexOf("still used by:");
  return at < 0
    ? []
    : message
        .slice(at + "still used by:".length)
        .split(",")
        .map((user) => user.trim())
        .filter((user) => user !== "");
};
