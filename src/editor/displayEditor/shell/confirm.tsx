import React from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type ConfirmOptions = {
  title: string;
  body: React.ReactNode;
  confirm: string;
  cancel?: string;
  danger?: boolean;
};

export type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const button =
  "h-8 rounded-md px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-sky-400";

/** A question in the editor's own dialog; resolves to true when confirmed. */
export function useConfirm(): [Confirm, React.ReactNode] {
  const [asked, setAsked] = React.useState<
    (ConfirmOptions & { resolve: (answer: boolean) => void }) | null
  >(null);
  const confirm = React.useCallback<Confirm>(
    (options) => new Promise((resolve) => setAsked({ ...options, resolve })),
    []
  );
  const answer = (value: boolean) => {
    asked?.resolve(value);
    setAsked(null);
  };
  const dialog = (
    <Dialog open={asked !== null} onOpenChange={(open) => !open && answer(false)}>
      {asked && (
        <DialogContent hideClose data-confirm>
          <DialogTitle>{asked.title}</DialogTitle>
          <DialogDescription asChild>
            <div>{asked.body}</div>
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <button
              data-confirm-cancel
              className={cn(button, "border border-slate-700 text-slate-200 hover:bg-slate-800")}
              onClick={() => answer(false)}
            >
              {asked.cancel ?? "Cancel"}
            </button>
            <button
              data-confirm-ok
              className={cn(
                button,
                asked.danger
                  ? "bg-red-500 text-white hover:bg-red-400"
                  : "bg-sky-500 text-white hover:bg-sky-400"
              )}
              onClick={() => answer(true)}
            >
              {asked.confirm}
            </button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
  return [confirm, dialog];
}
