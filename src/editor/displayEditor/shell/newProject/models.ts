// Finding and wording display models.

import { DisplayModel, DisplaySeries } from "../../api";

const squash = (text: string) => text.toLowerCase().replace(/[\s_"”″×*-]/g, (c) => (c === "×" || c === "*" ? "x" : ""));

/** What a model is found by: its part number, size, resolution and series. */
const haystack = (model: DisplayModel) =>
  squash(`${model.name} ${model.inch} ${model.inch}in ${model.width}x${model.height} ${model.height}x${model.width} ${model.series}`);

/**
 * The models a search finds. Every word must be somewhere in the model's
 * part number, size ("4.3"), resolution ("800x480") or series; "4827p" finds
 * NX4827P043_011.
 */
export function searchModels(series: DisplaySeries[], query: string, seriesCode: number | null): DisplayModel[] {
  const words = query.trim().split(/\s+/).map(squash).filter(Boolean);
  return series
    .filter((s) => seriesCode === null || s.code === seriesCode)
    .flatMap((s) => s.models)
    .filter((model) => {
      const text = haystack(model);
      return words.every((word) => text.includes(word));
    });
}

/** The screen in a direction: 90 and 270 turn it. */
export const screenSize = (model: DisplayModel, direction: number): [number, number] =>
  direction % 180 === 0 ? [model.width, model.height] : [model.height, model.width];

export const memoryText = (model: DisplayModel) =>
  `${model.flash.replace(/M$/, " MB")} flash · ${model.ram >= 1024 * 1024 ? `${model.ram / 1024 / 1024} MB` : model.ram >= 10240 ? `${Math.round(model.ram / 1024)} KB` : `${model.ram} B`} RAM`;

/** "portrait" / "landscape" / "square" for a size. */
export const shapeWord = (width: number, height: number) =>
  width === height ? "square" : width > height ? "landscape" : "portrait";

/** A file name the server and every file system take: letters, digits, space, dot, dash, underscore. */
export const fileNameFor = (name: string) => {
  const stem = name.trim().replace(/\.hmi$/i, "").replace(/[^A-Za-z0-9 ._()+-]/g, "_").replace(/^[ .]+|[ .]+$/g, "");
  return `${stem || "display"}.HMI`;
};
