import React from "react";
import { LoaderCircle, TriangleAlert } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { createProject, DisplayModel, getProjectFile, ModelCatalog } from "../../api";
import {
  canPickNewFile,
  discardNewFile,
  downloadFile,
  pickNewProjectFile,
  writeProjectFile,
} from "../../projectFile";
import { DisplayPreview } from "./DisplayPreview";
import { fileNameFor, screenSize } from "./models";
import { ModelPicker } from "./ModelPicker";
import { DirectionField, EncodingField } from "./SettingsFields";

type Props = {
  catalog: ModelCatalog;
  /** Said above the buttons when creating a project closes one with unsaved changes. */
  unsaved: string | null;
  onClose: () => void;
  /** The new file is written (or downloaded): open it. */
  onCreated: (file: File, handle: FileSystemFileHandle | null) => Promise<void>;
};

const LAST_MODEL_KEY = "displayEditor.newProject.model";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * A new project in three choices: which display, which way up, which
 * letters. Create asks where the file goes and opens it.
 */
export const NewProjectDialog = ({ catalog, unsaved, onClose, onCreated }: Props) => {
  const all = React.useMemo(() => catalog.series.flatMap((s) => s.models), [catalog]);
  const [model, setModel] = React.useState<DisplayModel | null>(
    () => all.find((m) => m.name === localStorage.getItem(LAST_MODEL_KEY)) ?? null
  );
  const [direction, setDirection] = React.useState(catalog.defaults.direction);
  const [encoding, setEncoding] = React.useState(catalog.defaults.encoding);
  const [name, setName] = React.useState("display");
  const [starterFont, setStarterFont] = React.useState(catalog.starterFont !== null);
  const [busy, setBusy] = React.useState<"where" | "creating" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const fileName = fileNameFor(name);
  const inPlace = canPickNewFile();

  const create = async () => {
    if (!model || busy) return;
    setError(null);
    let handle: FileSystemFileHandle | null = null;
    let written = false;
    try {
      if (inPlace) {
        // First thing in the click: the browser only asks for a user's own action.
        setBusy("where");
        handle = await pickNewProjectFile(fileName);
        if (!handle) return;
      }
      setBusy("creating");
      const project = await createProject({
        name: handle?.name ?? fileName,
        model: model.name,
        direction,
        encoding,
        starterFont: starterFont && catalog.starterFont !== null,
      });
      const data = await getProjectFile(project.session);
      localStorage.setItem(LAST_MODEL_KEY, model.name);
      if (handle) {
        await writeProjectFile(handle, data);
        written = true;
        await onCreated(await handle.getFile(), handle);
      } else {
        downloadFile(data, project.name);
        await onCreated(new File([data], project.name), null);
      }
      onClose();
    } catch (problem) {
      if (handle && !written) await discardNewFile(handle);
      setError(errorText(problem));
    } finally {
      setBusy(null);
    }
  };

  const [wide, high] = model ? screenSize(model, direction) : [0, 0];
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent data-new-project className="max-h-[92vh] max-w-[940px] gap-0 p-0">
        <div className="shrink-0 border-b border-slate-800 px-5 py-4">
          <DialogTitle>New project</DialogTitle>
          <DialogDescription className="mt-1">
            Choose the display it is for. It starts with one empty page of the screen's size and Nextion Editor's
            usual startup script, and it stays an ordinary .HMI file that Nextion Editor opens too.
          </DialogDescription>
        </div>
        <div className="grid h-[min(640px,66vh)] min-h-0 grid-cols-[minmax(0,1fr)_340px] overflow-hidden">
          <ModelPicker
            catalog={catalog}
            value={model?.name ?? null}
            onChange={setModel}
            autoFocus
            className="h-full border-r border-slate-800 p-4"
          />
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
            <DisplayPreview model={model} direction={direction} />
            <DirectionField catalog={catalog} model={model} value={direction} onChange={setDirection} />
            <EncodingField catalog={catalog} value={encoding} onChange={setEncoding} />
            <div>
              <label className="text-xs font-medium text-slate-300" htmlFor="new-project-name">
                Name
              </label>
              <div className="mt-1.5 flex h-8 items-center rounded-md border border-slate-700 bg-slate-950 pr-2 focus-within:border-sky-500">
                <input
                  id="new-project-name"
                  data-project-name
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  spellCheck={false}
                  className="min-w-0 flex-1 bg-transparent px-2 text-[13px] text-slate-100 outline-none"
                />
                <span className="shrink-0 font-mono text-xs text-slate-500">.HMI</span>
              </div>
            </div>
            {catalog.starterFont && (
              <label className="flex cursor-pointer items-start gap-2 text-xs leading-relaxed text-slate-400">
                <input
                  type="checkbox"
                  data-starter-font
                  checked={starterFont}
                  onChange={(event) => setStarterFont(event.target.checked)}
                  className="mt-0.5 size-3.5 accent-sky-500"
                />
                <span>
                  <span className="text-slate-200">Put in a small font</span> ({catalog.starterFont.height} pixels,
                  English letters and digits, from Nextion Editor's keyboards). A project can't show text without a
                  font; add your own under Pictures and fonts.
                </span>
              </label>
            )}
          </div>
        </div>
        <div className="shrink-0 border-t border-slate-800 px-5 py-3">
          {error && (
            <p data-new-project-error role="alert" className="mb-2 flex items-start gap-2 text-xs leading-relaxed text-red-300">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>Not created: {error}</span>
            </p>
          )}
          {unsaved && (
            <p data-new-project-unsaved className="mb-2 flex items-start gap-2 text-xs leading-relaxed text-amber-200">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{unsaved}</span>
            </p>
          )}
          <div className="flex items-center gap-3">
            <p data-new-project-summary className="min-w-0 flex-1 truncate text-xs text-slate-400">
              {model ? (
                <>
                  <span className="font-mono text-slate-200">{fileName}</span> for {model.name}: {model.series}{" "}
                  {model.inch}″, {wide} × {high} at {direction}°, text in {encoding}
                </>
              ) : (
                "No display chosen yet."
              )}
            </p>
            <button
              data-action="cancel-new-project"
              disabled={busy !== null}
              onClick={onClose}
              className="h-8 shrink-0 rounded-md border border-slate-700 px-3 text-[13px] font-medium text-slate-200 outline-none hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-sky-400 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              data-action="create-project"
              disabled={!model || busy !== null}
              onClick={create}
              className="flex h-8 shrink-0 items-center gap-2 rounded-md bg-sky-500 px-3 text-[13px] font-medium text-white outline-none hover:bg-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300 disabled:opacity-50"
            >
              {busy && <LoaderCircle className="size-3.5 animate-spin" />}
              {busy === "where" ? "Choosing where…" : busy === "creating" ? "Creating…" : inPlace ? "Create…" : "Create and download"}
            </button>
          </div>
          {!inPlace && (
            <p className="mt-2 text-xs text-slate-500">
              This browser can't write files in place: the new file is downloaded, and so is every later save.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
