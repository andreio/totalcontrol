// Small building blocks for the code tools, in the pane's visual language:
// slate-900 panels with slate-800 borders, 28 px fields, sky accent.

import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { tokenizeLine } from "./language";
import { CODE_FONT, CODE_LINE_HEIGHT, COLORS, ITALIC, TOKEN_COLORS } from "./palette";

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "primary" | "plain" | "quiet" | "danger";
};

export const Btn = ({ tone = "plain", className, type = "button", ...props }: ButtonProps) => (
  <button
    type={type}
    className={cn(
      "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium outline-none transition-colors",
      "focus-visible:ring-1 focus-visible:ring-sky-500 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5 [&_svg]:shrink-0",
      tone === "primary" && "bg-sky-600 text-white hover:bg-sky-500",
      tone === "plain" && "border border-slate-700 bg-slate-950 text-slate-200 hover:border-slate-600 hover:bg-slate-800",
      tone === "quiet" && "text-slate-400 hover:bg-slate-800 hover:text-slate-100",
      tone === "danger" && "border border-slate-700 bg-slate-950 text-red-400 hover:border-red-400/60 hover:bg-red-400/10",
      className
    )}
    {...props}
  />
);

/** A square button that stays pressed: match case, regular expression, ... */
export const Toggle = ({
  pressed,
  onPressedChange,
  label,
  children,
}: {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  label: string;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    aria-pressed={pressed}
    onClick={() => onPressedChange(!pressed)}
    className={cn(
      "inline-flex size-7 shrink-0 items-center justify-center rounded-md border text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-sky-500 [&_svg]:size-4",
      pressed
        ? "border-sky-500 bg-sky-500/15 text-sky-300"
        : "border-transparent text-slate-400 hover:bg-slate-800 hover:text-slate-100"
    )}
  >
    {children}
  </button>
);

export const TextField = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean; mono?: boolean }
>(function TextField({ className, invalid, mono, ...props }, ref) {
  return (
    <input
      ref={ref}
      spellCheck={false}
      autoComplete="off"
      className={cn(
        "h-7 min-w-0 rounded-md border bg-slate-950 px-2 text-[13px] text-slate-100 outline-none placeholder:text-slate-600 focus:border-sky-500",
        invalid ? "border-red-400/70" : "border-slate-700",
        mono && "font-mono text-xs placeholder:font-sans placeholder:text-[13px]",
        className
      )}
      {...props}
    />
  );
});

export const Heading = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <h3 className={cn("text-[11px] font-medium uppercase tracking-wide text-slate-500", className)}>{children}</h3>
);

/** A small rounded note: "3 pages", "differs". */
export const Chip = ({
  tone = "plain",
  children,
}: {
  tone?: "plain" | "good" | "warn" | "accent";
  children: React.ReactNode;
}) => (
  <span
    className={cn(
      "inline-flex h-5 shrink-0 items-center rounded px-1.5 text-[11px] leading-none",
      tone === "plain" && "bg-slate-800 text-slate-400",
      tone === "good" && "bg-emerald-400/10 text-emerald-400",
      tone === "warn" && "bg-amber-400/10 text-amber-400",
      tone === "accent" && "bg-sky-500/15 text-sky-300"
    )}
  >
    {children}
  </span>
);

/** One line of code, coloured like the editor. `highlight` marks columns. */
export const CodeLine = React.memo(function CodeLine({
  text,
  highlight,
}: {
  text: string;
  highlight?: { from: number; to: number };
}) {
  const tokens = tokenizeLine(text);
  if (!highlight) {
    return (
      <>
        {tokens.map((token) => (
          <span
            key={token.from}
            style={{ color: TOKEN_COLORS[token.type], fontStyle: ITALIC.has(token.type) ? "italic" : undefined }}
          >
            {token.text}
          </span>
        ))}
      </>
    );
  }
  return (
    <>
      <CodeLine text={text.slice(0, highlight.from)} />
      <mark className="rounded-sm bg-amber-400/30 text-amber-100">{text.slice(highlight.from, highlight.to)}</mark>
      <span style={{ color: COLORS.text }}>{text.slice(highlight.to)}</span>
    </>
  );
});

export type BlockLine = { text: string; kind?: "same" | "added" | "removed" };

/** Read-only code, or a diff when lines carry a kind. */
export const CodeBlock = ({
  lines,
  className,
  maxLines = 12,
}: {
  lines: BlockLine[];
  className?: string;
  maxLines?: number;
}) => (
  <div
    className={cn("overflow-auto rounded-md border border-slate-800 bg-slate-950 py-1.5", className)}
    style={{ fontFamily: CODE_FONT, fontSize: 12, lineHeight: `${CODE_LINE_HEIGHT}px`, maxHeight: maxLines * CODE_LINE_HEIGHT + 14 }}
  >
    {lines.map((line, index) => (
      <div
        key={index}
        className={cn(
          "whitespace-pre px-2",
          line.kind === "added" && "bg-emerald-400/10",
          line.kind === "removed" && "bg-red-400/10"
        )}
      >
        {line.kind && line.kind !== "same" && (
          <span className={cn("mr-1.5 select-none", line.kind === "added" ? "text-emerald-400" : "text-red-400")}>
            {line.kind === "added" ? "+" : "−"}
          </span>
        )}
        {line.kind === "same" && <span className="mr-1.5 select-none text-transparent">·</span>}
        <CodeLine text={line.text} />
        {line.text === "" && " "}
      </div>
    ))}
  </div>
);

/** A dialog in the pane's colours. Its content exists only while it is open,
 *  so state kept inside starts afresh every time. Put a ModalBody and, if
 *  there are actions, a ModalFooter inside. */
export const Modal = ({
  open,
  onOpenChange,
  title,
  description,
  children,
  width = 560,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  width?: number;
}) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/70" />
      <Dialog.Content
        className="fixed left-1/2 top-1/2 z-50 flex max-h-[86vh] max-w-[94vw] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-slate-800 bg-slate-900 text-[13px] text-slate-200 shadow-2xl outline-none"
        style={{ width }}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-4 py-3">
          <div className="min-w-0">
            <Dialog.Title className="text-sm font-medium text-slate-100">{title}</Dialog.Title>
            <Dialog.Description className={description ? "mt-0.5 text-xs text-slate-400" : "sr-only"}>
              {description ?? title}
            </Dialog.Description>
          </div>
          <Dialog.Close
            className="-mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
            aria-label="Close"
          >
            <X className="size-4" />
          </Dialog.Close>
        </div>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);

export const ModalBody = ({ children }: { children: React.ReactNode }) => (
  <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
);

export const ModalFooter = ({ children }: { children: React.ReactNode }) => (
  <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-4 py-3">{children}</div>
);
