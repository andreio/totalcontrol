import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  BringToFront,
  ChevronDown,
  ChevronUp,
  LucideIcon,
  SendToBack,
  StretchHorizontal,
  StretchVertical,
} from "lucide-react";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Catalog } from "../api";
import { CanvasActions, SelectionFacts, STRUCTURE_OFF_REASON } from "../shell/actions";
import { InsertPalette, PaletteBlock } from "./insertPalette";

type ToolProps = {
  icon: LucideIcon;
  label: string;
  keys?: string;
  disabled?: boolean;
  onClick: () => void;
};

export const ToolButton = ({ icon: Icon, label, keys, disabled, onClick }: ToolProps) => (
  <Tip label={label} keys={keys}>
    {/* The span keeps the tooltip working while the button is disabled. */}
    <span className="flex">
      <button
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className="flex size-7 items-center justify-center rounded-md text-slate-300 outline-none hover:bg-slate-800 hover:text-slate-50 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:pointer-events-none disabled:text-slate-600"
      >
        <Icon className="size-4" />
      </button>
    </span>
  </Tip>
);

const Divider = () => <span className="mx-1 h-4 w-px shrink-0 bg-slate-700" />;

type Props = {
  /** Blocks the insert palette offers above the components. */
  blocks?: PaletteBlock[];
  onPickBlock?: (id: string) => void;
  catalog: Catalog | null;
  facts: SelectionFacts;
  actions: CanvasActions;
  insertOpen: boolean;
  onInsertOpenChange: (open: boolean) => void;
  nextId: number;
  freeIds: number[];
  slot: number | null;
  onSlot: (slot: number | null) => void;
  className?: string;
};

/** Floats over the stage: insert, then what can be done with the selection. */
export const CanvasToolbar = ({
  blocks,
  onPickBlock,
  catalog,
  facts,
  actions,
  insertOpen,
  onInsertOpenChange,
  nextId,
  freeIds,
  slot,
  onSlot,
  className,
}: Props) => {
  const none = facts.movable === 0;
  const few = facts.movable < 2;
  const target = facts.movable === 1 ? "the page" : "each other";
  const noOrder = facts.count === 0 || facts.structure === "off";
  const order = (label: string) => (facts.structure === "off" ? STRUCTURE_OFF_REASON : label);
  return (
    <div
      data-canvas-toolbar
      className={cn(
        "flex items-center rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-lg shadow-black/40",
        className
      )}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <InsertPalette
        blocks={facts.structure === "off" ? undefined : blocks}
        onPickBlock={onPickBlock}
        catalog={facts.structure === "off" ? null : catalog}
        open={insertOpen}
        onOpenChange={onInsertOpenChange}
        onPick={actions.insert}
        nextId={nextId}
        freeIds={freeIds}
        slot={slot}
        onSlot={onSlot}
      />
      <Divider />
      <ToolButton icon={AlignStartVertical} label={`Align left edges to ${target}`} disabled={none} onClick={() => actions.align("left")} />
      <ToolButton icon={AlignCenterVertical} label={`Centre horizontally on ${target}`} disabled={none} onClick={() => actions.align("centerX")} />
      <ToolButton icon={AlignEndVertical} label={`Align right edges to ${target}`} disabled={none} onClick={() => actions.align("right")} />
      <ToolButton icon={AlignStartHorizontal} label={`Align top edges to ${target}`} disabled={none} onClick={() => actions.align("top")} />
      <ToolButton icon={AlignCenterHorizontal} label={`Centre vertically on ${target}`} disabled={none} onClick={() => actions.align("centerY")} />
      <ToolButton icon={AlignEndHorizontal} label={`Align bottom edges to ${target}`} disabled={none} onClick={() => actions.align("bottom")} />
      <Divider />
      <ToolButton icon={AlignHorizontalSpaceAround} label="Space out evenly, left to right (3 or more)" disabled={facts.movable < 3} onClick={() => actions.distribute("x")} />
      <ToolButton icon={AlignVerticalSpaceAround} label="Space out evenly, top to bottom (3 or more)" disabled={facts.movable < 3} onClick={() => actions.distribute("y")} />
      <ToolButton icon={StretchHorizontal} label="Same width as the one selected last" disabled={few} onClick={() => actions.match("w")} />
      <ToolButton icon={StretchVertical} label="Same height as the one selected last" disabled={few} onClick={() => actions.match("h")} />
      <Divider />
      <ToolButton icon={BringToFront} label={order("Bring to front")} keys="]" disabled={noOrder} onClick={() => actions.arrange("front")} />
      <ToolButton icon={ChevronUp} label={order("Bring forward")} keys="⌘]" disabled={noOrder} onClick={() => actions.arrange("forward")} />
      <ToolButton icon={ChevronDown} label={order("Send backward")} keys="⌘[" disabled={noOrder} onClick={() => actions.arrange("backward")} />
      <ToolButton icon={SendToBack} label={order("Send to back")} keys="[" disabled={noOrder} onClick={() => actions.arrange("back")} />
    </div>
  );
};
