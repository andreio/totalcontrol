// Client for hmi-server (tools/nextion-hmi/hmi-server in the firmware repo),
// which reads, writes, compiles and uploads the Nextion display project.

export const HMI_SERVER: string =
  import.meta.env.VITE_HMI_SERVER ?? "http://127.0.0.1:8377";

export type Attribute =
  | { name: string; kind: "text"; value: string }
  | { name: string; kind: "int"; value: number; min: number; max: number };

export type EventCode = { section: string; label: string; code: string };

export type DisplayComponent = {
  /**
   * Identifies the component within the project version it came with
   * ("<page key>#<index at load>"); null for one created here and not saved yet.
   */
  key?: string | null;
  type: number;
  typeName: string;
  attributes: Attribute[];
  events: EventCode[];
};

/** A global event, run from any code with `call name` (editor 1.68.2+). */
export type Macro = { name: string; code: string };

export type DisplayPage = {
  /** The page's entry name ("0.pa"); null for a page created here and not saved yet. */
  key?: string | null;
  entry: string;
  name: string;
  /**
   * Only on a page created here: what the server builds it from. With a system
   * template (a keyboard page) `components` holds just a stand-in page
   * component until the save brings the real ones back.
   */
  template?: string;
  /** components[0] is the page itself. */
  components: DisplayComponent[];
};

export type Picture = {
  id: number;
  entry: string;
  extension?: string;
  width: number | null;
  height: number | null;
  available: boolean;
  /**
   * The name of the file it was imported from, from servers that say. Only a
   * PNG added through hmi-server carries one (the name is kept inside the
   * stored PNG); pictures imported in Nextion Editor, and JPEG, BMP and GIF
   * files, have none.
   */
  fileName?: string;
  /** True for the stand-in a deleted picture leaves so that later picture ids stay. */
  free?: boolean;
};

export type Font = {
  id: number;
  entry: string;
  name: string;
  encoding?: string;
  height: number | null;
  /** How many glyphs the font holds, from servers that say. */
  glyphs?: number;
};

export type DisplayProject = {
  /** The server's working copy of the opened file. */
  session: string;
  name: string;
  /** Goes up with every save. */
  version: number;
  model: string;
  editorVersion: number;
  width: number;
  height: number;
  pages: DisplayPage[];
  program: string;
  /** null if the project was saved by an editor without macros. */
  macros: Macro[] | null;
  pictures: Picture[];
  fonts: Font[];
};

export type ServerStatus = {
  canCompile: boolean;
  canUpload: boolean;
  /** The server can create, delete and reorder pages and components. */
  structural?: boolean;
  /** The server can add, replace and delete pictures / fonts. */
  pictures?: boolean;
  fonts?: boolean;
  /** `GET /api/font` answers with a glyph atlas. */
  fontAtlas?: boolean;
  /** `GET /api/firmware` answers. */
  firmware?: boolean;
  /** Deleting a picture keeps the ids of the later ones (it leaves a stand-in). */
  stablePictureIds?: boolean;
};

/** A kind of component that can be added, with the editor's defaults. */
export type CatalogComponent = {
  type: number;
  typeName: string;
  label: string;
  /** What new ones are named with, before a number: "t", "bt". Older servers don't send it. */
  prefix?: string;
  /** A coarse family for the insert palette: "display", "input", "media", "logic", ... */
  group: string;
  /** False for components with no place on the screen (timer, variable). */
  visual: boolean;
  attributes: Attribute[];
  events: EventCode[];
};

export type PageTemplate = {
  template: string;
  label: string;
  system: boolean;
  /**
   * For a keyboard page: the number a component's `key` attribute takes to
   * use it (0 for pages that aren't keyboards; 255 in `key` means none).
   */
  keyboard?: number;
};

export type Catalog = { components: CatalogComponent[]; pages: PageTemplate[] };

/** What a save sends for one page; see dev/CONTRACT.md, "Save, structural". */
export type SavedPage = {
  key: string | null;
  /** Older servers find the page by this. */
  entry: string;
  name: string;
  template?: string;
  components: (DisplayComponent & { key: string | null })[] | null;
};

export type FontAtlas = {
  height: number;
  glyphs: Record<string, { x: number; y: number; w: number; h: number; advance: number }>;
  /** A data: URL of a PNG with white glyphs, alpha = coverage. */
  atlas: string;
};

