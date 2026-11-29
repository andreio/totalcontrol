import React from "react";
import { Check, LoaderCircle, TriangleAlert } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { changeDevice, DeviceAnswer, DeviceChange, DeviceSettings, DisplayModel, DisplayProject, ModelCatalog } from "../../api";
import { DisplayPreview } from "./DisplayPreview";
import { ModelPicker } from "./ModelPicker";
import { DirectionField, EncodingField } from "./SettingsFields";

type Props = {
  catalog: ModelCatalog;
  project: DisplayProject;
  /** Unsaved edits in the document: they would be lost, so they are saved first. */
  dirty: boolean;
  saving: boolean;
  onSave: () => Promise<boolean>;
  /** The server changed the project. */
  onApplied: (project: DisplayProject) => void;
  onClose: () => void;
};

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const button =
  "flex h-8 shrink-0 items-center gap-2 rounded-md px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:opacity-50";

const Sentences = ({ answer }: { answer: DeviceAnswer }) => (
  <>
    {answer.changes.length > 0 && (
      <ul data-device-changes className="space-y-1 text-xs leading-relaxed text-slate-300">
        {answer.changes.map((text) => (
          <li key={text} className="flex gap-2">
            <span className="mt-[7px] size-1 shrink-0 rounded-full bg-slate-500" />
            <span>{text}</span>
          </li>
        ))}
      </ul>
    )}
    {answer.warnings.length > 0 && (
      <ul data-device-warnings className="mt-2 space-y-1 text-xs leading-relaxed text-amber-200">
        {answer.warnings.map((text) => (
          <li key={text} data-device-warning className="flex gap-2">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>{text}</span>
          </li>
        ))}
      </ul>
    )}
  </>
);

/**
 * The open project's display, direction and encoding. What a change does is
 * said before it is made: the server works it out on the project as it is.
 */
