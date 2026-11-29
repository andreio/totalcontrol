import React from "react";

/**
 * Drag rows of a list to a new place with the pointer. Rows are the elements
 * marked `data-reorder-row` inside the container, in their order on screen.
 * `onReorder(from, before)` says which row went before which (count = the end).
 */
export function useReorder(onReorder: (from: number, before: number) => void, enabled = true) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const press = React.useRef<{ from: number; y: number; dragging: boolean } | null>(null);
  const [drag, setDrag] = React.useState<{ from: number; before: number; top: number } | null>(null);
  /** A drag ends with a click on the row it started on; this swallows it. */
  const justDragged = React.useRef(false);

  const rows = () =>
    Array.from(containerRef.current?.querySelectorAll<HTMLElement>("[data-reorder-row]") ?? []);

  const place = (clientY: number) => {
    const container = containerRef.current!;
    const box = container.getBoundingClientRect();
    const list = rows();
    let before = list.length;
    for (let i = 0; i < list.length; i++) {
      const row = list[i].getBoundingClientRect();
      if (clientY < row.top + row.height / 2) {
        before = i;
        break;
      }
    }
    const edge =
      before < list.length
        ? list[before].getBoundingClientRect().top
        : list.length > 0
          ? list[list.length - 1].getBoundingClientRect().bottom
          : box.top;
    return { before, top: edge - box.top + container.scrollTop };
  };

  const rowProps = (index: number) => ({
    "data-reorder-row": index,
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (!enabled || event.button !== 0) return;
      if ((event.target as HTMLElement).closest("input, [data-no-drag]")) return;
      press.current = { from: index, y: event.clientY, dragging: false };
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const current = press.current;
      if (!current) return;
      if (!current.dragging) {
        if (Math.abs(event.clientY - current.y) < 5) return;
        current.dragging = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      setDrag({ from: current.from, ...place(event.clientY) });
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      const current = press.current;
      press.current = null;
      if (!current?.dragging) return;
      const { before } = place(event.clientY);
      setDrag(null);
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 0);
      if (before !== current.from && before !== current.from + 1) onReorder(current.from, before);
    },
    onPointerCancel: () => {
      press.current = null;
      setDrag(null);
    },
    onClickCapture: (event: React.MouseEvent<HTMLElement>) => {
      if (justDragged.current) {
        event.stopPropagation();
        event.preventDefault();
      }
    },
  });

  return { containerRef, rowProps, drag };
}
