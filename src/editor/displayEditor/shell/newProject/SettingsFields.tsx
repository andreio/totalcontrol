import { cn } from "@/lib/utils";
import { DisplayModel, ModelCatalog } from "../../api";
import { screenSize, shapeWord } from "./models";

const label = "text-xs font-medium text-slate-300";

/** 0, 90, 180 or 270: which way up the pages are drawn on the glass. */
export const DirectionField = ({
  catalog,
  model,
  value,
  onChange,
}: {
  catalog: ModelCatalog;
  model: DisplayModel | null;
  value: number;
  onChange: (direction: number) => void;
}) => {
  const [wide, high] = model ? screenSize(model, value) : [0, 0];
  return (
    <div>
      <div className={label}>Direction</div>
      <div className="mt-1.5 grid grid-cols-4 gap-1" role="radiogroup" aria-label="Display direction">
        {catalog.directions.map((direction) => (
          <button
            key={direction}
            role="radio"
            aria-checked={direction === value}
            data-direction={direction}
            onClick={() => onChange(direction)}
            className={cn(
              "h-8 rounded-md border text-[13px] tabular-nums outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
              direction === value
                ? "border-sky-500 bg-sky-500/15 text-slate-50"
                : "border-slate-700 text-slate-300 hover:bg-slate-800"
            )}
          >
            {direction}°
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
        {model
          ? `${wide} × ${high}, ${shapeWord(wide, high)}. ${value >= 180 ? `The same as ${value - 180}° turned upside down: for a display mounted the other way round.` : "180° more turns it upside down, for a display mounted the other way round."}`
          : "Which way up the pages are drawn on the glass."}
      </p>
    </div>
  );
};

/** The character encoding of the project's text, with what it means for typing here. */
export const EncodingField = ({
  catalog,
  value,
  onChange,
}: {
  catalog: ModelCatalog;
  value: string;
  onChange: (encoding: string) => void;
}) => {
  const chosen = catalog.encodings.find((e) => e.name === value);
  return (
    <div>
      <label className={label} htmlFor="device-encoding">
        Text encoding
      </label>
      <select
        id="device-encoding"
        data-encoding
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1.5 h-8 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-[13px] text-slate-100 outline-none focus-visible:border-sky-500"
      >
        {catalog.encodings.map((encoding) => (
          <option key={encoding.name} value={encoding.name}>
            {encoding.name}
            {encoding.name === catalog.defaults.encoding ? " (usual)" : ""}
          </option>
        ))}
      </select>
      <p
        data-encoding-note={chosen?.exact ? "exact" : "ascii"}
        className={cn("mt-1.5 text-xs leading-relaxed", chosen && !chosen.exact ? "text-amber-200/90" : "text-slate-500")}
      >
        {chosen?.note ?? "How the letters of texts and code are stored. Fonts are made for one encoding."}
      </p>
    </div>
  );
};
