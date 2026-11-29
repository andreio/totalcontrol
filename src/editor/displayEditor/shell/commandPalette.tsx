import React from "react";
import { LucideIcon } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/tooltip";
import { keysFor } from "./keys";

export type PaletteCommand = {
  id: string;
  group: string;
  title: string;
  /** Shown after the title, in a quieter voice: a type, a page name. */
  detail?: string;
  /** More words to find it by. */
  keywords?: string;
  keys?: string;
  icon?: LucideIcon;
  disabled?: boolean;
  run: () => void;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: PaletteCommand[];
};

/** ⌘K: every action, and a jump to any page, component or macro. */
export const CommandPalette = ({ open, onOpenChange, commands }: Props) => {
  const groups = React.useMemo(() => {
    const map = new Map<string, PaletteCommand[]>();
    for (const command of commands) map.set(command.group, [...(map.get(command.group) ?? []), command]);
    return [...map.entries()];
  }, [commands]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className="top-[18%] max-w-[560px] translate-y-0 gap-0 overflow-hidden p-0" data-palette>
        <DialogTitle className="sr-only">Find an action or a place</DialogTitle>
        <DialogDescription className="sr-only">
          Type to find an action, a page, a component or a macro
        </DialogDescription>
        <Command loop>
          <CommandInput placeholder="Find an action, page, component or macro…" data-palette-input />
          <CommandList>
            <CommandEmpty>Nothing found.</CommandEmpty>
            {groups.map(([group, items]) => (
              <CommandGroup key={group} heading={group}>
                {items.map((command) => (
                  <CommandItem
                    key={command.id}
                    value={`${command.title} ${command.detail ?? ""} ${command.keywords ?? ""} ${command.id}`}
                    disabled={command.disabled}
                    data-command={command.id}
                    onSelect={() => {
                      onOpenChange(false);
                      // Let the dialog give the focus back before the command acts.
                      setTimeout(command.run, 0);
                    }}
                  >
                    {command.icon ? <command.icon /> : <span className="size-3.5 shrink-0" />}
                    <span className="truncate">{command.title}</span>
                    {command.detail && <span className="truncate text-xs text-slate-500">{command.detail}</span>}
                    {command.keys && <Kbd className="ml-auto shrink-0">{keysFor(command.keys)}</Kbd>}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
};
