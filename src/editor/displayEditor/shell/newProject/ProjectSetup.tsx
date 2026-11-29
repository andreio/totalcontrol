import React from "react";
import { LoaderCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { canNewProject, getModels, ModelCatalog, ServerStatus } from "../../api";
import { DisplayEditor } from "../../useDisplayEditor";
import { Build } from "../useBuild";
import { DeviceSettingsDialog } from "./DeviceSettingsDialog";
import { NewProjectDialog } from "./NewProjectDialog";
import { closeSetup, currentSetup, subscribeSetup } from "./requests";

type Props = { editor: DisplayEditor; build: Build; status: ServerStatus | null };

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A small dialog for when the real one can't be shown yet, or at all. */
const Waiting = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Dialog open onOpenChange={(open) => !open && closeSetup()}>
    <DialogContent data-setup-waiting>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription asChild>
        <div>{children}</div>
      </DialogDescription>
    </DialogContent>
  </Dialog>
);

/**
 * Mounted once by the pane: shows "New project" and "Device settings" when
 * `requestNewProject` / `requestDeviceSettings` ask for them, and hands the
 * result to the rest of the pane.
 */
export const ProjectSetup = ({ editor, build, status }: Props) => {
  const request = React.useSyncExternalStore(subscribeSetup, currentSetup);
  const [catalog, setCatalog] = React.useState<ModelCatalog | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const able = canNewProject(status);
  const { project, dirty } = editor;

  React.useEffect(() => {
    if (!request || !able || catalog) return;
    let current = true;
    setError(null);
    getModels()
      .then((answer) => current && setCatalog(answer))
      .catch((problem) => current && setError(errorText(problem)));
    return () => {
      current = false;
    };
  }, [request, able, catalog]);

  // Device settings are about the open project: without one there is nothing to show.
  React.useEffect(() => {
    if (request === "device" && !project) closeSetup();
  }, [request, project]);

  if (!request) return null;
  const title = request === "new" ? "New project" : "Device settings";
  if (!able) {
    return (
      <Waiting title={title}>
        <p data-setup-old-server>
          The display server that is running is older than this page and can't{" "}
          {request === "new" ? "create projects" : "change a project's device settings"} yet. Stop it (Ctrl+C in
          its terminal) and start it again:
        </p>
        <code className="mt-3 block rounded-md border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-[13px] text-slate-100">
          tools/nextion-hmi/hmi-server
        </code>
        <p className="mt-3">Save first: the server forgets the open project when it stops, and this page gives it the file again.</p>
      </Waiting>
    );
  }
  if (!catalog) {
    return (
      <Waiting title={title}>
        {error ? (
          <span role="alert" className="text-red-300">
            The list of displays could not be read: {error}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <LoaderCircle className="size-3.5 animate-spin" /> Reading the list of displays…
          </span>
        )}
      </Waiting>
    );
  }
  if (request === "new") {
    const open = project !== null;
    const lost = open && (dirty || build.unwritten);
    return (
      <NewProjectDialog
        catalog={catalog}
        unsaved={
          lost
            ? `${project.name} has changes that are not in its file yet. Creating a project closes it and they are lost; cancel and save first to keep them.`
            : null
        }
        onClose={closeSetup}
        onCreated={(file, handle) => build.load(file, handle)}
      />
    );
  }
  if (!project) return null;
  return (
    <DeviceSettingsDialog
      catalog={catalog}
      project={project}
      dirty={dirty}
      saving={build.busy === "save"}
      onSave={build.save}
      // The pages' sizes and the code may have changed: take the server's project as the document.
      onApplied={(next) => build.resourcesChanged(next, { renumbered: true })}
      onClose={closeSetup}
    />
  );
};
