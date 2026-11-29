import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

const TooltipProvider = TooltipPrimitive.Provider;
const Tooltip = TooltipPrimitive.Root;
const TooltipTrigger = TooltipPrimitive.Trigger;

const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 6, ...props }, ref) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      collisionPadding={8}
      className={cn(
        "z-[60] max-w-64 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-xs leading-snug text-slate-100 shadow-lg shadow-black/40",
        className
      )}
      {...props}
    />
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = "TooltipContent";

/** A key cap, for shortcut hints inside tooltips and menus. */
const Kbd = ({ className, ...props }: React.HTMLAttributes<HTMLElement>) => (
  <kbd
    className={cn(
      "rounded border border-slate-700 bg-slate-950 px-1 font-sans text-[11px] leading-4 text-slate-400",
      className
    )}
    {...props}
  />
);

/** The usual case: a short label, and optionally the keys that do the same. */
const Tip = ({
  label,
  keys,
  side,
  children,
}: {
  label: React.ReactNode;
  keys?: string;
  side?: "top" | "right" | "bottom" | "left";
  children: React.ReactElement;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side={side}>
      <span className="flex items-center gap-2">
        <span>{label}</span>
        {keys && <Kbd>{keys}</Kbd>}
      </span>
    </TooltipContent>
  </Tooltip>
);

export { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent, Tip, Kbd };
