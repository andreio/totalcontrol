import React from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { DisplayModel, ModelCatalog } from "../../api";
import { memoryText, searchModels } from "./models";

type Props = {
  catalog: ModelCatalog;
  /** The chosen model's part number. */
  value: string | null;
  onChange: (model: DisplayModel) => void;
  /** The open project's model, marked in the list. */
  current?: string | null;
  autoFocus?: boolean;
  className?: string;
};

const chip =
  "h-7 shrink-0 rounded-md px-2.5 text-xs outline-none focus-visible:ring-1 focus-visible:ring-sky-500";

/** Every display the editor knows: by series, or by typing part of a part number, a size or a resolution. */
export const ModelPicker = ({ catalog, value, onChange, current, autoFocus, className }: Props) => {
  const [query, setQuery] = React.useState("");
  const [seriesCode, setSeriesCode] = React.useState<number | null>(null);
  const found = React.useMemo(() => searchModels(catalog.series, query, seriesCode), [catalog, query, seriesCode]);
  const total = catalog.series.reduce((sum, s) => sum + s.models.length, 0);
  const shownSeries = catalog.series.filter((s) => found.some((m) => m.seriesCode === s.code));
  const note = seriesCode === null ? null : catalog.series.find((s) => s.code === seriesCode)?.note;
  const list = React.useRef<HTMLDivElement>(null);

  // The open project's model may be far down the list: bring it into view once.
  React.useEffect(() => {
    if (current) list.current?.querySelector(`[data-model="${current}"]`)?.scrollIntoView({ block: "center" });
  }, [current]);

  // Arrow keys walk the list from the search box, so a part number can be typed and taken.
  const step = (by: number) => {
    if (found.length === 0) return;
    const at = found.findIndex((m) => m.name === value);
    const next = found[Math.max(0, Math.min(found.length - 1, at < 0 ? (by > 0 ? 0 : found.length - 1) : at + by))];
    onChange(next);
    list.current?.querySelector(`[data-model="${next.name}"]`)?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div className={cn("flex min-h-0 flex-col gap-2", className)} data-model-picker>
      <label className="flex h-9 shrink-0 items-center gap-2 rounded-md border border-slate-700 bg-slate-950 px-2.5 focus-within:border-sky-500">
        <Search className="size-4 shrink-0 text-slate-500" />
        <input
          data-model-search
          autoFocus={autoFocus}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              step(1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              step(-1);
            } else if (event.key === "Enter" && found.length === 1) {
              event.preventDefault();
              onChange(found[0]);
            }
          }}
          placeholder="Part number, size or resolution: 4827, 7.0, 800x480"
          aria-label="Find a display"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-slate-100 outline-none placeholder:text-slate-500"
        />
        <span className="shrink-0 text-[11px] tabular-nums text-slate-500">
          {found.length === total ? `${total} displays` : `${found.length} of ${total}`}
        </span>
      </label>
      <div className="flex shrink-0 flex-wrap gap-1" role="tablist" aria-label="Series">
        <button
          role="tab"
          aria-selected={seriesCode === null}
          data-series="all"
          onClick={() => setSeriesCode(null)}
          className={cn(chip, seriesCode === null ? "bg-slate-700 text-slate-50" : "text-slate-400 hover:bg-slate-800 hover:text-slate-200")}
        >
          All
        </button>
        {catalog.series.map((s) => (
          <button
            key={s.code}
            role="tab"
            aria-selected={seriesCode === s.code}
            data-series={s.code}
            onClick={() => setSeriesCode(seriesCode === s.code ? null : s.code)}
            className={cn(chip, seriesCode === s.code ? "bg-slate-700 text-slate-50" : "text-slate-400 hover:bg-slate-800 hover:text-slate-200")}
          >
            {s.name} <span className="text-slate-500">{s.models.length}</span>
          </button>
        ))}
      </div>
      {note && (
        <p data-series-note className="shrink-0 text-xs leading-relaxed text-slate-400">
          {note}
        </p>
      )}
      <div
        ref={list}
        role="listbox"
        aria-label="Displays"
        className="min-h-0 flex-1 overflow-y-auto rounded-md border border-slate-800 bg-slate-950/60"
      >
        {found.length === 0 && (
          <p data-model-none className="p-4 text-xs leading-relaxed text-slate-500">
            No display matches “{query.trim()}”. The part number is printed on the back of the board, for example
            NX4827P043_011: 48 and 27 for 480 × 272, P for the series, 043 for 4.3 inches.
          </p>
        )}
        {shownSeries.map((s) => (
          <div key={s.code}>
            {seriesCode === null && (
              <div className="sticky top-0 z-10 flex items-baseline gap-2 border-b border-slate-800 bg-slate-900 px-3 py-1.5">
                <span className="text-[11px] font-medium uppercase tracking-wide text-slate-300">{s.name}</span>
                <span className="min-w-0 truncate text-[11px] text-slate-500" title={s.note}>
                  {s.note}
                </span>
              </div>
            )}
            {found
              .filter((m) => m.seriesCode === s.code)
              .map((model) => {
                const chosen = model.name === value;
                return (
                  <button
                    key={model.name}
                    role="option"
                    aria-selected={chosen}
                    data-model={model.name}
                    onClick={() => onChange(model)}
                    className={cn(
                      "grid w-full grid-cols-[minmax(0,1.5fr)_3.2rem_5.6rem_minmax(0,1.3fr)] items-baseline gap-2 px-3 py-1.5 text-left outline-none focus-visible:bg-slate-800",
                      chosen ? "bg-sky-500/15 text-slate-50" : "text-slate-300 hover:bg-slate-800/70"
                    )}
                  >
                    <span className="truncate font-mono text-[12.5px]">
                      {model.name}
                      {current === model.name && (
                        <span className="ml-2 rounded bg-slate-700 px-1 py-px font-sans text-[10px] text-slate-300">now</span>
                      )}
                    </span>
                    <span className="tabular-nums">{model.inch}″</span>
                    <span className="tabular-nums">
                      {model.width} × {model.height}
                    </span>
                    <span className="truncate text-xs text-slate-500">{memoryText(model)}</span>
                  </button>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
};
