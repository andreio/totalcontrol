import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/tooltip";
import { keysFor } from "./keys";

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: "Project",
    rows: [
      ["⌘K", "Find any action, page, component or macro"],
      ["⌘⇧F", "Search all code"],
      ["⌘S", "Save"],
      ["⌘B", "Compile (saves first)"],
      ["⌘Z", "Undo"],
      ["⌘⇧Z", "Redo"],
      ["?", "This list"],
    ],
  },
  {
    title: "Select",
    rows: [
      ["Click", "Select; a selected component stays selected under the pointer"],
      ["⇧ Click", "Add to the selection or take away from it"],
      ["Drag on empty space", "Select everything the box touches"],
      ["⌥ Click", "Select the component underneath"],
      ["⌘A", "Select everything on the page"],
      ["Esc", "Select nothing (the page itself)"],
    ],
  },
  {
    title: "Move and size",
    rows: [
      ["Drag", "Move; snaps to edges and centres"],
      ["⌘ while dragging", "Snapping off for this drag"],
      ["⇧ while dragging", "Keep to one direction"],
      ["⌥ Drag", "Drag out a copy"],
      ["← ↑ → ↓", "Nudge by 1 pixel"],
      ["⇧ ← ↑ → ↓", "Nudge by 10 pixels"],
    ],
  },
  {
    title: "Arrange",
    rows: [
      ["⌘D", "Duplicate"],
      ["⌘C  ⌘X  ⌘V", "Copy, cut, paste (also onto another page)"],
      ["⌫", "Delete"],
      ["]  [", "Bring to front, send to back"],
      ["⌘]  ⌘[", "Bring forward, send backward"],
      ["⌘⇧L  ⌘⇧H", "Lock, hide while editing"],
      ["I", "Insert a block or a component"],
    ],
  },
  {
    title: "Blocks and text",
    rows: [
      ["Double click", "Type a text, or a block's label, right on the page"],
      ["⌘ Double click", "Open a block, to pick its parts one by one"],
      ["Esc", "From a part back to its block"],
      ["⇧L", "Show every block lit: pressed, on, chosen"],
      ["⇧D", "Show blocks as the display will: its colours, dithered"],
    ],
  },
  {
    title: "View",
    rows: [
      ["Scroll", "Move the view"],
      ["⌘ Scroll, pinch", "Zoom at the pointer"],
      ["Space Drag", "Move the view with the pointer"],
      ["+  −", "Zoom in, zoom out"],
      ["⇧1  ⇧2  ⌘0", "Fit the page, zoom to selection, 100%"],
      ["⇧S  ⇧O  ⇧R  ⇧G", "Snapping, outlines, rulers, pixel grid"],
    ],
  },
];

/** Every keyboard and pointer shortcut on one sheet. */
export const ShortcutsSheet = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-[820px]" data-shortcuts>
      <DialogTitle>Shortcuts</DialogTitle>
      <DialogDescription className="sr-only">Keyboard and pointer shortcuts of the display editor</DialogDescription>
      <div className="-mr-2 grid grid-cols-2 gap-x-8 gap-y-5 overflow-y-auto pr-2">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">{group.title}</h3>
            <dl className="space-y-1">
              {group.rows.map(([keys, what]) => (
                <div key={keys} className="flex items-baseline justify-between gap-4">
                  <dd className="text-[13px] text-slate-300">{what}</dd>
                  <dt className="flex shrink-0 gap-1">
                    {keysFor(keys)
                      .split("  ")
                      .map((key) => (
                        <Kbd key={key} className="whitespace-nowrap px-1.5">
                          {key}
                        </Kbd>
                      ))}
                  </dt>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </DialogContent>
  </Dialog>
);
