// The fonts of a block's live texts: which project font each is drawn with,
// why that one, what would fit better, and a way to make a font that matches
// the art's lettering. A live text is drawn by the display with a `.zi` font,
// not with the theme's typeface, so this is where the two are brought together.

import React from "react";
import { TriangleAlert, Wand2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { addFont } from "../../api";
import type { DisplayPage, DisplayProject } from "../../api";
import { toBase64 } from "../../assets/decodePicture";
import { invalidateFonts } from "../../fonts/fontStore";
import { BUILT_IN_FAMILIES, FontGenerator } from "../../fonts/generate";
import { FontField } from "../../inspector/resourceFields";
import { componentName, intAttr, textAttr } from "../../model";
import { DEFAULT_THEME } from "../art";
import { TYPEFACES } from "../art/text";
import type { ArtRequest, BlockKind } from "../art/types";
import { fontGroup, fontHeightFor, PartPlan, pickFont } from "../plan";
import type { BlockContext, BlockSpec } from "../types";
import { Row } from "./fields";

type Props = {
  project: DisplayProject;
  spec: BlockSpec;
  page: DisplayPage;
  ctx: BlockContext;
  /** The parts of the first copy, as the block plans them. */
  plans: PartPlan[];
  /** What the art code is asked to draw for that copy. */
  request: ArtRequest;
  change: (update: (spec: BlockSpec) => BlockSpec, key?: string) => void;
  onEditEnd: () => void;
  /** A font was added to the project on the server: take its answer. Without it no font can be made here. */
  onFontAdded?: (project: DisplayProject) => void;
};

/** What a second or third text of a kind is called. */
const GROUP_WORDS: Record<string, Partial<Record<BlockKind, string>> & { any: string }> = {
  label: { any: "Font" },
  detail: { any: "Second text font", dialog: "Message font", list: "Value font" },
  field: { any: "Fields font" },
};

type LiveText = {
  group: string;
  part: string;
  /** The component's name and what it shows now. */
  name: string;
  text: string;
  font: number;
  /** The art's lettering size and the height of the text's box, where the art code says. */
  size: number | null;
  room: number | null;
};

const linkButton = "rounded text-sky-400 underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-sky-500";

/** The live texts of a block's first copy, one per group of texts that share a font. */
function liveTexts(page: DisplayPage, ctx: BlockContext, plans: PartPlan[], request: ArtRequest): LiveText[] {
  const boxes = ctx.art.labelBoxes?.(request) ?? [];
  const main = ctx.art.labelBox(request);
  const out: LiveText[] = [];
  for (const plan of plans) {
    if (!("font" in plan.values)) continue;
    const part = plan.roles.find((role) => role === "label" || role === "detail" || /^field\d+$/.test(role));
    if (!part) continue;
    const group = fontGroup(part);
    const box = boxes.find((entry) => entry.part === part) ?? (part === "label" ? main : null);
    const component = page.components.find((c, i) => i > 0 && componentName(c) === plan.name);
    const known = out.find((entry) => entry.group === group);
    if (known) {
      // Texts that share a font: the tightest box is the one that counts.
      if (box && (known.room === null || box.h < known.room)) known.room = box.h;
      continue;
    }
    out.push({
      group,
      part,
      name: plan.name,
      text: (component && textAttr(component, "txt")) || "",
      font: (component && intAttr(component, "font")) ?? Number(plan.values.font),
      size: box ? box.size : null,
      room: box ? box.h : null,
    });
  }
  return out;
}

export const LabelFonts = ({ project, spec, page, ctx, plans, request, change, onEditEnd, onFontAdded }: Props) => {
  const [making, setMaking] = React.useState<LiveText | null>(null);
  const texts = liveTexts(page, ctx, plans, request);
  if (texts.length === 0) return null;
  const primary = texts[0].group;
  const setFont = (group: string, font: number) =>
    change((current) =>
      group === primary
        ? { ...current, font, fonts: current.fonts && Object.fromEntries(Object.entries(current.fonts).filter(([key]) => key !== group)) }
        : { ...current, fonts: { ...current.fonts, [group]: font } }
    );
  const typeface = ctx.theme.typeface ?? DEFAULT_THEME.typeface ?? "condensed";
  const family = BUILT_IN_FAMILIES.find((entry) => entry.family === TYPEFACES[typeface])?.label;
  const caps = ctx.theme.caps ?? DEFAULT_THEME.caps ?? false;

  return (
    <>
      {texts.map((text) => {
        const font = project.fonts.find((entry) => entry.id === text.font);
        const best = text.size === null ? null : project.fonts.find((entry) => entry.id === pickFont(project.fonts, { size: text.size!, h: text.room ?? undefined }));
        const wanted = text.size === null ? null : fontHeightFor(text.size);
        const tall = font?.height != null && text.room !== null && font.height > text.room;
        const better = best && font && best.id !== font.id && best.height != null && (tall || font.height !== best.height);
        const label = GROUP_WORDS[text.group]?.[spec.kind] ?? GROUP_WORDS[text.group]?.any ?? "Font";
        return (
          <Row
            key={text.group}
            label={text.group === primary ? "Font" : label}
            name={text.group === primary ? "font" : `font-${text.group}`}
            hint={
              <>
                A text that can change is drawn by the display with one of the project's fonts, not with the theme's typeface.
                {texts.length > 1 && text.group === primary ? " The block's other texts use it too, unless they are given one of their own." : ""}
                {text.group === "field" ? " Every field of the header uses it." : ""} The font a text has stays until you change it.
              </>
            }
            footnote={
              <span data-font-why={text.group} className="flex flex-col gap-1">
                {tall && (
                  <span data-font-tall className="flex items-start gap-1 text-amber-300">
                    <TriangleAlert className="mt-px size-3 shrink-0" />
                    <span>
                      {font!.name} is {font!.height} px high and the text's box only {text.room}: the display cuts the text off at the top and bottom.
                    </span>
                  </span>
                )}
                {wanted !== null && text.room !== null && (
                  <span>
                    {better ? (
                      <>
                        <span className="text-slate-300">{best!.name}</span> ({best!.height} px) would fit better: the art's lettering is{" "}
                        {text.size} px here, which a font about {wanted} px high matches, in a box {text.room} px high.{" "}
                        <button
                          type="button"
                          data-action="use-best-font"
                          className={linkButton}
                          onClick={() => {
                            setFont(text.group, best!.id);
                            onEditEnd();
                          }}
                        >
                          Use {best!.name}
                        </button>
                      </>
                    ) : (
                      <>
                        {spec.font === undefined && spec.fonts?.[text.group] === undefined ? "Chosen for you: of" : "Of"} the project's fonts the best fit. The
                        art's lettering is {text.size} px here, which a font about {wanted} px high matches, in a box {text.room} px high.
                      </>
                    )}
                  </span>
                )}
                {onFontAdded && text.size !== null && (
                  <button type="button" data-action="make-matching-font" className={`${linkButton} flex items-center gap-1 self-start`} onClick={() => setMaking(text)}>
                    <Wand2 className="size-3" /> Make a font that matches this {text.group === "field" ? "field" : "text"}…
                  </button>
                )}
              </span>
            }
          >
            <FontField
              fonts={project.fonts}
              value={text.font}
              ariaLabel={text.group === primary ? "Font of the live label" : `${label} of ${spec.name}`}
              onChange={(next) => setFont(text.group, next)}
              onEnd={onEditEnd}
            />
          </Row>
        );
      })}
      <Dialog open={making !== null} onOpenChange={(open) => !open && setMaking(null)}>
        {making && onFontAdded && (
          <DialogContent data-make-font className="max-w-[600px] overflow-y-auto">
            <DialogTitle>A font for {making.name}</DialogTitle>
            <DialogDescription>
              The display draws a text that can change with a font of its own. This makes one in the theme's typeface, with letters as
              large as the art's, adds it to the project and gives it to this text.
            </DialogDescription>
            <FontGenerator
              onAdd={async ({ fileName, bytes }) => {
                const answer = await addFont(project.session, fileName, toBase64(bytes));
                invalidateFonts(project.session);
                const id = answer.id ?? answer.project.fonts.length - 1;
                const group = making.group;
                setMaking(null);
                onFontAdded(answer.project);
                setFont(group, id);
                onEditEnd();
              }}
              onCancel={() => setMaking(null)}
              takenNames={project.fonts.map((entry) => entry.name)}
              initial={{
                family,
                weight: ctx.theme.weight ?? DEFAULT_THEME.weight,
                sample: (caps ? making.text.toUpperCase() : making.text) || undefined,
                match: making.size === null ? undefined : { size: making.size, boxHeight: making.room ?? undefined, what: making.name },
              }}
            />
          </DialogContent>
        )}
      </Dialog>
    </>
  );
};
