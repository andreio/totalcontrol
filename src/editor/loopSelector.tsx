import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RACK_CHANNELS, RACK_LOOPS } from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import { cn, loopLabel } from "@/lib/utils";

// The two groups of the list: the 7 loops, then the 2 channel switches.
const GROUPS = [
  { label: "Loops", from: 0, length: RACK_LOOPS },
  { label: "Channels", from: RACK_LOOPS, length: RACK_CHANNELS },
];

// One of the 9 rack loops, by name.
export const LoopSelector = ({
  loopIndex,
  onLoopSelect,
  className,
}: {
  loopIndex: number;
  onLoopSelect: (loopIndex: number) => void;
  className?: string;
}) => {
  const loopNames = useStateContext().getRackLoopNames();
  return (
    <Select
      value={loopIndex.toString()}
      onValueChange={(value) => onLoopSelect(+value)}
    >
      <SelectTrigger className={cn("w-[280px] bg-slate-900", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {GROUPS.map(({ label, from, length }) => (
          <SelectGroup key={label}>
            <SelectLabel className="bg-slate-300 text-slate-700">
              {label}
            </SelectLabel>
            {Array.from({ length }).map((_, index) => (
              <SelectItem
                value={(from + index).toString()}
                key={`selectLoop-${from + index}`}
              >
                {loopLabel(loopNames, from + index)}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
};