export const DeviceSettingsDialog = ({ catalog, project, dirty, saving, onSave, onApplied, onClose }: Props) => {
  const all = React.useMemo(() => catalog.series.flatMap((s) => s.models), [catalog]);
  const [device, setDevice] = React.useState<DeviceSettings | null>(null);
  const [model, setModel] = React.useState<DisplayModel | null>(null);
  const [direction, setDirection] = React.useState(0);
  const [encoding, setEncoding] = React.useState(catalog.defaults.encoding);
  const [preview, setPreview] = React.useState<DeviceAnswer | null>(null);
  const [applied, setApplied] = React.useState<DeviceAnswer | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const session = project.session;

  // What the project says now.
  React.useEffect(() => {
    let current = true;
    changeDevice(session, {}, true)
      .then((answer) => {
        if (!current) return;
        setDevice(answer.device);
        setModel(all.find((m) => m.id === answer.device.modelId) ?? null);
        setDirection(answer.device.direction ?? 0);
        setEncoding(answer.device.encoding ?? catalog.defaults.encoding);
      })
      .catch((problem) => current && setError(errorText(problem)));
    return () => {
      current = false;
    };
  }, [session, all, catalog]);

  const change = React.useMemo<DeviceChange>(() => {
    if (!device) return {};
    return {
      ...(model && model.id !== device.modelId ? { model: model.name } : {}),
      ...(direction !== device.direction ? { direction } : {}),
      ...(encoding !== device.encoding ? { encoding } : {}),
    };
  }, [device, model, direction, encoding]);
  const changing = Object.keys(change).length > 0;

  // What the change would do, asked of the server a moment after each choice.
  React.useEffect(() => {
    setPreview(null);
    if (!changing || applied) return;
    let current = true;
    const timer = setTimeout(() => {
      changeDevice(session, change, true)
        .then((answer) => current && (setPreview(answer), setError(null)))
        .catch((problem) => current && setError(errorText(problem)));
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [session, change, changing, applied]);

  const apply = async () => {
    if (!changing || busy || dirty) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await changeDevice(session, change);
      if (answer.project) onApplied(answer.project);
      setApplied(answer);
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent data-device-settings className="max-h-[92vh] max-w-[940px] gap-0 p-0">
        <div className="shrink-0 border-b border-slate-800 px-5 py-4">
          <DialogTitle>Device settings</DialogTitle>
          <DialogDescription className="mt-1">
            The display {project.name} is built for, which way up it is drawn, and how its text is stored.
          </DialogDescription>
        </div>
        {applied ? (
          <div data-device-applied className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <p className="mb-3 flex items-center gap-2 text-[13px] text-slate-100">
              <Check className="size-4 text-emerald-400" /> Changed in the project. Your file gets it with the next
              Save.
            </p>
            <Sentences answer={applied} />
            <p className="mt-4 text-xs leading-relaxed text-slate-500">
              Undo doesn't cover this. To go back before saving, reload the project from disk (the menu at the top
              left); afterwards, set the old values here again.
            </p>
          </div>
        ) : !device ? (
          <div className="flex h-40 items-center justify-center gap-2 text-xs text-slate-500">
            {error ? (
              <span role="alert" className="text-red-300">
                {error}
              </span>
            ) : (
              <>
                <LoaderCircle className="size-3.5 animate-spin" /> Reading the project's settings…
              </>
            )}
          </div>
        ) : (
          <div className="grid h-[min(470px,48vh)] min-h-0 grid-cols-[minmax(0,1fr)_340px] overflow-hidden">
            <ModelPicker
              catalog={catalog}
              value={model?.name ?? null}
              onChange={setModel}
              current={device.model?.name ?? null}
              className="h-full border-r border-slate-800 p-4"
            />
            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
              <DisplayPreview model={model} direction={direction} />
              {!device.model && (
                <p className="text-xs leading-relaxed text-amber-200">
                  This project's display (id 0x{device.modelId.toString(16)}) is not one Nextion Editor{" "}
                  {catalog.editor} offers. Choose one to change anything here.
                </p>
              )}
              <DirectionField catalog={catalog} model={model} value={direction} onChange={setDirection} />
              <EncodingField catalog={catalog} value={encoding} onChange={setEncoding} />
            </div>
          </div>
        )}
        <div className="shrink-0 border-t border-slate-800 px-5 py-3">
          {!applied && device && (
            <div data-device-preview className="mb-3 max-h-[min(15rem,28vh)] overflow-y-auto">
              <div className="mb-1.5 text-xs font-medium text-slate-300">What changes</div>
              {!changing ? (
                <p data-device-nothing className="text-xs text-slate-500">
                  Nothing yet: these are the project's settings as they are.
                </p>
              ) : preview ? (
                <Sentences answer={preview} />
              ) : (
                !error && (
                  <p className="flex items-center gap-2 text-xs text-slate-500">
                    <LoaderCircle className="size-3.5 animate-spin" /> Working out what changes…
                  </p>
                )
              )}
            </div>
          )}
          {error && device && (
            <p data-device-error role="alert" className="mb-2 flex items-start gap-2 text-xs leading-relaxed text-red-300">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}
          {!applied && dirty && (
            <p data-device-unsaved className="mb-2 flex items-start gap-2 text-xs leading-relaxed text-amber-200">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>
                The project has unsaved edits. A device change is made in the saved project and replaces what is
                open here, so save first.
              </span>
            </p>
          )}
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-xs leading-relaxed text-slate-500">
              {applied
                ? ""
                : "Applied at once, outside Undo. Your file changes with the next Save; until then, reloading it from disk brings the old settings back."}
            </p>
            {applied ? (
              <button data-action="close-device" onClick={onClose} className={`${button} bg-sky-500 text-white hover:bg-sky-400`}>
                Done
              </button>
            ) : (
              <>
                <button
                  data-action="cancel-device"
                  disabled={busy}
                  onClick={onClose}
                  className={`${button} border border-slate-700 text-slate-200 hover:bg-slate-800`}
                >
                  Cancel
                </button>
                {dirty ? (
                  <button
                    data-action="save-before-device"
                    disabled={saving}
                    onClick={() => void onSave()}
                    className={`${button} bg-sky-500 text-white hover:bg-sky-400`}
                  >
                    {saving && <LoaderCircle className="size-3.5 animate-spin" />} Save the project
                  </button>
                ) : (
                  <button
                    data-action="apply-device"
                    disabled={!changing || busy || !preview}
                    onClick={apply}
                    className={`${button} bg-sky-500 text-white hover:bg-sky-400`}
                  >
                    {busy && <LoaderCircle className="size-3.5 animate-spin" />}
                    {busy ? "Changing…" : "Apply"}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
