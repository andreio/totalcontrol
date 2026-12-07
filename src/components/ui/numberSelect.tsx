import * as SelectPrimitive from "@radix-ui/react-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select";
import { cn } from "@/lib/utils";

// labelOffset and format change only what is shown: MIDI channels are stored
// 0-15 and shown 1-16, a delay is stored in steps of 10 ms and shown in ms.
export const NumberSelect = ({
  min,
  max,
  labelOffset = 0,
  format,
  className,
  ...props
}: SelectPrimitive.SelectProps & {
  min: number;
  max: number;
  labelOffset?: number;
  format?: (value: number) => string;
  className?: string;
}) => (
  <Select {...props}>
    <SelectTrigger className={cn("bg-slate-900 w-20", className)}>
      <SelectValue placeholder="Select..." />
    </SelectTrigger>
    <SelectContent>
      {[...Array(max - min + 1).keys()].map((value) => (
        <SelectItem key={value} value={(value + min).toString()}>
          {format
            ? format(value + min)
            : (value + min + labelOffset).toString()}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);
