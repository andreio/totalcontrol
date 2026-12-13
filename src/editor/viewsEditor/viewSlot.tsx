import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  IViewSlot,
  MOMENTARY_HINT,
  MOMENTARY_TYPES,
  TargetType,
  TargetTypeToText,
  VIEW_SLOT_TYPES,
} from "@/consts";
import { shipped } from "@/editor/amplifire/store";
import { useStateContext } from "@/hooks/useStateContext";
import { namBlocks } from "@/lib/nam";
import { cn, targetName, targetPlace } from "@/lib/utils";
import { TargetIcon, TargetSelect } from "../targetSelect";

// One look per kind, as on the pedal: a loop is framed in the pedal's green,
// a rack preset in its cream, a preset and a function are plain tiles, an
// empty slot a dashed outline. The NAMplifire's are framed in amber.
const TILE: Record<TargetType, string> = {
  [TargetType.none]: "border-dashed border-slate-400 bg-transparent",
  [TargetType.loop]: "border-lime-400 bg-lime-950/60",
  [TargetType.rackPreset]: "border-orange-100 bg-stone-800",
  [TargetType.preset]: "border-slate-950 bg-slate-800",
  [TargetType.bankPreset]: "border-slate-950 bg-slate-800",
  [TargetType.function]: "border-slate-950 bg-slate-800",
  [TargetType.namBlock]: "border-amber-400 bg-amber-950/50",
  [TargetType.namPreset]: "border-amber-400 bg-amber-950/50",
  [TargetType.namFunction]: "border-amber-400 bg-amber-950/50",
};

// The target a slot starts with when its type is chosen: the first block
// that can be switched for a NAM block, else 0.
const firstTarget = (type: TargetType) =>
  type === TargetType.namBlock
    ? namBlocks(shipped())[0]?.block.index ?? 0
    : 0;

// A slot of a view as one tile: the footswitch, what the pedal shows on it,
// and the type and target it is set to.
export const ViewSlot = ({
  index,
  slot,
  onChange,
}: {
  // The footswitch, 0-7.
  index: number;
  slot: IViewSlot;
  onChange: (slot: IViewSlot) => void;
}) => {
  const state = useStateContext();
  const isEmpty = slot.type === TargetType.none;
  return (
    <div
      role="group"
      aria-label={`Footswitch ${index + 1}`}
      className={cn(
        "flex flex-col gap-2 rounded-md border p-2 transition-colors",
        TILE[slot.type] ?? TILE[TargetType.preset]
      )}
    >
      <div className="flex h-7 items-center gap-2">
        <span
          title={`Footswitch ${index + 1}`}
          className="flex size-6 shrink-0 items-center justify-center rounded-full border border-slate-400 text-xs"
        >
          {index + 1}
        </span>
        <TargetIcon type={slot.type} target={slot.target} />
        <span
          className={cn(
            "truncate text-sm font-medium",
            isEmpty && "font-normal text-slate-400"
          )}
        >
          {isEmpty
            ? "Empty"
            : targetName(slot.type, slot.target, state, shipped())}
        </span>
        <span className="ml-auto shrink-0 text-xs text-slate-400">
          {targetPlace(slot.type, slot.target)}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Select
          value={slot.type.toString()}
          // The target of one type means nothing to another.
          onValueChange={(value) =>
            onChange({
              type: +value,
              target: firstTarget(+value),
              momentary: slot.momentary && MOMENTARY_TYPES.includes(+value),
            })
          }
        >
          <SelectTrigger
            className="w-auto min-w-0 flex-1 bg-slate-900"
            aria-label={`Footswitch ${index + 1} type`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {VIEW_SLOT_TYPES.map((type) => (
              <SelectItem key={type} value={type.toString()}>
                {TargetTypeToText[type]}
              </SelectItem>
            ))}
            {/* From a newer firmware: shown as it is, and kept. */}
            {!VIEW_SLOT_TYPES.includes(slot.type) && (
              <SelectItem value={slot.type.toString()}>
                Type {slot.type}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
        {MOMENTARY_TYPES.includes(slot.type) && (
          <label
            className="flex shrink-0 items-center gap-2 text-xs"
            title={MOMENTARY_HINT}
          >
            Momentary
            <Switch
              className="bg-slate-900"
              checked={slot.momentary}
              onCheckedChange={(momentary) => onChange({ ...slot, momentary })}
            />
          </label>
        )}
      </div>
      {/* The room of the target select, also when there is none. */}
      <div className="h-9">
        <TargetSelect
          type={slot.type}
          target={slot.target}
          onChange={(target) => onChange({ ...slot, target })}
          className="w-full"
        />
      </div>
    </div>
  );
};
