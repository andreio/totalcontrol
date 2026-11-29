import * as SelectPrimitive from "@radix-ui/react-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select";

// labelOffset changes only what is shown: MIDI channels are stored 0-15 and
// shown 1-16.
export const NumberSelect = ({
  min,
  max,
  labelOffset = 0,
  ...props
}: SelectPrimitive.SelectProps & {
  min: number;
  max: number;
  labelOffset?: number;
}) => (
  <Select {...props}>
    <SelectTrigger className="bg-slate-900 w-20">
      <SelectValue placeholder="Select..." />
    </SelectTrigger>
    <SelectContent>
      {[...Array(max - min + 1).keys()].map((value) => (
        <SelectItem key={value} value={(value + min).toString()}>
          {(value + min + labelOffset).toString()}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);
