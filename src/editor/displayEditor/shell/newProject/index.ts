// "New project" and "Device settings": see dev/CONTRACT.md, "New project and
// device settings", in the firmware repo's tools/nextion-hmi.
//
// The pane mounts <ProjectSetup> once; anything may call requestNewProject()
// or requestDeviceSettings() to open the dialogs.
import { FilePlus2, MonitorCog } from "lucide-react";
import type { PaletteCommand } from "../commandPalette";
import { requestDeviceSettings, requestNewProject } from "./requests";

export { ProjectSetup } from "./ProjectSetup";
export { requestDeviceSettings, requestNewProject };
export { FilePlus2 as NewProjectIcon, MonitorCog as DeviceSettingsIcon };

/** The two actions, for the command palette. */
export const setupCommands = (hasProject: boolean): PaletteCommand[] => [
  {
    id: "new-project",
    group: "Project",
    title: "New project…",
    keywords: "create display model blank",
    icon: FilePlus2,
    run: requestNewProject,
  },
  {
    id: "device-settings",
    group: "Project",
    title: "Device settings…",
    keywords: "display model direction rotate orientation portrait landscape encoding resolution",
    icon: MonitorCog,
    disabled: !hasProject,
    run: requestDeviceSettings,
  },
];
