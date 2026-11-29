// Page, component and picture ids, as firmware needs them. The display knows
// pages and components only by id, the id is the position, and touch events
// report page id and component id; a picture's id is its position among the
// pictures, and code and firmware write it as a plain number (`r3.picc=3`).
// Firmware talking to the display hard-codes all of them.
//
// Pure, so it runs under Node for the tests.

import { DisplayComponent, DisplayPage, Picture } from "../api";
import { isPlaceholder } from "../document";
import { componentName, hasAttr, intAttr, isVisual, typeInfo } from "../model";

/** The ids of a project at one moment, by name. */
export type IdSnapshot = {
  pages: { name: string; id: number; components: Record<string, number> }[];
};

/** The ids as they are in these pages, to compare later ones against (`IdMap`'s `opened`). */
export const snapshotIds = (pages: DisplayPage[]): IdSnapshot => ({
  pages: pages.map((page, id) => ({
    name: page.name,
    id,
    components: Object.fromEntries(
      page.components.flatMap((component, index) =>
        index === 0 || isPlaceholder(component) ? [] : [[componentName(component), index] as const]
      )
    ),
  })),
});

export type IdRow = {
  id: number;
  /** Empty for a free id. */
  name: string;
  kind: "page" | "component" | "free";
  /** Plain name of the type: "Text", "Crop". */
  type: string;
  visual: boolean;
  /** It has a place on the screen (an `x`): what `hmi ids --format c` lists unless told `--all`. */
  onScreen: boolean;
  /** Which touches the display reports over serial by itself (`sendkey`). */
  reports: "" | "press" | "release" | "press and release";
  /** The id it had when the file was opened, if that was another one. */
  was?: number;
  /** True if nothing of this name was on the page when the file was opened. */
  isNew: boolean;
};

export type IdPage = {
  id: number;
  name: string;
  was?: number;
  isNew: boolean;
  rows: IdRow[];
  /** Components that were on the page when the file was opened and are not now. */
  gone: { name: string; was: number }[];
};

const reportsOf = (component: DisplayComponent): IdRow["reports"] => {
  const sendkey = intAttr(component, "sendkey") ?? 0;
  const release = (sendkey & 1) !== 0;
  const press = (sendkey & 2) !== 0;
  return press && release ? "press and release" : press ? "press" : release ? "release" : "";
};

/** Every id of the project, page by page, compared with the ids at open time when given. */
export function idPages(pages: DisplayPage[], opened?: IdSnapshot): IdPage[] {
  return pages.map((page, id) => {
    const before = opened?.pages.find((p) => p.name === page.name);
    const names = new Set<string>();
    const rows = page.components.map((component, index): IdRow => {
      if (index === 0) {
        return { id: 0, name: page.name, kind: "page", type: "Page", visual: true, onScreen: true, reports: reportsOf(component), isNew: false };
      }
      if (isPlaceholder(component)) {
        return { id: index, name: "", kind: "free", type: "", visual: false, onScreen: false, reports: "", isNew: false };
      }
      const name = componentName(component);
      names.add(name);
      const was = before?.components[name];
      return {
        id: index,
        name,
        kind: "component",
        type: typeInfo(component.type, component.typeName).label,
        visual: isVisual(component) && typeInfo(component.type).visual,
        onScreen: hasAttr(component, "x"),
        reports: reportsOf(component),
        was: was !== undefined && was !== index ? was : undefined,
        isNew: opened !== undefined && was === undefined,
      };
    });
    return {
      id,
      name: page.name,
      was: before && before.id !== id ? before.id : undefined,
      isNew: opened !== undefined && !before,
      rows,
      gone: before
        ? Object.entries(before.components)
            .filter(([name]) => !names.has(name))
            .map(([name, was]) => ({ name, was }))
            .sort((a, b) => a.was - b.was)
        : [],
    };
  });
}

/** How many ids differ from the ones at open time: moved, and gone. */
export const changedIds = (pages: IdPage[]) =>
  pages.reduce(
    (count, page) => count + (page.was !== undefined ? 1 : 0) + page.rows.filter((row) => row.was !== undefined).length + page.gone.length,
    0
  );

// ---- pictures -----------------------------------------------------------------------

export type PictureRow = {
  id: number;
  /** The file it was made from, where the project says; else undefined. */
  name?: string;
  /** "480 × 272", or "" where the size is not known. */
  size: string;
  /** A deleted picture's id, kept so that later pictures stay where they are. */
  free: boolean;
  /** Drawn by the editor for a block (`_gen.…`). */
  generated: boolean;
};

/** The project's pictures in id order, free ids included. */
export const idPictures = (pictures: Picture[]): PictureRow[] =>
  pictures.map((picture) => ({
    id: picture.id,
    name: picture.free ? undefined : picture.fileName,
    size: picture.free || !picture.width || !picture.height ? "" : `${picture.width} × ${picture.height}`,
    free: picture.free === true,
    generated: picture.free !== true && picture.fileName?.startsWith("_gen.") === true,
  }));

