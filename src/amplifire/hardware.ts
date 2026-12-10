/** The model byte in the controller's B5 reply. AF3 is recognised but not installable yet. */
export const MODEL_AF3 = 0;
export const MODEL_AF12 = 1;
export const MODEL_AF6 = 2;
export const SUPPORTED_MODELS = [MODEL_AF12, MODEL_AF6] as const;
export const MODEL_NAMES: Record<number, string> = {
  [MODEL_AF3]: "AmpliFIRE 3",
  [MODEL_AF12]: "AmpliFIRE 12",
  [MODEL_AF6]: "AmpliFIRE 6",
};

export const isSupportedModel = (model: number) => SUPPORTED_MODELS.some((m) => m === model);
export function modelName(model: number | null | undefined, namFirmware = false): string {
  const name = model == null ? "AmpliFIRE" : MODEL_NAMES[model] ?? `AmpliFIRE (model ${model})`;
  return namFirmware ? name.replace("AmpliFIRE", "NAMplifire") : name;
}

export const AF3_COMING_SOON = "AmpliFIRE 3 support is coming soon.";

/** A reason to stop before writing, shared by the confirmation dialog and the flasher. */
export function firmwareModelProblem(model: number | null): string | null {
  if (model === null) return "Select your pedal model before continuing.";
  if (model === MODEL_AF3) return `${AF3_COMING_SOON} Firmware installation is not available for this model yet.`;
  if (!isSupportedModel(model)) return `${modelName(model)} is not supported by this installer.`;
  return null;
}
