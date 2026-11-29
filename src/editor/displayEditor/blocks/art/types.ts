// What the block art renderer draws, and the vocabulary the rest of the block
// code shares with it. The names and shapes marked "contract" are fixed by
// dev/CONTRACT.md (firmware repo), "Blocks"; the art code owns everything else
// here and may add to it.

/** Contract. The kinds of block. A kind may exist here before it can be drawn. */
export type BlockKind =
  | "button"
  | "toggle"
  | "tile"
  | "header"
  | "pager"
  | "segmented"
  | "stepper"
  | "slider"
  | "meter"
  | "list"
  | "dialog"
  | "banner"
  | "field";

/** Contract. A look a block can be drawn in. Not every kind has every state. */
export type BlockState = "normal" | "pressed" | "on" | "onPressed" | "disabled";

/** Which of the theme's colours a block takes its emphasis from. */
export type Tone = "neutral" | "accent" | "positive" | "warning" | "danger";

/**
 * How one block looks. Contract: `label`, `labelLive` and `icon`; the art code
 * adds the rest (variant, tone, radius, ...), all optional, all plain JSON
 * values, because a look is stored in the project as JSON.
 *
 * What a field means for one kind, and which fields a kind uses at all, is
 * what `lookFields(kind)` answers; a field a kind doesn't use is ignored.
 */
export type BlockLook = {
  /** The text on the block. */
  label?: string;
  /**
   * True: the label is shown by a live text component, which the firmware or
   * event code can change, and the art leaves room for it instead of drawing it.
   */
  labelLive?: boolean;
  /** The name of a built-in icon. */
  icon?: string;

  /** The style within the kind ("filled", "tonal", "outline", ...). */
  variant?: string;
  /** The theme colour the block is emphasised with. */
  tone?: Tone;
  /** Corner radius in pixels; absent = the theme's. */
  radius?: number;
  /** Label text height in pixels; absent or 0 = chosen from the block's size. */
  textSize?: number;
  /** Where the label sits in its area; absent = the kind's own choice. */
  align?: "left" | "center" | "right";
  /** Icon and label side by side or stacked; absent or "auto" = by the block's shape. */
  layout?: "auto" | "inline" | "stack";
  /** Icon size in pixels; absent or 0 = chosen from the block's size. */
  iconSize?: number;
  /** The colour of the label: plain text, quiet, or the block's tone. */
  ink?: "text" | "muted" | "tone";
  /** A small second text: a tile's caption or number, a field's name. */
  caption?: string;
  /** A second text of equal standing: a row's value, a dialog's message. */
  detail?: string;
  /** True: `detail` is shown by a live text component (see `labelLive`). */
  detailLive?: boolean;
  /** Several texts: the segments, a dialog's buttons, a header's fields. */
  options?: string[];
  /** How many: the pager's pages, a meter's segments. */
  count?: number;
  /** Pager: arrows left and right of the dots. List row: the chevron. */
  arrows?: boolean;
  /** Slider and meter: leave room for a live readout of the value. */
  readout?: boolean;
  /** Meter: the upper end turns to the warning and danger colours. */
  zones?: boolean;
  /** Stepper: the value is only shown. No minus and plus are drawn, and the sides never look pressed. */
  fixed?: boolean;
  /**
   * Toggle, outline style: the body is a deeper shade of the tone while on, so that a live
   * label in a colour of its own (the firmware's `.pco`) still reads on it.
   */
  deep?: boolean;
  /**
   * Tile: the side where the body runs on to the edge of the box, square and without its edge
   * lines, so that it meets a neighbouring block's body and the two read as one tile.
   */
  join?: "none" | "left" | "right" | "both";
};

/** Contract: `name`. The project-wide choices every block is drawn from; plain JSON. */
export type Theme = {
  name: string;
  /** Colours, as "#rrggbb". */
  /** The page behind the blocks. */
  surface?: string;
  /** What a block's body is made of. */
  raised?: string;
  text?: string;
  /** Quiet text and idle marks. */
  muted?: string;
  accent?: string;
  positive?: string;
  warning?: string;
  danger?: string;
  /** Corner radius in pixels. */
  radius?: number;
  /** The margin a block keeps inside its box, in pixels; two blocks side by side are twice this apart. */
  spacing?: number;
  /** One of `TYPEFACES` (see text.ts). */
  typeface?: string;
  /** Font weight, 400 to 800. */
  weight?: number;
  /** Baked labels in capitals. */
  caps?: boolean;
  /** "raised": bodies have a lit top edge and a shadow line; "flat": none. */
  depth?: "flat" | "raised";
  /** Lit states shine a little past their body (inside the block's box). */
  glow?: boolean;
  /** What `drawBackdrop` paints over the surface colour. */
  backdrop?: "plain" | "dots" | "grid" | "fade";
};

/** Contract. One drawing of one block. */
export type ArtRequest = {
  kind: BlockKind;
  look: BlockLook;
  theme: Theme;
  state: BlockState;
  width: number;
  height: number;
  /**
   * For kinds that show one: a meter's or slider's level (0 to 1), the chosen
   * segment, the pager's position, which side of a stepper or which button of
   * a dialog is pressed (all counted from 0).
   */
  value?: number;
  /**
   * Only one piece of the block, for components that are assembled from
   * several pictures: a slider's "track" (no thumb, no fill) or "thumb".
   */
  part?: string;
};

/** Contract. Where a live label goes, relative to the block's top left corner. */
export type LabelBox = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** RGB565. */
  colour: number;
  align: "left" | "center" | "right";
  /** The text height in pixels the look asks for, for choosing a font. */
  size: number;
};

/** A live text area with the name of what it holds: "label", "detail", "field0", ... */
export type NamedLabelBox = LabelBox & { part: string };

/** A piece of a block that is touched on its own: "minus", "plus", "segment0", "button1", "left", ... */
export type PartBox = { part: string; x: number; y: number; w: number; h: number };

/** Contract (named in it, shaped here). Either kind of 2D canvas context. */
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Contract (named in it, shaped here). One thing the inspector offers for a
 * look or for the theme: `key` is the field of `BlockLook` or `Theme` it edits.
 */
export type LookField = {
  key: string;
  /** What the inspector calls it. */
  label: string;
  control: "text" | "switch" | "choice" | "number" | "colour" | "icon" | "texts";
  /** For "choice". */
  choices?: { value: string | number; label: string }[];
  /** What an absent value means. */
  default?: string | number | boolean | string[];
  /** For "number". */
  min?: number;
  max?: number;
  step?: number;
  /** One line of explanation, where the label is not enough. */
  hint?: string;
  /** Offered only while the look's style (`variant`) is one of these. */
  variants?: string[];
};

/** One block on a sheet (see `drawSheet`). */
export type SheetItem = { request: ArtRequest; x: number; y: number };