// ---- C enums ---------------------------------------------------------------------
// The text `hmi ids FILE --format c` prints (`c_enums` in nextion_hmi/ids.py,
// firmware repo), line for line after the first comment line; the tests hold
// the two to that. Change them together.

/**
 * A component or page name as an upper-case C identifier, words set apart
 * the way the firmware writes them: bankUp is BANK_UP, pInf0 is P_INF0,
 * tap_timer is TAP_TIMER. Anything that is not a letter, digit or underscore
 * becomes an underscore; a name that would start with a digit gets one in
 * front.
 */
export const cIdentifier = (name: string) => {
  const out = name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9_]/g, "_")
    .toUpperCase();
  return out === "" || /^[0-9]/.test(out) ? `_${out}` : out;
};

/**
 * The enumerator for a picture: PIC_ and its file name without the extension
 * (for a generated `_gen.<what>.<hash>.png` without the hash too, which
 * changes whenever the picture is drawn again), or PIC_<id>.
 */
export const cPictureName = (picture: { id: number; name?: string }) => {
  const name = picture.name ?? "";
  let stem = name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : name;
  if (stem.startsWith("_gen.") && stem.slice(5).includes(".")) stem = stem.slice(0, stem.lastIndexOf("."));
  const cleaned = stem === "" ? "" : cIdentifier(stem).replace(/^_+|_+$/g, "");
  return `PIC_${cleaned || picture.id}`;
};

export type EnumOptions = {
  /** Timers, variables and other components with no place on screen. Off by default: nothing reports their ids. */
  nonVisual?: boolean;
  /** Only the components whose touches the display reports by itself (`sendkey`). Not something `hmi ids` offers. */
  reportingOnly?: boolean;
  /** The project's file name, for the comment at the top. */
  projectName?: string;
  /** The project's pictures; with them `enum NEXTION_PICTURE` comes last. */
  pictures?: Picture[];
  /**
   * The page's name in front of each component name (MAIN_EDIT). C
   * enumerators share one namespace, so pages that repeat component names
   * need it. Default: on when there is more than one page.
   */
  prefix?: boolean;
};

/** `entries`: [identifier, value]. One already in `seen` (enumerators of all
 *  enums share a namespace) is told apart by appending its value. */
function enumText(typeName: string, entries: (readonly [string, number])[], seen: Set<string>) {
  const lines = entries.map(([name, value]) => {
    const identifier = seen.has(name) ? `${name}_${value}` : name;
    seen.add(identifier);
    return `  ${identifier} = ${value}`;
  });
  return `enum ${typeName} {\n${lines.join(",\n")}\n};\n`;
}

/**
 * The ids as C enums: `NEXTION_PAGE` with a <NAME>_PAGE per page, per page
 * `NEXTION_<PAGE>_IDS` with its components, and `NEXTION_PICTURE` with the
 * pictures when they are given. Free ids, the page's own component (always
 * 0) and free picture ids are left out.
 */
export function cEnums(pages: DisplayPage[], options: EnumOptions = {}): string {
  const listed = idPages(pages);
  const prefix = options.prefix ?? listed.length > 1;
  const seen = new Set<string>();
  const blocks = [
    `// Nextion display ids${options.projectName ? ` of ${options.projectName}` : ""}. Generated by the display editor, as \`hmi ids --format c\` prints them; do not edit by hand.\n` +
      "// An id is a position: of the page among the pages, of the component in its page.\n",
    enumText(
      "NEXTION_PAGE",
      listed.map((page) => {
        const name = cIdentifier(page.name);
        return [name.endsWith("PAGE") ? name : `${name}_PAGE`, page.id] as const;
      }),
      seen
    ),
  ];
  for (const page of listed) {
    const name = cIdentifier(page.name);
    const rows = page.rows.filter(
      (row) =>
        row.kind === "component" &&
        (options.nonVisual || row.onScreen) &&
        (!options.reportingOnly || row.reports !== "")
    );
    const heading = `// Page ${page.name} (id ${page.id})`;
    blocks.push(
      rows.length === 0
        ? `${heading} has no components to list.\n`
        : `${heading}\n${enumText(`NEXTION_${name}_IDS`, rows.map((row) => [`${prefix ? `${name}_` : ""}${cIdentifier(row.name)}`, row.id] as const), seen)}`
    );
  }
  if (options.pictures) {
    const rows = idPictures(options.pictures).filter((row) => !row.free);
    blocks.push(
      rows.length === 0
        ? "// The project has no pictures.\n"
        : `// Pictures (the numbers pic and picc attributes take)\n${enumText("NEXTION_PICTURE", rows.map((row) => [cPictureName(row), row.id] as const), seen)}`
    );
  }
  return blocks.join("\n");
}
