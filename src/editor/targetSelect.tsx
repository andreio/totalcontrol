import { NumberSelect } from "@/components/ui/numberSelect";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  BUTTON_LABELS,
  EDITOR_PANE,
  NAM_FUNCTIONS,
  NAM_PRESETS,
  PRESETS_TO_BANK,
  TargetType,
  VIEW_FUNCTIONS,
} from "@/consts";
import { shipped } from "@/editor/amplifire/store";
import { namBlockLabel, namBlocks, namPresetText } from "@/lib/nam";
import { cn } from "@/lib/utils";
import {
  ArrowBigDownIcon,
  ArrowBigUpIcon,
  ArrowLeftRightIcon,
  ChevronsDownIcon,
  ChevronsUpIcon,
  CircleDotIcon,
  DatabaseIcon,
  GuitarIcon,
  LayersIcon,
  ListMusicIcon,
  PowerIcon,
  RepeatIcon,
  SpeakerIcon,
  SquareFunctionIcon,
  TimerIcon,
} from "lucide-react";
import { LoopSelector } from "./loopSelector";
import { PresetSelector } from "./presetSelector";

// The kinds of target, as the pedal draws them: the loop icon and the amp
// icon of its LOOPS and RACK buttons. The pedal has no icon for a preset:
// here a controller preset is a footswitch, and a bank preset a stack of them.
// A NAM block is its on/off, a NAM preset one of the NAMplifire's list.
const ICON = {
  [TargetType.loop]: RepeatIcon,
  [TargetType.rackPreset]: SpeakerIcon,
  [TargetType.preset]: CircleDotIcon,
  [TargetType.bankPreset]: LayersIcon,
  [TargetType.function]: SquareFunctionIcon,
  [TargetType.namBlock]: PowerIcon,
  [TargetType.namPreset]: ListMusicIcon,
  [TargetType.namFunction]: GuitarIcon,
};

// A function has an icon of its own, in the order of VIEW_FUNCTIONS: bank
// down, bank up, next view, tap tempo, save (the pedal's Save icon).
const FUNCTION_ICON = [
  ArrowBigDownIcon,
  ArrowBigUpIcon,
  ArrowLeftRightIcon,
  TimerIcon,
  DatabaseIcon,
];

// In the order of NAM_FUNCTIONS: Preset -, Preset +.
const NAM_FUNCTION_ICON = [ChevronsDownIcon, ChevronsUpIcon];

const ICON_TINT = {
  [TargetType.loop]: "text-sky-300",
  [TargetType.rackPreset]: "text-violet-300",
  [TargetType.preset]: "text-slate-300",
  [TargetType.bankPreset]: "text-slate-300",
  [TargetType.function]: "text-slate-300",
  [TargetType.namBlock]: "text-amber-300",
  [TargetType.namPreset]: "text-amber-300",
  [TargetType.namFunction]: "text-amber-300",
};

const hasIcon = (type: TargetType): type is keyof typeof ICON => type in ICON;

// Nothing for None, and for a type from a newer firmware.
export const TargetIcon = ({
  type,
  target,
  className,
}: {
  type: TargetType;
  // Chooses the icon of a function.
  target?: number;
  className?: string;
}) => {
  if (!hasIcon(type)) {
    return null;
  }
  const Icon =
    (type === TargetType.function &&
      target !== undefined &&
      FUNCTION_ICON[target]) ||
    (type === TargetType.namFunction &&
      target !== undefined &&
      NAM_FUNCTION_ICON[target]) ||
    ICON[type];
  return (
    <Icon
      aria-hidden
      className={cn("size-4 shrink-0", ICON_TINT[type], className)}
    />
  );
};

// The target of a quick link or of a slot of a view: a loop, a rack preset, a
// controller preset, preset 1-8 of the bank, a function, or the NAMplifire's
// block, preset or function, chosen with the selector of its type.
export const TargetSelect = ({
  type,
  target,
  onChange,
  className,
}: {
  type: TargetType;
  target: number;
  onChange: (target: number) => void;
  className?: string;
}) => {
  switch (type) {
    case TargetType.loop:
      return (
        <LoopSelector
          loopIndex={target}
          onLoopSelect={onChange}
          className={className}
        />
      );
    case TargetType.rackPreset:
      return (
        <PresetSelector
          pane={EDITOR_PANE.RACK}
          presetIndex={target}
          onPresetSelect={onChange}
          className={className}
        />
      );
    case TargetType.preset:
      return (
        <PresetSelector
          pane={EDITOR_PANE.CONTROL}
          presetIndex={target}
          onPresetSelect={onChange}
          className={className}
        />
      );
    // Stored 0-7, shown 1-8 with the footswitch's letter.
    case TargetType.bankPreset:
      return (
        <NumberSelect
          min={0}
          max={PRESETS_TO_BANK - 1}
          format={(value) => `Preset ${value + 1} (${BUTTON_LABELS[value]})`}
          value={target.toString()}
          onValueChange={(value) => onChange(+value)}
          className={cn("w-[280px]", className)}
        />
      );
    case TargetType.function:
      return (
        <Select
          value={target.toString()}
          onValueChange={(value) => onChange(+value)}
        >
          <SelectTrigger className={cn("w-[280px] bg-slate-900", className)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {VIEW_FUNCTIONS.map((name, index) => (
              <SelectItem key={name} value={index.toString()}>
                {name}
              </SelectItem>
            ))}
            {/* From a newer firmware: shown as it is, and kept. */}
            {!(target in VIEW_FUNCTIONS) && (
              <SelectItem value={target.toString()}>
                Function {target}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      );
    // A block that has an "on" parameter, by its place in the schema.
    case TargetType.namBlock: {
      const schema = shipped();
      const blocks = namBlocks(schema);
      return (
        <Select
          value={target.toString()}
          onValueChange={(value) => onChange(+value)}
        >
          <SelectTrigger className={cn("w-[280px] bg-slate-900", className)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {blocks.map(({ block }) => (
              <SelectItem key={block.id} value={block.index.toString()}>
                {namBlockLabel(schema, block)}
              </SelectItem>
            ))}
            {/* From another schema: shown as it is, and kept. */}
            {!blocks.some(({ block }) => block.index === target) && (
              <SelectItem value={target.toString()}>Block {target}</SelectItem>
            )}
          </SelectContent>
        </Select>
      );
    }
    // Stored 0-127, shown 1-128 as the NAMplifire's pages show it.
    case TargetType.namPreset:
      return (
        <NumberSelect
          min={0}
          max={NAM_PRESETS - 1}
          format={(value) => `Preset ${namPresetText(value)}`}
          value={target.toString()}
          onValueChange={(value) => onChange(+value)}
          className={cn("w-[280px]", className)}
        />
      );
    case TargetType.namFunction:
      return (
        <Select
          value={target.toString()}
          onValueChange={(value) => onChange(+value)}
        >
          <SelectTrigger className={cn("w-[280px] bg-slate-900", className)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {NAM_FUNCTIONS.map((name, index) => (
              <SelectItem key={name} value={index.toString()}>
                {name}
              </SelectItem>
            ))}
            {/* From a newer firmware: shown as it is, and kept. */}
            {!(target in NAM_FUNCTIONS) && (
              <SelectItem value={target.toString()}>
                Function {target}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      );
    default:
      return null;
  }
};
