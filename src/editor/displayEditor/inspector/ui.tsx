// Small building blocks of the inspector: popover, tooltip, select, segmented
// control, and state that is remembered between components and sessions.

import React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import * as SelectPrimitive from "@radix-ui/react-select";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

export const fieldClass =
  "h-7 w-full min-w-0 rounded-md border border-slate-700 bg-slate-950 px-2 text-[13px] text-slate-100 outline-none transition-colors placeholder:text-slate-500 hover:border-slate-600 focus:border-sky-500 focus-visible:border-sky-500 disabled:cursor-not-allowed disabled:opacity-50";

export const headingClass = "text-[11px] font-medium uppercase tracking-wide text-slate-500";

// ---- Popover --------------------------------------------------------------------------

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverClose = PopoverPrimitive.Close;

export const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(({ className, align = "end", sideOffset = 6, collisionPadding = 8, ...props }, ref) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      tabIndex={-1}
      // Focus the popover itself: focusing its first button would pop that
      // button's tooltip open.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        (event.currentTarget as HTMLElement | null)?.focus();
      }}
      className={cn(
        "z-50 rounded-lg border border-slate-700 bg-slate-900 text-[13px] text-slate-100 shadow-xl shadow-black/50 outline-none",
        className
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = "InspectorPopoverContent";

// ---- Tooltip --------------------------------------------------------------------------

export const TooltipProvider = TooltipPrimitive.Provider;

/** Explains the thing under the pointer; `content` may be several lines. */
export const Hint = ({
  content,
  children,
  side = "left",
}: {
  content: React.ReactNode;
  children: React.ReactElement;
  side?: "left" | "top" | "bottom" | "right";
}) => (
  <TooltipPrimitive.Root>
    <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        side={side}
        sideOffset={8}
        collisionPadding={8}
        className="z-[60] max-w-[260px] rounded-md border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs leading-relaxed text-slate-300 shadow-lg shadow-black/50"
      >
        {content}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  </TooltipPrimitive.Root>
);

// ---- Select ---------------------------------------------------------------------------

export type Option = { value: number; label: string; help?: string };

/** A drop-down of named values. A value without a name is listed as a number. */
export const Select = ({
  value,
  mixed,
  options,
  disabled,
  ariaLabel,
  onChange,
}: {
  value: number;
  mixed?: boolean;
  options: Option[];
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (value: number) => void;
}) => {
  const listed = options.some((o) => o.value === value)
    ? options
    : [{ value, label: String(value), help: "A value without a name." }, ...options];
  return (
    <SelectPrimitive.Root
      value={mixed ? "" : String(value)}
      disabled={disabled}
      onValueChange={(next) => next !== "" && onChange(Number(next))}
    >
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        className={cn(fieldClass, "flex items-center justify-between gap-1 text-left data-[placeholder]:text-slate-500")}
      >
        <span className="truncate">
          <SelectPrimitive.Value placeholder="Mixed" />
        </span>
        <SelectPrimitive.Icon>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className="z-50 max-h-[min(var(--radix-select-content-available-height),360px)] min-w-[var(--radix-select-trigger-width)] max-w-[300px] overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-[13px] text-slate-100 shadow-xl shadow-black/50"
        >
          <SelectPrimitive.Viewport className="p-1">
            {listed.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={String(option.value)}
                className="relative flex cursor-default select-none flex-col rounded-md py-1.5 pl-7 pr-2 outline-none data-[highlighted]:bg-slate-800"
              >
                <span className="absolute left-2 top-2">
                  <SelectPrimitive.ItemIndicator>
                    <Check className="h-3.5 w-3.5 text-sky-400" />
                  </SelectPrimitive.ItemIndicator>
                </span>
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                {option.help && <span className="text-xs leading-snug text-slate-400">{option.help}</span>}
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
};

// ---- Segmented control ------------------------------------------------------------------

export type Segment = { value: number; label: string; help?: string; icon?: React.ReactNode };

/** A few mutually exclusive choices side by side. */
export const Segmented = ({
  value,
  mixed,
  segments,
  disabled,
  ariaLabel,
  className,
  onChange,
}: {
  value: number;
  mixed?: boolean;
  segments: Segment[];
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  onChange: (value: number) => void;
}) => (
  <div
    role="radiogroup"
    aria-label={ariaLabel}
    className={cn(
      "flex h-7 min-w-0 rounded-md border border-slate-700 bg-slate-950 p-0.5",
      disabled && "opacity-50",
      className
    )}
  >
    {segments.map((segment) => {
      const active = !mixed && segment.value === value;
      const button = (
        <button
          key={segment.value}
          type="button"
          role="radio"
          aria-checked={active}
          aria-label={segment.icon ? segment.label : undefined}
          disabled={disabled}
          className={cn(
            "flex min-w-0 flex-1 items-center justify-center rounded px-1.5 text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-sky-500",
            active ? "bg-slate-700 text-slate-50" : "text-slate-400 hover:text-slate-200"
          )}
          onClick={() => onChange(segment.value)}
        >
          {segment.icon ?? <span className="truncate">{segment.label}</span>}
        </button>
      );
      return segment.icon || segment.help ? (
        <Hint
          key={segment.value}
          side="top"
          content={
            segment.help ? (
              <>
                <span className="text-slate-100">{segment.label}</span>
                <br />
                {segment.help}
              </>
            ) : (
              segment.label
            )
          }
        >
          {button}
        </Hint>
      ) : (
        button
      );
    })}
  </div>
);

// ---- Toggle -----------------------------------------------------------------------------

/** An on/off switch; `mixed` draws it half way. */
export const Toggle = ({
  checked,
  mixed,
  disabled,
  ariaLabel,
  onChange,
}: {
  checked: boolean;
  mixed?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (checked: boolean) => void;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={mixed ? "mixed" : checked}
    aria-label={ariaLabel}
    disabled={disabled}
    className={cn(
      "relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50",
      mixed ? "bg-slate-600" : checked ? "bg-sky-500" : "bg-slate-700"
    )}
    onClick={() => onChange(mixed ? true : !checked)}
  >
    <span
      className={cn(
        "block h-3.5 w-3.5 rounded-full bg-white transition-transform",
        mixed ? "translate-x-[9px] scale-y-[0.3] rounded-sm" : checked ? "translate-x-4" : "translate-x-0.5"
      )}
    />
  </button>
);
