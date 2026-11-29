// Small pieces shared by the views of the assets manager.

import React from "react";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { AttributeUse, CodeUse, FirmwarePictureUse } from "./usage";

export const IconButton = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; danger?: boolean }
>(function IconButton({ label, danger, className, children, ...props }, ref) {
  return (
    <Tip label={label}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-md text-slate-400 outline-none transition-colors focus-visible:ring-1 focus-visible:ring-sky-500 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5",
          danger ? "hover:bg-red-400/10 hover:text-red-400" : "hover:bg-slate-800 hover:text-slate-100",
          className
        )}
        {...props}
      >
        {children}
      </button>
    </Tip>
  );
});

export type ShowComponent = (pageIndex: number, componentIndex: number) => void;

const rowClass = "flex min-h-6 w-full items-baseline gap-2 px-2.5 py-0.5 text-left font-mono text-xs";

/** Attributes that name an id, as page.component.attribute; a click goes to the component. */
export const AttributeRows = ({
  uses,
  note,
  onShow,
}: {
  uses: AttributeUse[];
  /** What to say after each: "3 → 2". */
  note?: (use: AttributeUse) => React.ReactNode;
  onShow?: ShowComponent;
}) => (
  <>
    {uses.map((use) => {
      const content = (
        <>
          <span className="min-w-0 flex-1 truncate">
            <span className="text-slate-500">{use.page}.</span>
            <span className="text-slate-200">{use.component}</span>
            <span className="text-slate-500">.{use.attribute}</span>
          </span>
          {note && <span className="shrink-0 tabular-nums text-slate-400">{note(use)}</span>}
        </>
      );
      const key = `${use.pageIndex}/${use.componentIndex}/${use.attribute}`;
      return onShow ? (
        <button
          key={key}
          type="button"
          data-use={`${use.page}.${use.component}.${use.attribute}`}
          className={cn(rowClass, "outline-none hover:bg-slate-800/70 focus-visible:bg-slate-800/70")}
          onClick={() => onShow(use.pageIndex, use.componentIndex)}
        >
          {content}
        </button>
      ) : (
        <div key={key} data-use={`${use.page}.${use.component}.${use.attribute}`} className={rowClass}>
          {content}
        </div>
      );
    })}
  </>
);

/** Lines of code that name an id. */
export const CodeRows = ({ uses, note }: { uses: CodeUse[]; note?: (use: CodeUse) => React.ReactNode }) => (
  <>
    {uses.map((use) => (
      <div key={`${use.where}/${use.line}/${use.id}`} data-code-use={`${use.where}:${use.line}`} className={cn(rowClass, "flex-wrap")}>
        <span className="shrink-0 text-slate-500">
          {use.where} <span className="font-sans">line</span> {use.line}
        </span>
        <span className="min-w-0 flex-1 truncate text-slate-200">{use.text}</span>
        {note && <span className="shrink-0 font-sans text-slate-400">{note(use)}</span>}
      </div>
    ))}
  </>
);

/** Lines of the firmware that send a picture id as a number. */
export const FirmwareRows = ({ uses, note }: { uses: FirmwarePictureUse[]; note?: (use: FirmwarePictureUse) => React.ReactNode }) => (
  <>
    {uses.map((use) => (
      <div
        key={`${use.command.at.file}/${use.command.at.line}/${use.id}`}
        data-firmware-use={`${use.command.at.file}:${use.command.at.line}`}
        className={cn(rowClass, "flex-wrap")}
      >
        <span className="shrink-0 text-slate-500">
          {use.command.at.file}:{use.command.at.line}
        </span>
        <span className="min-w-0 flex-1 truncate text-slate-200">
          {use.command.format}
          {use.command.args ? <span className="text-slate-500">, {use.command.args}</span> : null}
        </span>
        {note && <span className="shrink-0 font-sans text-slate-400">{note(use)}</span>}
      </div>
    ))}
  </>
);

/** A bordered, scrolling box for such rows. */
export const RowBox = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <div className={cn("max-h-40 overflow-y-auto rounded-md border border-slate-800 bg-slate-950 py-1", className)}>
    {children}
  </div>
);

export type Notice = { tone: "good" | "bad" | "plain"; text: string; details?: string[] };

export const NoticeStrip = ({ notice, onClose }: { notice: Notice; onClose: () => void }) => (
  <div
    data-assets-notice={notice.tone}
    role={notice.tone === "bad" ? "alert" : "status"}
    className={cn(
      "mt-4 flex max-w-3xl items-start gap-3 rounded-md border px-3 py-2 text-[13px] leading-relaxed",
      notice.tone === "bad" && "border-red-400/40 bg-red-400/10 text-red-200",
      notice.tone === "good" && "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
      notice.tone === "plain" && "border-slate-700 bg-slate-950 text-slate-300"
    )}
  >
    <div className="min-w-0 flex-1">
      <p>{notice.text}</p>
      {notice.details && notice.details.length > 0 && (
        <ul className="mt-1.5 max-h-36 list-disc space-y-0.5 overflow-y-auto rounded border border-slate-800 bg-slate-950/60 py-1.5 pl-7 pr-2 text-xs text-amber-200">
          {notice.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </div>
    <button
      type="button"
      className="shrink-0 rounded px-1.5 text-xs text-current opacity-70 outline-none hover:opacity-100 focus-visible:ring-1 focus-visible:ring-sky-500"
      onClick={onClose}
    >
      Dismiss
    </button>
  </div>
);
