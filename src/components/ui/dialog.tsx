import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

// A list of a select that is open inside the dialog. The select package brings
// its own copy of Radix's layer code, so the dialog does not know that a layer
// lies above it: one Esc would close both, and the select, closing last, would
// put back the `pointer-events: none` it found on the body when it opened,
// leaving the whole page dead to the mouse. The two copies also see the same
// key event, and the dialog's, which comes first, marks it as handled, so the
// list can't be left to close by itself either. So while a list is open, Esc
// never reaches Radix: the list is closed the one other way it closes, a blur
// of the window, and the dialog stays.
const OPEN_LIST = '[role="listbox"][data-state="open"]';
const OPEN_LAYER = `${OPEN_LIST}, [role="dialog"][data-state="open"], [role="menu"][data-state="open"]`;

/** Once no layer is open any more, nothing may keep the page from taking the mouse. */
const releasePointer = () => {
  if (
    document.body.style.pointerEvents === "none" &&
    !document.querySelector(OPEN_LAYER)
  )
    document.body.style.pointerEvents = "";
};

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    hideClose?: boolean;
  }
>(({ className, children, hideClose, ...props }, ref) => {
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !document.querySelector(OPEN_LIST)) return;
      event.stopPropagation();
      event.preventDefault();
      window.dispatchEvent(new Event("blur"));
    };
    // On the window, in the capture phase: before the listeners Radix keeps on the document.
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      // After the layers' own clean-up, and again once their closing animations are over.
      window.setTimeout(releasePointer, 0);
      window.setTimeout(releasePointer, 400);
    };
  }, []);
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/70 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          "overflow-auto fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-full max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-lg border border-slate-700 bg-slate-900 p-5 text-[13px] text-slate-200 shadow-2xl shadow-black/60 outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
          className,
        )}
        {...props}
      >
        {children}
        {!hideClose && (
          <DialogPrimitive.Close
            className="absolute right-3 top-3 rounded-md p-1 text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
            aria-label="Close"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
});
DialogContent.displayName = "DialogContent";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-base font-semibold text-slate-50", className)}
    {...props}
  />
));
DialogTitle.displayName = "DialogTitle";

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-[13px] leading-relaxed text-slate-400", className)}
    {...props}
  />
));
DialogDescription.displayName = "DialogDescription";

export {
  Dialog,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogDescription,
};
