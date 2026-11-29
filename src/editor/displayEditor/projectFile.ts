// Opening and writing the project file from the browser.
//
// With the File System Access API (Chrome, Edge) the pane keeps a handle to
// the opened file and saves in place. Elsewhere it falls back to a plain file
// input, and a save downloads the new file instead.

type PickerOptions = {
  types?: { description: string; accept: Record<string, string[]> }[];
};

type PickerWindow = Window & {
  showOpenFilePicker?: (options?: PickerOptions) => Promise<FileSystemFileHandle[]>;
};

type Mode = { mode: "read" | "readwrite" };

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (mode: Mode) => Promise<PermissionState>;
  requestPermission?: (mode: Mode) => Promise<PermissionState>;
};

export type PickedFile = { file: File; handle: FileSystemFileHandle | null };

export const canSaveInPlace = () =>
  typeof (window as PickerWindow).showOpenFilePicker === "function";

/** Ask for a .HMI file. Resolves to null if the dialog is cancelled. */
export async function pickProjectFile(): Promise<PickedFile | null> {
  const picker = (window as PickerWindow).showOpenFilePicker;
  if (picker) {
    try {
      const [handle] = await picker({
        types: [
          {
            description: "Nextion project",
            accept: { "application/octet-stream": [".HMI", ".hmi"] },
          },
        ],
      });
      rememberHandle(handle);
      return { file: await handle.getFile(), handle };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return null;
      throw error;
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".HMI,.hmi";
    input.onchange = () => {
      const file = input.files?.[0];
      resolve(file ? { file, handle: null } : null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

type HandleItem = DataTransferItem & {
  getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
};

/**
 * The .HMI file dropped on the page, with a handle to save through where the
 * browser gives one. Resolves to null if what was dropped is something else.
 */
export async function droppedProjectFile(transfer: DataTransfer): Promise<PickedFile | null> {
  const item = Array.from(transfer.items).find((i) => i.kind === "file") as HandleItem | undefined;
  const file = item?.getAsFile();
  if (!item || !file || !/\.hmi$/i.test(file.name)) return null;
  // Both must be asked for before the first await: the items die with the event.
  const handle = await item.getAsFileSystemHandle?.().catch(() => null);
  if (handle?.kind === "file") {
    rememberHandle(handle as FileSystemFileHandle);
    return { file: await (handle as FileSystemFileHandle).getFile(), handle: handle as FileSystemFileHandle };
  }
  return { file, handle: null };
}

/** True once the user has allowed this kind of access to the file. */
export async function allow(handle: FileSystemFileHandle, mode: Mode["mode"]) {
  const file = handle as PermissionHandle;
  if (!file.queryPermission || !file.requestPermission) return true;
  if ((await file.queryPermission({ mode })) === "granted") return true;
  return (await file.requestPermission({ mode })) === "granted";
}

export async function writeProjectFile(handle: FileSystemFileHandle, data: Blob) {
  if (!(await allow(handle, "readwrite"))) {
    throw new Error("the browser was not allowed to write the file");
  }
  const writable = await handle.createWritable();
  await writable.write(data);
  await writable.close();
}

export function downloadFile(data: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(data);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

// ---- a place for a new project ---------------------------------------------------

type SaveWindow = Window & {
  showSaveFilePicker?: (
    options?: PickerOptions & { suggestedName?: string }
  ) => Promise<FileSystemFileHandle>;
};

/** Whether the browser can ask where to save a new file (and then keeps a handle to write through). */
export const canPickNewFile = () =>
  typeof (window as SaveWindow).showSaveFilePicker === "function";

/**
 * Ask where a new .HMI file goes. The browser creates the (empty) file and
 * the handle can be written without asking again. Resolves to null if the
 * dialog is cancelled or the browser has no such dialog. Call it straight
 * from a click: browsers only show the dialog for a user's action.
 */
export async function pickNewProjectFile(suggestedName: string): Promise<FileSystemFileHandle | null> {
  const picker = (window as SaveWindow).showSaveFilePicker;
  if (!picker) return null;
  try {
    const handle = await picker({
      suggestedName,
      types: [
        {
          description: "Nextion project",
          accept: { "application/octet-stream": [".HMI"] },
        },
      ],
    });
    rememberHandle(handle);
    return handle;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
}

/** Take back a file `pickNewProjectFile` made, where the browser can (it stays, empty, where it can't). */
export async function discardNewFile(handle: FileSystemFileHandle) {
  await (handle as FileSystemFileHandle & { remove?: () => Promise<void> }).remove?.().catch(() => undefined);
}

// ---- remember the last opened file across page reloads -----------------------
// File handles can be stored in IndexedDB; the browser asks for permission
// again when the handle is next used.

const DATABASE = "displayEditor";
const STORE = "handles";
const KEY = "lastProject";

const store = (mode: IDBTransactionMode) =>
  new Promise<IDBObjectStore>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () =>
      resolve(request.result.transaction(STORE, mode).objectStore(STORE));
    request.onerror = () => reject(request.error);
  });

function rememberHandle(handle: FileSystemFileHandle) {
  store("readwrite")
    .then((handles) => handles.put(handle, KEY))
    .catch(() => undefined); // only a convenience
}

export async function recallHandle(): Promise<FileSystemFileHandle | null> {
  try {
    const handles = await store("readonly");
    return await new Promise((resolve) => {
      const request = handles.get(KEY);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
