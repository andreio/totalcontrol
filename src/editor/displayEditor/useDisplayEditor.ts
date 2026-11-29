import React from "react";
import { Catalog, CatalogComponent, DisplayComponent, DisplayPage, DisplayProject, Macro } from "./api";
import {
  Arrange,
  arrangeTarget,
  copiesFor,
  copyOfPage,
  deleteKeepingIds,
  Doc,
  docOf,
  EMPTY_DOC,
  freeIds,
  freeName,
  isPlaceholder,
  moveComponents,
  namePrefix,
  namesOn,
  newComponent,
  newPage,
  renamedPage,
  VariableShape,
  withComponents,
} from "./document";
import { propagateLayouts } from "./blocks/layout";
import { propagatedBlocks, propagateShared } from "./code/shared";
import { componentName, hasAttr, Rect, withEventCode, withValues } from "./model";

export type { Doc } from "./document";

/** What the main stage shows. */
export type View =
  | "page"
  | "macros"
  | "program"
  | "assets"
  | "ids"
  | "search"
  | "linked"
  | "flow"
  | "theme"
  | "layouts";

/** Where the user was; undo and redo go back there with the document. */
type Place = { view: View; pageIndex: number; selection: number[] };

type Snapshot = Place & { doc: Doc };

type State = Place & {
  project: DisplayProject | null;
  doc: Doc;
  saved: Doc;
  past: Snapshot[];
  future: Snapshot[];
  /** Edits with the same key as the previous one share an undo step. */
  editKey: string | null;
  /** Linked blocks whose other copies the last code edit rewrote; null if none. */
  propagated: { name: string; copies: number }[] | null;
};

/**
 * The result of a change: a new document, and optionally a new place.
 * `codeEdit` marks typing in event code, a macro or the startup script: the
 * other copies of a linked block follow it, in the same undo step.
 */
type Changed = { doc: Doc; codeEdit?: boolean } & Partial<Place>;

type Action =
  | { type: "loaded"; project: DisplayProject }
  | { type: "saved"; project: DisplayProject; keepHistory: boolean }
  | { type: "refreshed"; project: DisplayProject }
  | { type: "change"; apply: (state: State) => Changed | null; key?: string }
  | { type: "endEdit" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "revert" }
  | { type: "view"; view: View }
  | { type: "selectPage"; pageIndex: number; selection?: number[] }
  | { type: "select"; selection: number[] };

const HISTORY_LIMIT = 200;

const initialState: State = {
  project: null,
  doc: EMPTY_DOC,
  saved: EMPTY_DOC,
  past: [],
  future: [],
  editKey: null,
  propagated: null,
  view: "page",
  pageIndex: 0,
  selection: [],
};

const snapshot = ({ doc, view, pageIndex, selection }: State): Snapshot => ({
  doc,
  view,
  pageIndex,
  selection,
});

