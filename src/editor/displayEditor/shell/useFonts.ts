import React from "react";
import { DisplayProject, Font, ServerStatus } from "../api";
import { FontProvider } from "../render";
import { FontState, fontStoreFor } from "../fonts/fontStore";

const noFont: FontProvider = () => undefined;
const noSubscription = () => () => undefined;
const zero = () => 0;

/**
 * The project's fonts as glyph atlases, for drawing text as the display
 * does. They are fetched when first drawn with and kept per session
 * (fonts/fontStore.ts); when a text needs a character an atlas lacks, a
 * fuller one is fetched.
 *
 * The function this returns is a new one whenever an atlas has arrived, so a
 * canvas that lists it among its effect's dependencies redraws by itself.
 * Fonts without an atlas (not arrived yet, a format the server can't decode,
 * a server without status.fontAtlas) answer nothing, and render.ts draws
 * them with a stand-in font.
 */
export function useFonts(
  project: Pick<DisplayProject, "session" | "fonts"> | null,
  status: Pick<ServerStatus, "fontAtlas"> | null
): FontProvider {
  const store = project && status?.fontAtlas ? fontStoreFor(project.session) : null;
  const version = React.useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getVersion ?? zero);
  const fonts = project?.fonts;
  return React.useMemo<FontProvider>(() => {
    if (!store || !fonts) return noFont;
    return (fontId) => {
      const font = fonts.find((f) => f.id === fontId);
      return font ? store.atlas(font) : undefined;
    };
    // `version` is what makes the provider new when an atlas arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, fonts, version]);
}

/** One font's atlas with what is going on around it, for views that show a font by itself. */
export function useFontAtlas(session: string, font: Font, enabled = true): FontState {
  const store = enabled ? fontStoreFor(session) : null;
  React.useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getVersion ?? zero);
  return store ? store.state(font) : { loading: false };
}
