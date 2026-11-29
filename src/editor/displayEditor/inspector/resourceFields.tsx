// Fields that point at something else in the project: a picture, a font, a page.

import React from "react";
import { Ban, Check, ChevronsUpDown, ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { DisplayProject, Font, Picture, pictureUrl } from "../api";
import { isFreePicture, isGeneratedPicture } from "../assets/generated";
import { NONE } from "../model";
import { fieldClass, headingClass, Popover, PopoverContent, PopoverTrigger, Select } from "./ui";

// Transparent pictures sit on a quiet checker so their shape shows.
const CHECKER: React.CSSProperties = {
  backgroundColor: "#0f172a",
  backgroundImage:
    "linear-gradient(45deg, #1e293b 25%, transparent 25%, transparent 75%, #1e293b 75%), linear-gradient(45deg, #1e293b 25%, transparent 25%, transparent 75%, #1e293b 75%)",
  backgroundSize: "8px 8px",
  backgroundPosition: "0 0, 4px 4px",
};

const Thumbnail = ({
  project,
  picture,
  className,
}: {
  project: DisplayProject;
  picture: Picture | undefined;
  className?: string;
}) => (
  <span
    className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-[4px]", className)}
    style={CHECKER}
  >
    {picture?.available ? (
      <img
        src={pictureUrl(project, picture.id)}
        alt=""
        loading="lazy"
        draggable={false}
        className="max-h-full max-w-full object-contain"
      />
    ) : (
      <ImageOff className="h-3.5 w-3.5 text-slate-500" />
    )}
  </span>
);

const sizeOf = (picture: Picture) =>
  picture.width && picture.height ? `${picture.width}×${picture.height}` : "size unknown";

type PictureFieldProps = {
  project: DisplayProject;
  value: number;
  mixed?: boolean;
  disabled?: boolean;
  compact?: boolean;
  /** Crops only make sense with pictures as large as the display. */
  fullScreenOnly?: boolean;
  ariaLabel?: string;
  onChange: (value: number) => void;
  onEnd: () => void;
};

export const PictureField = ({
  project,
  value,
  mixed,
  disabled,
  compact,
  fullScreenOnly,
  ariaLabel,
  onChange,
  onEnd,
}: PictureFieldProps) => {
  const [open, setOpen] = React.useState(false);
  const current = project.pictures.find((p) => p.id === value);
  const none = value === NONE;
  const choose = (id: number) => {
    if (id !== value || mixed) onChange(id);
    onEnd();
    setOpen(false);
  };
  const fits = (picture: Picture) =>
    !fullScreenOnly || (picture.width === project.width && picture.height === project.height);
  // A free id (what a deleted picture leaves so that later ids stay) is no picture to choose.
  const offered = project.pictures.filter((picture) => !isFreePicture(picture));
  const pictures = fullScreenOnly ? [...offered].sort((a, b) => Number(fits(b)) - Number(fits(a))) : offered;
  const free = current !== undefined && isFreePicture(current);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn(
            fieldClass,
            "flex items-center gap-2 px-1 text-left",
            !compact && "h-9",
            open && "border-sky-500"
          )}
        >
          {mixed ? (
            <span className="pl-1 text-slate-500">Mixed</span>
          ) : none ? (
            <>
              <span className={cn("flex shrink-0 items-center justify-center rounded-[4px] bg-slate-900", compact ? "h-5 w-5" : "h-7 w-7")}>
                <Ban className="h-3.5 w-3.5 text-slate-500" />
              </span>
              <span className="min-w-0 flex-1 truncate text-slate-400">None</span>
            </>
          ) : (
            <>
              {free ? (
                <span className={cn("flex shrink-0 items-center justify-center rounded-[4px] border border-dashed border-amber-400/50", compact ? "h-5 w-5" : "h-7 w-7")}>
                  <ImageOff className="h-3.5 w-3.5 text-amber-300" />
                </span>
              ) : (
                <Thumbnail project={project} picture={current} className={compact ? "h-5 w-5" : "h-7 w-7"} />
              )}
              <span className="min-w-0 flex-1 truncate">
                <span className="font-mono text-xs">{value}</span>
                {!compact && (
                  <span className={cn("ml-2 text-[11px]", free ? "text-amber-300" : "text-slate-500")}>
                    {free
                      ? "a free id: no picture"
                      : current
                        ? `${sizeOf(current)}${isGeneratedPicture(current) ? " · drawn by the editor" : ""}`
                        : "not in the project"}
                  </span>
                )}
              </span>
            </>
          )}
          <ChevronsUpDown className="mr-1 h-3.5 w-3.5 shrink-0 text-slate-500" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[272px] p-0">
        <div className="flex flex-col gap-0.5 px-3 pb-2 pt-3">
          <span className={headingClass}>Pictures</span>
          {fullScreenOnly && (
            <span className="text-[11px] text-slate-500">
              A crop needs a picture the size of the display, {project.width}×{project.height}.
            </span>
          )}
        </div>
        <div className="grid max-h-[300px] grid-cols-3 gap-2 overflow-y-auto px-3 pb-3">
          <button
            type="button"
            className={cn(
              "flex flex-col items-center gap-1 rounded-md border p-1.5 text-[11px] outline-none hover:border-slate-500 focus-visible:border-sky-500",
              none && !mixed ? "border-sky-500 bg-sky-500/10" : "border-slate-700"
            )}
            onClick={() => choose(NONE)}
          >
            <span className="flex h-12 w-full items-center justify-center rounded-[4px] bg-slate-950">
              <Ban className="h-4 w-4 text-slate-500" />
            </span>
            <span className="text-slate-300">None</span>
          </button>
          {pictures.map((picture) => (
            <button
              key={picture.id}
              type="button"
              className={cn(
                "flex min-w-0 flex-col items-center gap-1 rounded-md border p-1.5 text-[11px] outline-none hover:border-slate-500 focus-visible:border-sky-500",
                picture.id === value && !mixed ? "border-sky-500 bg-sky-500/10" : "border-slate-700",
                !fits(picture) && "opacity-50"
              )}
              title={
                !fits(picture)
                  ? "Not the size of the display"
                  : isGeneratedPicture(picture)
                    ? "Drawn by the editor for blocks; it is drawn again at a save"
                    : undefined
              }
              onClick={() => choose(picture.id)}
            >
              <span className="relative block w-full">
                <Thumbnail project={project} picture={picture} className="h-12 w-full" />
                {isGeneratedPicture(picture) && (
                  <span data-generated className="absolute right-0.5 top-0.5 rounded-sm bg-sky-500/90 px-1 text-[9px] font-medium leading-[14px] text-white">
                    block art
                  </span>
                )}
              </span>
              <span className="flex w-full items-baseline justify-between gap-1">
                <span className="font-mono text-slate-200">{picture.id}</span>
                <span className="truncate text-slate-500">{sizeOf(picture)}</span>
              </span>
            </button>
          ))}
        </div>
        {project.pictures.length === 0 && (
          <p className="px-3 pb-3 text-xs text-slate-400">This project has no pictures yet.</p>
        )}
      </PopoverContent>
    </Popover>
  );
};

