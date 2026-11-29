// Where the project is on its way to the display, worked out from what the
// editor and the build know. The Pipeline component draws these steps.

import { DisplayProject, ServerStatus } from "../api";
import { STRUCTURE_OFF_REASON } from "./actions";
import { Build } from "./useBuild";

/**
 * idle     nothing here to do
 * waiting  to do, but an earlier step comes first
 * next     the step to take now
 * running  in progress
 * done     the current version of the project has got this far
 * failed   tried, and it didn't work
 * blocked  can't be done as things are
 */
export type StepState = "idle" | "waiting" | "next" | "running" | "done" | "failed" | "blocked";

export type Step = {
  id: "edit" | "save" | "compile" | "upload";
  state: StepState;
  title: string;
  caption: string;
  /** 0 to 1 while running, when it can be told. */
  progress?: number;
  /** Why the step can't be used, or what it will do. */
  hint?: string;
  disabled?: boolean;
};

const clock = (date: Date) =>
  date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const duration = (seconds: number) =>
  seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The last percentage an uploader printed, as 0 to 1. */
const uploadProgress = (log: string) => {
  const matches = log.slice(-400).match(/(\d+(?:\.\d+)?)\s*%/g);
  if (!matches) return undefined;
  return Math.min(1, parseFloat(matches[matches.length - 1]) / 100);
};

/** Where the project is on its way to the display. */
export function pipelineSteps(
  project: DisplayProject | null,
  dirty: boolean,
  status: ServerStatus | null,
  build: Build,
  now: number
): Step[] {
  const { busy, job, changes, unwritten, blocked, failure, tftReady } = build;
  const open = project !== null;
  const unsaved = dirty || unwritten;
  const elapsed = Math.max(0, Math.round((now - build.jobStarted) / 1000));
  const failed = (kind: "compile" | "upload") =>
    failure?.kind === kind && failure.version === project?.version && !dirty;

  const edit: Step = {
    id: "edit",
    state: !open ? "idle" : dirty ? "done" : "idle",
    title: "Edited",
    caption: !open
      ? "open a project"
      : dirty
        ? // Edited and put back by hand still counts as edited until an undo or a save.
          `${changes.length || 1} change${changes.length <= 1 ? "" : "s"}`
        : "no changes",
    disabled: !open,
  };

  const save: Step = { id: "save", state: "idle", title: "Save", caption: "⌘S", disabled: !open };
  if (!open) {
    save.caption = "into your file";
  } else if (busy === "save") {
    // The pictures of the blocks are drawn and stored first, then the file is written.
    Object.assign(save, {
      state: "running",
      title: "Saving",
      caption: build.saveStage === "art" ? "drawing the blocks" : "writing the file",
    });
  } else if (unsaved && blocked) {
    Object.assign(save, { state: "blocked", caption: "can't save structure", hint: STRUCTURE_OFF_REASON });
  } else if (unsaved) {
    Object.assign(save, {
      state: "next",
      caption: build.handle ? "⌘S" : "downloads a copy",
      hint: build.handle
        ? `Write the changes into ${project.name}`
        : "This browser can't write the file in place, so saving downloads the new file.",
    });
  } else {
    Object.assign(save, {
      state: "done",
      title: "Saved",
      caption: build.savedAt ? `at ${clock(build.savedAt)}` : "as opened",
      hint: "The file holds everything shown here.",
    });
  }

  const compile: Step = { id: "compile", state: "waiting", title: "Compile", caption: "about 25 s", disabled: !open };
  if (!open) {
    // Nothing more to say.
  } else if (busy === "compile") {
    Object.assign(compile, {
      state: "running",
      title: "Compiling",
      caption: `${duration(elapsed)} of about ${build.compileEstimate} s`,
      progress: Math.min(0.96, elapsed / build.compileEstimate),
    });
  } else if (!status?.canCompile) {
    Object.assign(compile, {
      state: "blocked",
      caption: "not set up",
      hint: "nextion-compile is missing next to hmi-server.",
      disabled: true,
    });
  } else if (failed("compile")) {
    Object.assign(compile, { state: "failed", title: "Compile failed", caption: "see the log" });
  } else if (tftReady) {
    Object.assign(compile, { state: "done", title: "Compiled", caption: ".tft is ready" });
  } else {
    Object.assign(compile, {
      state: unsaved ? "waiting" : "next",
      caption: unsaved ? "saves first" : `about ${build.compileEstimate} s`,
      hint: "Build the .tft with Nextion Editor, running unseen.",
      disabled: unsaved && blocked,
    });
  }

  const upload: Step = { id: "upload", state: "waiting", title: "Upload", caption: "to the display", disabled: true };
  if (!open) {
    // Nothing more to say.
  } else if (busy === "upload") {
    const progress = job ? uploadProgress(job.log) : undefined;
    Object.assign(upload, {
      state: "running",
      title: "Uploading",
      caption: progress === undefined ? duration(elapsed) : `${Math.round(progress * 100)}% · ${duration(elapsed)}`,
      progress,
      disabled: false,
    });
  } else if (!status?.canUpload) {
    Object.assign(upload, { state: "blocked", caption: "not set up", hint: "scripts/nextion_upload.py is missing." });
  } else if (failed("upload")) {
    Object.assign(upload, { state: "failed", title: "Upload failed", caption: "see the log", disabled: !tftReady });
  } else if (tftReady && build.uploaded === project.version) {
    Object.assign(upload, { state: "done", title: "On display", caption: "uploaded", disabled: false });
  } else if (tftReady) {
    Object.assign(upload, {
      state: "next",
      hint: "Send the compiled .tft to the display. Asks first.",
      disabled: false,
    });
  } else {
    Object.assign(upload, { caption: "compile first", hint: "Only a compile of the current version can be uploaded." });
  }
  return [edit, save, compile, upload];
}
