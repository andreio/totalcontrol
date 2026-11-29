// The project's fonts as glyph atlases: fetched from hmi-server when first
// drawn with, kept per session and font, and fetched again with more
// characters when a text needs one the atlas lacks.

import { ApiError, Font, HMI_SERVER } from "../api";
import { Glyph, GlyphAtlas } from "./atlas";

/** What `GET /api/font` answers (dev/CONTRACT.md, "Pictures and fonts"). */
export type FontAtlasAnswer = {
  height: number;
  encoding: string;
  missingAdvance: number;
  codeMask: number;
  glyphs: Record<string, Required<Glyph>>;
  /** A data: URL of a PNG with white glyphs, alpha = coverage. */
  atlas: string;
};

/**
 * The atlas of one font. It holds U+0020 to U+024F and the characters the
 * project's saved texts use with the font; `extra` names more code points.
 */
export async function getFontAtlasWith(
  session: string,
  id: number,
  extra: Iterable<number> = []
): Promise<FontAtlasAnswer> {
  const codes = [...extra];
  const query = codes.length > 0 ? `&extra=${codes.join(",")}` : "";
  let response: Response;
  try {
    response = await fetch(`${HMI_SERVER}/api/font?session=${session}&id=${id}${query}`);
  } catch {
    throw new ApiError("hmi-server is not running", 0);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(data.error ?? `hmi-server answered ${response.status}`, response.status, data);
  }
  return response.json();
}

const imageFrom = async (url: string) => {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
};

// One request line holds this many extra code points comfortably.
const MOST_EXTRA = 6000;

type Slot = {
  /** What the font was when it was asked for; another font in its place starts over. */
  identity: string;
  id: number;
  atlas?: GlyphAtlas;
  error?: string;
  loading: boolean;
  /** Code points asked for so far, beyond what the server sends by itself. */
  extra: Set<number>;
  /** Wanted by a text, not asked for yet. */
  wanted: Set<number>;
  /** Asked for, and the font has no glyph. */
  absent: Set<number>;
};

const identityOf = (font: Font) => `${font.id}|${font.entry}|${font.name}|${font.height}|${font.encoding ?? ""}`;

export type FontState = { atlas?: GlyphAtlas; loading: boolean; error?: string };

/** The glyph atlases of one session's fonts. */
export class FontStore {
  private slots = new Map<string, Slot>();
  private listeners = new Set<() => void>();
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Goes up whenever an atlas arrives, fails or is dropped. */
  version = 0;

  constructor(readonly session: string) {}

  /** Calls `listener` whenever what `atlas` would answer has changed. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = () => this.version;

  /** True while an atlas is being fetched or about to be. */
  get busy() {
    for (const slot of this.slots.values()) if (slot.loading || (slot.wanted.size > 0 && slot.atlas)) return true;
    return false;
  }

  private changed() {
    this.version++;
    this.listeners.forEach((listener) => listener());
  }

  private slotFor(font: Font) {
    let slot = this.slots.get(font.entry);
    const identity = identityOf(font);
    if (!slot || slot.identity !== identity) {
      slot = { identity, id: font.id, loading: false, extra: new Set(), wanted: new Set(), absent: new Set() };
      this.slots.set(font.entry, slot);
      void this.load(font.entry, slot);
    }
    return slot;
  }

  /** The font's atlas, or nothing while it is on its way (or can't be had). Starts fetching it. */
  atlas(font: Font): GlyphAtlas | undefined {
    return this.slotFor(font).atlas;
  }

  /** The same with what is going on, for views that show it. */
  state(font: Font): FontState {
    const { atlas, loading, error } = this.slotFor(font);
    return { atlas, loading, error };
  }

  /**
   * A text needs these code points (already masked with the font's code
   * mask). Those not asked for before are fetched together shortly.
   */
  need(font: Font, codePoints: Iterable<number>) {
    const slot = this.slotFor(font);
    let added = false;
    for (const code of codePoints) {
      if (slot.atlas?.glyphs[code] || slot.extra.has(code) || slot.absent.has(code) || slot.wanted.has(code)) continue;
      slot.wanted.add(code);
      added = true;
    }
    if (added) this.schedule();
  }

  /**
   * Forgets every atlas. Call it when the project's fonts were changed on
   * the server (one added or deleted): a new font can take the place and the
   * name of an old one.
   */
  invalidate() {
    this.generation++;
    this.slots.clear();
    this.changed();
  }

  private schedule() {
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      for (const [entry, slot] of this.slots) {
        if (slot.wanted.size > 0 && !slot.loading && slot.atlas) void this.load(entry, slot);
      }
    }, 30);
  }

  private async load(entry: string, slot: Slot) {
    const generation = this.generation;
    const current = () => this.generation === generation && this.slots.get(entry) === slot;
    slot.loading = true;
    const asked = [...slot.wanted];
    slot.wanted.clear();
    for (const code of asked) {
      // Beyond what one request can name, a character goes without its glyph.
      if (slot.extra.size >= MOST_EXTRA) slot.absent.add(code);
      else slot.extra.add(code);
    }
    try {
      const answer = await getFontAtlasWith(this.session, slot.id, slot.extra);
      const image = await imageFrom(answer.atlas);
      if (!current()) return;
      for (const code of asked) if (!answer.glyphs[code]) slot.absent.add(code);
      slot.atlas = {
        image,
        height: answer.height,
        encoding: answer.encoding,
        missingAdvance: answer.missingAdvance,
        codeMask: answer.codeMask,
        glyphs: answer.glyphs,
        request: (code) => {
          if (slot.absent.has(code) || slot.extra.has(code) || slot.wanted.has(code)) return;
          if (!current()) return;
          slot.wanted.add(code);
          this.schedule();
        },
      };
      slot.error = undefined;
    } catch (error) {
      if (!current()) return;
      // The font keeps its stand-in (or the atlas it had).
      slot.error = error instanceof Error ? error.message : String(error);
      for (const code of asked) slot.absent.add(code);
    }
    slot.loading = false;
    this.changed();
    if (slot.wanted.size > 0) this.schedule();
  }
}

const stores = new Map<string, FontStore>();

/** The one store of a session's fonts, shared by every view that draws them. */
export function fontStoreFor(session: string): FontStore {
  let store = stores.get(session);
  if (!store) {
    // Sessions come and go (every reopened file is a new one); keep a few.
    if (stores.size >= 4) stores.delete(stores.keys().next().value as string);
    store = new FontStore(session);
    stores.set(session, store);
  }
  return store;
}

/** Forget a session's atlases after its fonts were added to or deleted from. */
export const invalidateFonts = (session: string) => stores.get(session)?.invalidate();