/** Keep the place valid for the document it is shown with. */
function settle(state: State): State {
  const pageIndex = Math.max(0, Math.min(state.pageIndex, state.doc.pages.length - 1));
  const count = state.doc.pages[pageIndex]?.components.length ?? 0;
  const selection = state.selection.filter((index) => index > 0 && index < count);
  const same =
    pageIndex === state.pageIndex && selection.length === state.selection.length;
  return same ? state : { ...state, pageIndex, selection };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "loaded": {
      const doc = docOf(action.project);
      return { ...initialState, project: action.project, doc, saved: doc };
    }
    case "saved": {
      // Take the server's version: it is what is in the file now. Keys are
      // only good for the version they came with, so after a save that moved
      // things around the older documents can't be gone back to.
      const doc = docOf(action.project);
      return settle({
        ...state,
        project: action.project,
        doc,
        saved: doc,
        past: action.keepHistory ? state.past : [],
        future: [],
        editKey: null,
      });
    }
    case "refreshed":
      // Pictures or fonts changed on the server; the document is as it was.
      return { ...state, project: action.project };
    case "change": {
      const changed = action.apply(state);
      if (!changed) return state;
      const sameStep = action.key !== undefined && action.key === state.editKey;
      const { doc: typed, codeEdit, ...place } = changed;
      if (typed === state.doc) return settle({ ...state, ...place });
      // Linked code (code/shared.ts): what was typed in one copy goes to the others.
      const linked = codeEdit ? propagateShared(state.doc, typed) : typed;
      const propagated = linked === typed ? [] : propagatedBlocks(typed, linked);
      // Pages that share a layout (blocks/layout.ts): an edit of a shared
      // component on one page goes to the others, in the same undo step.
      const doc = propagateLayouts(state.doc, linked);
      return settle({
        ...state,
        ...place,
        doc,
        past: sameStep ? state.past : [...state.past, snapshot(state)].slice(-HISTORY_LIMIT),
        future: [],
        editKey: action.key ?? null,
        propagated: propagated.length > 0 ? propagated : null,
      });
    }
    case "endEdit":
      return state.editKey === null && state.propagated === null
        ? state
        : { ...state, editKey: null, propagated: null };
    case "undo": {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return settle({
        ...state,
        ...previous,
        past: state.past.slice(0, -1),
        future: [snapshot(state), ...state.future],
        editKey: null,
        propagated: null,
      });
    }
    case "redo": {
      const [next, ...future] = state.future;
      if (!next) return state;
      return settle({
        ...state,
        ...next,
        past: [...state.past, snapshot(state)],
        future,
        editKey: null,
        propagated: null,
      });
    }
    case "revert":
      if (state.doc === state.saved) return state;
      return settle({
        ...state,
        doc: state.saved,
        past: [...state.past, snapshot(state)].slice(-HISTORY_LIMIT),
        future: [],
        editKey: null,
      });
    case "view":
      return state.view === action.view ? state : { ...state, view: action.view, editKey: null };
    case "selectPage":
      return settle({
        ...state,
        view: "page",
        pageIndex: action.pageIndex,
        selection: action.selection ?? [],
        editKey: null,
      });
    case "select":
      return settle({ ...state, selection: action.selection, editKey: null });
  }
}

/** A change to the page being shown. */
const onPage =
  (change: (page: DisplayPage, state: State) => (Partial<Place> & { page: DisplayPage }) | null) =>
  (state: State): Changed | null => {
    const page = state.doc.pages[state.pageIndex];
    if (!page) return null;
    const changed = change(page, state);
    if (!changed) return null;
    const { page: next, ...place } = changed;
    return {
      ...place,
      doc: { ...state.doc, pages: state.doc.pages.map((p, i) => (i === state.pageIndex ? next : p)) },
    };
  };

const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

/** A page with new components added and selected: at the end, or first in its free ids. */
function withCopies(page: DisplayPage, copies: DisplayComponent[], intoFreeIds?: boolean) {
  const slots = intoFreeIds ? freeIds(page).slice(0, copies.length) : [];
  const components = page.components.slice();
  slots.forEach((slot, i) => (components[slot] = copies[i]));
  const rest = copies.slice(slots.length);
  return {
    page: withComponents(page, [...components, ...rest]),
    selection: [...slots, ...range(components.length, rest.length)],
  };
}

