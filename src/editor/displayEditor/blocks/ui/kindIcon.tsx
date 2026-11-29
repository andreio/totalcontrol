import {
  AlignJustify,
  Gauge,
  LayoutGrid,
  LucideIcon,
  MessageSquare,
  MoreHorizontal,
  PanelTop,
  RectangleHorizontal,
  SlidersHorizontal,
  SquareSplitHorizontal,
  TextCursorInput,
  ToggleRight,
  Type,
  AppWindow,
  ChevronsLeftRight,
} from "lucide-react";
import type { BlockKind } from "../art/types";

const ICONS: Record<BlockKind, LucideIcon> = {
  button: RectangleHorizontal,
  toggle: ToggleRight,
  tile: Type,
  header: PanelTop,
  pager: MoreHorizontal,
  segmented: SquareSplitHorizontal,
  stepper: ChevronsLeftRight,
  slider: SlidersHorizontal,
  meter: Gauge,
  list: AlignJustify,
  dialog: AppWindow,
  banner: MessageSquare,
  field: TextCursorInput,
};

/** A small drawing that stands for a kind of block; a grid of them for a repeater. */
export const KindIcon = ({ kind, repeated, className }: { kind: BlockKind; repeated?: boolean; className?: string }) => {
  const Icon = repeated ? LayoutGrid : (ICONS[kind] ?? RectangleHorizontal);
  return <Icon className={className} />;
};
