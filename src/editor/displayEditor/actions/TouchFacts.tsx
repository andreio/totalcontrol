// Rows for what a touch does without any code: the display reporting it to
// the firmware (`sendkey`), and the keyboard a component opens (`key`).

import { Keyboard, Radio, X } from "lucide-react";
import { FactRow } from "./ActionList";

const removeClass =
  "inline-flex size-[18px] shrink-0 items-center justify-center rounded text-slate-500 opacity-0 outline-none transition-opacity hover:bg-slate-700 hover:text-slate-100 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-sky-500 group-hover:opacity-100";

/** "Tell the firmware (touch id 14)", with what the firmware makes of it. */
export const ReportRow = ({
  id,
  name,
  note,
  onStop,
}: {
  id: number;
  /** The firmware's name for the id, when it is known. */
  name?: string;
  /** A sentence on what the firmware does with it. */
  note?: string | null;
  /** Stop reporting this touch. Without it the row can't be removed here. */
  onStop?: () => void;
}) => (
  <FactRow
    icon={Radio}
    tone="firmware"
    after={
      onStop && (
        <button type="button" data-report-stop aria-label="Stop reporting" title="Stop reporting this touch" className={removeClass} onClick={onStop}>
          <X className="size-3.5" />
        </button>
      )
    }
  >
    <span data-report-row={id}>
      Tell the firmware{" "}
      <span className="text-slate-400">
        (touch id <span className="font-mono text-[12px] text-emerald-200">{id}</span>
        {name && (
          <>
            , <span className="font-mono text-[12px] text-emerald-200">{name}</span>
          </>
        )}
        )
      </span>
    </span>
    {note && <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{note}</span>}
  </FactRow>
);

export const KeyboardRow = ({ page, number }: { page: string | null; number: number }) => (
  <FactRow icon={Keyboard}>
    Touching it opens the keyboard{" "}
    <span className="font-mono text-[12px] font-medium text-slate-50">{page ?? `number ${number}`}</span>
    <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">Set under Touch, not in code. The keyboard page writes what was typed back and returns.</span>
  </FactRow>
);