type FontFieldProps = {
  fonts: Font[];
  value: number;
  mixed?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (value: number) => void;
  onEnd: () => void;
};

export const FontField = ({ fonts, value, mixed, disabled, ariaLabel, onChange, onEnd }: FontFieldProps) => {
  const [open, setOpen] = React.useState(false);
  const current = fonts.find((f) => f.id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn(fieldClass, "flex items-center gap-2 text-left", open && "border-sky-500")}
        >
          {mixed ? (
            <span className="flex-1 text-slate-500">Mixed</span>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate">{current?.name ?? `Font ${value}`}</span>
              <span className="shrink-0 text-[11px] text-slate-500">
                {current ? (current.height ? `${current.height} px` : "") : "missing"}
              </span>
            </>
          )}
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[272px] p-1">
        <div className="flex items-baseline justify-between px-2 pb-1.5 pt-2">
          <span className={headingClass}>Fonts</span>
          <span className="text-[11px] text-slate-500">height</span>
        </div>
        <div className="max-h-[300px] overflow-y-auto">
          {fonts.map((font) => (
            <button
              key={font.id}
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-slate-800 focus-visible:bg-slate-800"
              onClick={() => {
                if (font.id !== value || mixed) onChange(font.id);
                onEnd();
                setOpen(false);
              }}
            >
              <span className="w-4 shrink-0 text-right font-mono text-[11px] text-slate-500">{font.id}</span>
              <span className="min-w-0 flex-1 truncate">{font.name}</span>
              {font.encoding && <span className="shrink-0 text-[11px] text-slate-500">{font.encoding}</span>}
              <span className="w-10 shrink-0 text-right text-xs tabular-nums text-slate-300">
                {font.height ? `${font.height} px` : "?"}
              </span>
              <Check className={cn("h-3.5 w-3.5 shrink-0 text-sky-400", (font.id !== value || mixed) && "invisible")} />
            </button>
          ))}
          {fonts.length === 0 && <p className="px-2 pb-2 text-xs text-slate-400">This project has no fonts yet.</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
};

/** One of the project's pages by id, or the special value that means none. */
export const PageField = ({
  project,
  value,
  mixed,
  disabled,
  noneValue,
  noneLabel,
  ariaLabel,
  onChange,
}: {
  project: DisplayProject;
  value: number;
  mixed?: boolean;
  disabled?: boolean;
  noneValue: number;
  noneLabel: string;
  ariaLabel?: string;
  onChange: (value: number) => void;
}) => (
  <Select
    value={value}
    mixed={mixed}
    disabled={disabled}
    ariaLabel={ariaLabel}
    options={[
      { value: noneValue, label: noneLabel },
      ...project.pages.map((page, index) => ({ value: index, label: `${index} · ${page.name}` })),
    ]}
    onChange={onChange}
  />
);