export type Job = {
  id: number;
  kind: "compile" | "upload";
  running: boolean;
  ok: boolean | null;
  log: string;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The rest of what the server answered, beside `error`. */
    readonly data: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

/**
 * A page or component whose id a save moves. Ids are positions, and firmware
 * talking to the display hard-codes them. `component` is null for a page id.
 */
export type IdChange = { page: string; component: string | null; from: number; to: number };

/** The id changes a refused save (409) would have made, or null if it was refused for something else. */
export const refusedIdChanges = (error: unknown): IdChange[] | null =>
  error instanceof ApiError && error.status === 409 && Array.isArray(error.data.idChanges)
    ? (error.data.idChanges as IdChange[])
    : null;

/** The server no longer has the session, for example after a restart. */
export const isSessionGone = (error: unknown) =>
  error instanceof ApiError && error.status === 410;

async function send(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(HMI_SERVER + path, init);
  } catch {
    throw new ApiError("hmi-server is not running", 0);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(
      data.error ?? `hmi-server answered ${response.status}`,
      response.status,
      data
    );
  }
  return response;
}

const get = async <T>(path: string) => (await send(path)).json() as Promise<T>;

const post = async <T>(path: string, body: unknown) =>
  (
    await send(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  ).json() as Promise<T>;

export const getStatus = () => get<ServerStatus>("/api/status");

declare global {
  interface Window {
    /**
     * Development only: a stand-in for `GET /api/catalog`, so the structural
     * UI can be tried against a server that can't make structural changes.
     */
    __hmiMockCatalog?: Catalog;
  }
}

/**
 * What can be added to the project. `preview` is true when the catalog is the
 * development stand-in: structural edits can then be made and undone, but not
 * saved. Null when there is no catalog at all.
 */
export async function getCatalog(
  session: string,
  status: ServerStatus
): Promise<{ catalog: Catalog; preview: boolean } | null> {
  if (status.structural) {
    return { catalog: await get<Catalog>(`/api/catalog?session=${session}`), preview: false };
  }
  const mock = import.meta.env.DEV ? window.__hmiMockCatalog : undefined;
  return mock ? { catalog: mock, preview: true } : null;
}

/** Hand the server a project file; it keeps a working copy for the session. */
export const openProject = async (name: string, data: Blob) =>
  (
    await send(`/api/open?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: data,
    })
  ).json() as Promise<DisplayProject>;

export type SaveAnswer = {
  changes: string[];
  backup: string | null;
  project: DisplayProject;
  /** Ids the save moved; empty unless it was sent with `allowIdChanges`. */
  idChanges?: IdChange[];
  /** Things the save could not put right by itself, such as code that still names a renamed page. */
  warnings?: string[];
};

/**
 * A save that would move the id of an existing page or component is refused
 * with 409 and the list (see `refusedIdChanges`); send it again with
 * `allowIdChanges` only once the user has agreed to that list.
 */
export const saveProject = (
  session: string,
  pages: SavedPage[],
  program: string,
  macros: Macro[] | null,
  allowIdChanges = false
) =>
  post<SaveAnswer>("/api/save", {
    session,
    pages,
    program,
    macros,
    ...(allowIdChanges ? { allowIdChanges: true } : {}),
  });

/** The working copy as it should be written back to disk. */
export const getProjectFile = async (session: string) =>
  (await send(`/api/file?session=${session}`)).blob();

export const startCompile = (session: string) =>
  post<Job>("/api/compile", { session });

export const startUpload = (session: string) =>
  post<Job>("/api/upload", { session });

export const getJob = (id: number) => get<Job>(`/api/job?id=${id}`);

// A picture's address stays the same when the picture behind it is replaced
// or renumbered, so each such change gives the session's addresses a new tail.
const pictureRevisions = new Map<string, number>();

const pictureRevision = (session: string) => pictureRevisions.get(session) ?? 0;

const picturesChanged = (session: string) => pictureRevisions.set(session, pictureRevision(session) + 1);

export const pictureUrl = (project: DisplayProject, id: number) => {
  const revision = pictureRevision(project.session);
  return `${HMI_SERVER}/api/picture?session=${project.session}&id=${id}${revision ? `&r=${revision}` : ""}`;
};

// ---- pictures and fonts ------------------------------------------------------
// These change the server's working copy at once, outside the document and its
// undo, and answer with the new project. They need `status.pictures` /
// `status.fonts` / `status.fontAtlas`; without it the server answers 501.

export type ProjectAnswer = {
  project: DisplayProject;
  /** The id of the picture or font that was added or replaced. */
  id?: number;
  /** After a delete: what it left for the user to put right (code is not rewritten). */
  warnings?: string[];
  /** After `compactPictures`: the pictures whose id it moved. */
  idChanges?: PictureIdChange[];
};

/** A picture whose id moves. `picture` is its file name, or its size ("480x272") if it has none. */
export type PictureIdChange = { picture: string; from: number; to: number };

/** The picture ids a refused `compactPictures` (409) would have moved, or null if it was refused for something else. */
export const refusedPictureIdChanges = (error: unknown): PictureIdChange[] | null =>
  error instanceof ApiError && error.status === 409 && Array.isArray(error.data.idChanges)
    ? (error.data.idChanges as PictureIdChange[])
    : null;

const changingPictures = async (session: string, answer: Promise<ProjectAnswer>) => {
  const result = await answer;
  picturesChanged(session);
  return result;
};

/**
 * `id` null adds a picture, otherwise replaces that one (a free id can be
 * replaced like any other). `rgba` is width*height*4 bytes.
 */
export const putPicture = (
  session: string,
  picture: {
    id: number | null;
    /**
     * With `id` null: take the lowest free picture id if there is one, instead
     * of a new highest id (needs `status.stablePictureIds`; older servers append).
     */
    reuseFree?: boolean;
    fileName: string;
    /** base64 of the file as chosen. */
    file: string;
    width: number;
    height: number;
    /** base64 of the decoded pixels. */
    rgba: string;
  }
) => changingPictures(session, post<ProjectAnswer>("/api/picture", { session, ...picture }));

/**
 * Refused with 409 while something still shows it, unless `force`; the
 * message then ends with the users ("... is still used by: main.b0.pic, ...").
 *
 * With `status.stablePictureIds` no other picture moves: the deleted one is
 * replaced by a 1x1 stand-in (`free` in the listing), or really removed if it
 * was the last, and no attribute is rewritten. On older servers later
 * pictures move down one id, and the attributes that named them follow.
 */
export const deletePicture = (session: string, id: number, force = false) =>
  changingPictures(session, post<ProjectAnswer>("/api/picture/delete", { session, id, force }));

/**
 * Takes the free picture ids out, which moves every picture after the first
 * of them. Refused with 409 and the list (see `refusedPictureIdChanges`)
 * unless `allowIdChanges`; send that only once the user has agreed to the
 * list. Attributes follow the pictures; code and firmware are not rewritten
 * (`warnings` lists the code). Needs `status.stablePictureIds`.
 */
export const compactPictures = (session: string, allowIdChanges = false) =>
  changingPictures(
    session,
    post<ProjectAnswer>("/api/picture/compact", {
      session,
      ...(allowIdChanges ? { allowIdChanges: true } : {}),
    })
  );

/** `file` is the base64 of a .zi: one made here (fonts/generate) or by Nextion Editor's font generator. */
export const addFont = (session: string, fileName: string, file: string) =>
  post<ProjectAnswer>("/api/font", { session, fileName, file });

export const deleteFont = (session: string, id: number, force = false) =>
  post<ProjectAnswer>("/api/font/delete", { session, id, force });

export const getFontAtlas = (session: string, id: number) =>
  get<FontAtlas>(`/api/font?session=${session}&id=${id}`);

// ---- what the firmware expects of the display ---------------------------------
// Read by the server from the controller's sources (dev/CONTRACT.md, "Firmware").
// Read only: nothing here changes the firmware.

export type SourceRef = { file: string; line: number };

/** One enum entry: a page id or a component id the firmware names. */
export type FirmwareId = {
  name: string;
  value: number;
  at: SourceRef;
  /** The enum it belongs to (`NEXTION_BUTTONS`); empty for an unnamed enum. */
  enum?: string;
};

export type FirmwareTouch = FirmwareId & {
  /** Where the firmware reacts to this touch (`case NAME:`); empty if nowhere. */
  handledAt: SourceRef[];
  /** Page enum names it is limited to there (`pageNumber == MAIN_PAGE`); empty means any page. */
  pages: string[];
};

/** Something the firmware sends to the display. */
export type FirmwareCommand = {
  at: SourceRef;
  /** The format as written: `r%d.picc=%d`, `page %d`. */
  format: string;
  kind: "page" | "set" | "other";
  /** For "set": the component name pattern (`r%d`) and the attribute (`picc`). */
  target?: string;
  attribute?: string;
  /** The call's arguments as written (`index, toggled ? 3 : 2`). */
  args: string;
  /**
   * The numbers the command can put after the `=` (or after `page`), where
   * the server could read them off the call: [3, 2] for the line above.
   * Empty when it can't tell.
   */
  values?: number[];
};

export type FirmwareInfo = {
  /** False when the server has no firmware sources to read; the lists are then empty. */
  available: boolean;
  /** The folder it read, for display. */
  root?: string;
  pages: FirmwareId[];
  touches: FirmwareTouch[];
  commands: FirmwareCommand[];
};

/** Needs `status.firmware`; older servers answer 404. */
export const getFirmware = () => get<FirmwareInfo>("/api/firmware");

export const tftUrl = (project: DisplayProject) =>
  `${HMI_SERVER}/api/tft?session=${project.session}&v=${project.version}`;

// ---- new project and device settings -------------------------------------------
// dev/CONTRACT.md, "New project and device settings". They need a server that
// says `newProject` in its status; older ones answer 404.

/** One display model Nextion Editor offers, as its New dialog words it. */
export type DisplayModel = {
  /** The part number: "NX4827P043_011". */
  name: string;
  id: number;
  series: string;
  seriesCode: number;
  /** The diagonal in inches, as text: "4.3". */
  inch: string;
  /** The resolution at direction 0. */
  width: number;
  height: number;
  flash: string;
  /** Bytes. */
  ram: number;
  frequency: string;
};

export type DisplaySeries = { code: number; name: string; note: string; models: DisplayModel[] };

export type DisplayEncoding = {
  name: string;
  code: number;
  /** One byte is one character, so text typed in the pane is stored as typed. */
  exact: boolean;
  note: string;
};

export type ModelCatalog = {
  /** The Nextion Editor version the table was read from. */
  editor: string;
  series: DisplaySeries[];
  directions: number[];
  encodings: DisplayEncoding[];
  defaults: { direction: number; encoding: string };
  /** What `starterFont` adds to a new project; null if this server has none. */
  starterFont: { name: string; height: number; encoding: string } | null;
};

export type DeviceSettings = {
  /** Null for a model id the server's table doesn't have. */
  model: DisplayModel | null;
  modelId: number;
  series: string | null;
  direction: number | null;
  encoding: string | null;
  width: number | null;
  height: number | null;
};

export type DeviceChange = { model?: string; direction?: number; encoding?: string };

export type DeviceAnswer = {
  /** The settings after the change (with `preview`: as they would be). */
  device: DeviceSettings;
  /** Sentences on what the change does. */
  changes: string[];
  /** Sentences on what it leaves for the user to put right. */
  warnings: string[];
  /** The project after the change; absent with `preview`. */
  project?: DisplayProject;
};

export const canNewProject = (status: ServerStatus | null) =>
  Boolean((status as (ServerStatus & { newProject?: boolean }) | null)?.newProject);

export const getModels = () => get<ModelCatalog>("/api/models");

/** Creates a project on the server and opens it as a session; `getProjectFile` then gives its bytes. */
export const createProject = (options: {
  name: string;
  model: string;
  direction: number;
  encoding: string;
  starterFont: boolean;
}) => post<DisplayProject>("/api/new", options);

/**
 * Changes the session's display model, direction and/or encoding. It changes
 * the server's working copy at once, outside the document and its undo, like
 * the picture calls. With `preview` nothing changes and the answer says what
 * would; with an empty `change` it just reads the settings.
 */
export const changeDevice = (session: string, change: DeviceChange, preview = false) =>
  post<DeviceAnswer>("/api/device", { session, ...change, ...(preview ? { preview: true } : {}) });
