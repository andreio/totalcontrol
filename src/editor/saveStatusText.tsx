import { SaveStatus } from "@/consts";
import { cn } from "@/lib/utils";
import { CheckIcon, TriangleAlertIcon } from "lucide-react";

// Beside a Save button: whether the shown preset is on the pedal as it is
// shown here.
export const SaveStatusText = ({
  dirty,
  status,
}: {
  // The preset has edits the pedal doesn't have.
  dirty: boolean;
  status: SaveStatus;
}) => {
  const className = "flex items-center gap-1 text-sm";
  if (status === "saving") {
    return <span className={cn(className, "text-slate-300")}>Saving...</span>;
  }
  if (status === "noAnswer") {
    return (
      <span className={cn(className, "text-amber-300")}>
        <TriangleAlertIcon className="size-4 shrink-0" />
        No answer from the pedal: not saved
      </span>
    );
  }
  if (dirty) {
    return (
      <span className={cn(className, "text-amber-300")}>Unsaved changes</span>
    );
  }
  if (status === "saved") {
    return (
      <span className={cn(className, "text-green-400")}>
        <CheckIcon className="size-4 shrink-0" />
        Saved
      </span>
    );
  }
  return null;
};