export function useDisplayEditor() {
  const [state, dispatch] = React.useReducer(reducer, initialState);

  const actions = React.useMemo(() => {
    const change = (apply: (state: State) => Changed | null, key?: string) =>
      dispatch({ type: "change", apply, key });

    return {
      /** Change one component of the page being shown. */
      editComponent(
        index: number,
        edit: (component: DisplayComponent) => DisplayComponent,
        key?: string
      ) {
        change(
          onPage((page) => {
            const components = page.components.map((c, i) => (i === index ? edit(c) : c));
            // The page's name is the name of its own component.
            const name = index === 0 ? componentName(components[0]) : page.name;
            return { page: { ...page, name, components } };
          }),
          key && `c/${index}/${key}`
        );
      },

      /** Typing in the code of an event of a component on the page being shown. */
      editEventCode(index: number, section: string, code: string) {
        change((state) => {
          const changed = onPage((page) => ({
            page: {
              ...page,
              components: page.components.map((c, i) => (i === index ? withEventCode(c, section, code) : c)),
            },
          }))(state);
          return changed && { ...changed, codeEdit: true };
        }, `c/${index}/event:${section}`);
      },

      /** Change several components of the page being shown in one step. */
      editComponents(
        indexes: number[],
        edit: (component: DisplayComponent, index: number) => DisplayComponent,
        key?: string
      ) {
        const picked = new Set(indexes);
        change(
          onPage((page) => ({
            page: {
              ...page,
              components: page.components.map((c, i) => (i > 0 && picked.has(i) ? edit(c, i) : c)),
            },
          })),
          key
        );
      },

      /** Place components; only x, y, w and h change. */
      setRects(rects: { index: number; rect: Rect }[], key?: string) {
        const byIndex = new Map(rects.map((r) => [r.index, r.rect]));
        change(
          onPage((page) => ({
            page: {
              ...page,
              components: page.components.map((c, i) => {
                const rect = byIndex.get(i);
                return rect && hasAttr(c, "x") ? withValues(c, rect) : c;
              }),
            },
          })),
          key
        );
      },

      /**
       * Add a new component of a catalog type and select it. It goes to the
       * end of the page, a new highest id, so that no existing id moves; or
       * into `slot`, an id a deleted component left free.
       */
      insertComponent(entry: CatalogComponent, rect?: Partial<Rect>, slot?: number | null) {
        change(
          onPage((page) => {
            // The server's own prefix where it gives one, else the editor's usual one for the type.
            const name = freeName(entry.prefix || namePrefix(entry.typeName), namesOn(page));
            const component = newComponent(entry, name, rect);
            const free = slot != null && page.components[slot] && isPlaceholder(page.components[slot]);
            return free
              ? {
                  page: withComponents(page, page.components.map((c, i) => (i === slot ? component : c))),
                  selection: [slot],
                }
              : {
                  page: withComponents(page, [...page.components, component]),
                  selection: [page.components.length],
                };
          })
        );
      },

      /**
       * Add copies of components (from this page or another) at the front and
       * select them: the new ones are at page.components.length onwards. With
       * `intoFreeIds` the copies take the ids deleted components left free,
       * lowest first, and only the ones left over go to the end.
       */
      addCopies(
        components: DisplayComponent[],
        offset?: { x: number; y: number },
        key?: string,
        intoFreeIds?: boolean
      ) {
        if (components.length === 0) return;
        change(
          onPage((page) => withCopies(page, copiesFor(page, components, offset), intoFreeIds)),
          key
        );
      },

      /** Copies of components of the page being shown; see addCopies. */
      duplicateComponents(
        indexes: number[],
        offset?: { x: number; y: number },
        key?: string,
        intoFreeIds?: boolean
      ) {
        change(
          onPage((page) => {
            const originals = [...indexes]
              .sort((a, b) => a - b)
              .filter((i) => i > 0 && i < page.components.length)
              .map((i) => page.components[i]);
            if (originals.length === 0) return null;
            return withCopies(page, copiesFor(page, originals, offset), intoFreeIds);
          }),
          key
        );
      },

      /**
       * Delete components without moving anybody's id: each leaves a
       * placeholder (built like `variable`, a Variable) that keeps its
       * position, except at the end of the page.
       */
      deleteComponents(indexes: number[], variable: VariableShape) {
        const picked = new Set(indexes.filter((i) => i > 0));
        if (picked.size === 0) return;
        change(
          onPage((page) => ({
            page: withComponents(page, deleteKeepingIds(page.components, picked, variable)),
            selection: [],
          }))
        );
      },

      /** Take the free ids out of the page. Every component after one gets a lower id. */
      compactIds() {
        change(
          onPage((page) => {
            const components = page.components.filter((c, i) => i === 0 || !isPlaceholder(c));
            if (components.length === page.components.length) return null;
            return { page: withComponents(page, components), selection: [] };
          })
        );
      },

      /** Put components before what is now at `before`; the order is the drawing order. */
      reorderComponents(indexes: number[], before: number) {
        change(
          onPage((page) => {
            const { components, moved } = moveComponents(page.components, indexes, before);
            if (components.every((c, i) => c === page.components[i])) return null;
            return { page: withComponents(page, components), selection: moved };
          })
        );
      },

      arrangeComponents(indexes: number[], how: Arrange) {
        if (indexes.length === 0) return;
        change(
          onPage((page) => {
            const before = arrangeTarget(page.components.length, indexes, how);
            const { components, moved } = moveComponents(page.components, indexes, before);
            if (components.every((c, i) => c === page.components[i])) return null;
            return { page: withComponents(page, components), selection: moved };
          })
        );
      },

      addPage(template: string, catalog: Catalog | null) {
        change((state) => ({
          doc: { ...state.doc, pages: [...state.doc.pages, newPage(state.doc, catalog, template)] },
          view: "page",
          pageIndex: state.doc.pages.length,
          selection: [],
        }));
      },

      duplicatePage(index: number) {
        change((state) => {
          const page = state.doc.pages[index];
          if (!page) return null;
          // At the end, a new highest page id: no existing page's id moves.
          const pages = [...state.doc.pages, copyOfPage(state.doc, page)];
          return { doc: { ...state.doc, pages }, view: "page", pageIndex: pages.length - 1, selection: [] };
        });
      },

      deletePage(index: number) {
        change((state) => {
          if (state.doc.pages.length <= 1 || !state.doc.pages[index]) return null;
          const pageIndex =
            state.pageIndex > index || state.pageIndex === state.doc.pages.length - 1
              ? Math.max(0, state.pageIndex - 1)
              : state.pageIndex;
          return {
            doc: { ...state.doc, pages: state.doc.pages.filter((_, i) => i !== index) },
            pageIndex,
            selection: [],
          };
        });
      },

      /** Put the page at `from` before what is now at `before`. Page order is the page ids. */
      movePage(from: number, before: number) {
        change((state) => {
          const to = before > from ? before - 1 : before;
          if (to === from || !state.doc.pages[from]) return null;
          const pages = state.doc.pages.slice();
          const [page] = pages.splice(from, 1);
          pages.splice(to, 0, page);
          const shown = state.doc.pages[state.pageIndex];
          return { doc: { ...state.doc, pages }, pageIndex: pages.indexOf(shown) };
        });
      },

      renamePage(index: number, name: string) {
        change((state) => ({
          doc: {
            ...state.doc,
            pages: state.doc.pages.map((p, i) => (i === index ? renamedPage(p, name) : p)),
          },
        }));
      },

      /**
       * Take a document changed elsewhere (a replace across the project, a
       * refactor, a block operation) as one undo step. Calls with the same
       * `key` share a step until the edit ends; `place` also moves the selection.
       */
      applyDoc(doc: Doc, key?: string, place?: { selection?: number[]; pageIndex?: number; view?: View }) {
        change(() => ({ doc, ...place }), key);
      },

      editProgram(program: string) {
        change((state) => ({ doc: { ...state.doc, program }, codeEdit: true }), "program");
      },

      editMacros(macros: Macro[], key?: string) {
        change((state) => {
          // Typing in a macro's code: the same macros, by name and order, as before.
          const before = state.doc.macros;
          const codeEdit =
            before !== null && before.length === macros.length && before.every((m, i) => m.name === macros[i].name);
          return { doc: { ...state.doc, macros }, codeEdit };
        }, key && `macro/${key}`);
      },
    };
  }, []);

  const page = state.doc.pages[state.pageIndex] as DisplayPage | undefined;
  return {
    ...state,
    ...actions,
    page,
    /** The component the inspector shows: the last one selected, or the page itself. */
    selected: state.selection[state.selection.length - 1] ?? 0,
    dirty: state.doc !== state.saved,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    dispatch,
  };
}

export type DisplayEditor = ReturnType<typeof useDisplayEditor>;
