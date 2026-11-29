// Typing a text right where it is shown: a double click on a component with
// text opens this box on top of it. Enter or a click elsewhere takes the text,
// Escape leaves it as it was.

import React from "react";
import { cn } from "@/lib/utils";
import type { TextTarget } from "./textTarget";

/** Bytes a text takes in the project: one per character (Latin-1), two per line break. */
const stored = (text: string) => text.replace(/\r?\n/g, "\r\n");

const tooWide = (text: string) => [...text].filter((c) => c.length > 1 || c.charCodeAt(0) > 255);

type Props = {
  target: TextTarget;
  zoom: number;
  onCommit: (text: string) => void;
  onCancel: () => void;
};

export const CanvasTextEditor = ({ target, zoom, onCommit, onCancel }: Props) => {
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const [text, setText] = React.useState(() => target.value.replace(/\r\n/g, "\n"));
  // Why the last key was not taken, if it wasn't.
  const [refused, setRefused] = React.useState<string | null>(null);
  const done = React.useRef(false);

  React.useEffect(() => {
    const box = ref.current;
    if (!box) return;
    box.focus();
    box.select();
  }, []);

  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit && stored(text) !== target.value) onCommit(stored(text));
    else onCancel();
  };

  const change = (typed: string) => {
    const next = target.multiline ? typed : typed.replace(/[\r\n]+/g, " ");
    const odd = tooWide(next);
    if (odd.length > 0) {
      setRefused(`${odd[0]} can't be stored: the project holds Latin-1 text only.`);
      return;
    }
    if (target.max !== undefined && stored(next).length > target.max && next.length > text.length) {
      setRefused(`It holds ${target.max} ${target.max === 1 ? "character" : "characters"} (its maximum length).`);
      return;
    }
    setRefused(null);
    setText(next);
  };

  const { rect } = target;
  // Small components still get a box one can type in; it stays centred on them.
  const width = Math.max(rect.w * zoom, 96);
  const height = Math.max(rect.h * zoom, 24);
  const left = rect.x * zoom - (width - rect.w * zoom) / 2;
  const top = rect.y * zoom - (height - rect.h * zoom) / 2;
  const fontSize = Math.max(11, Math.min(height * 0.8, target.size * zoom * 0.78));
  const used = stored(text).length;
  const full = target.max !== undefined && used >= target.max;
  // One line sits in the middle of the box, as the display centres it.
  const padY = target.multiline ? 2 : Math.max(0, (height - fontSize * 1.2) / 2 - 1);

  return (
    <div
      data-text-editor
      className="absolute z-10"
      style={{ left, top, width }}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
    >
      <textarea
        ref={ref}
        aria-label={target.label}
        rows={1}
        spellCheck={false}
        value={text}
        onChange={(event) => change(event.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            finish(false);
          } else if (event.key === "Enter" && !(target.multiline && event.shiftKey)) {
            event.preventDefault();
            finish(true);
          }
        }}
        className="block w-full resize-none overflow-hidden rounded-[2px] border-0 bg-slate-950 px-1 outline-none ring-2 ring-sky-400 selection:bg-sky-500/50"
        style={{
          height,
          fontSize,
          lineHeight: 1.2,
          paddingTop: padY,
          paddingBottom: 0,
          textAlign: target.align,
          color: target.colour ?? "#f1f5f9",
          caretColor: "#38bdf8",
          fontFamily: '"DIN Alternate", "Bahnschrift", "Arial Narrow", ui-sans-serif, system-ui, sans-serif',
        }}
      />
      <div className="pointer-events-none absolute left-0 top-full mt-1 flex max-w-[320px] items-start gap-1.5 whitespace-nowrap">
        {target.max !== undefined && (
          <span
            data-text-count
            className={cn(
              "rounded-sm px-1 text-[11px] tabular-nums leading-4",
              full ? "bg-amber-400 text-slate-950" : "bg-slate-900/90 text-slate-300"
            )}
          >
            {used} / {target.max}
          </span>
        )}
        <span
          data-text-hint
          className={cn(
            "rounded-sm bg-slate-900/90 px-1 text-[11px] leading-4",
            refused ? "whitespace-normal text-amber-300" : "text-slate-400"
          )}
        >
          {refused ?? (target.multiline ? "Enter sets it · Shift Enter new line · Esc cancels" : "Enter sets it · Esc cancels")}
        </span>
      </div>
    </div>
  );
};
