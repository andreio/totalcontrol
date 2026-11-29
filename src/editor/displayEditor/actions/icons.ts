// The small drawing that stands for each kind of action.

import {
  ArrowRight,
  CornerUpLeft,
  Eye,
  EyeOff,
  Hand,
  LucideIcon,
  MousePointerClick,
  PenLine,
  Play,
  Radio,
  Square,
  Workflow,
} from "lucide-react";
import type { CodeDoc } from "../code/context";
import { Action } from "./model";
import { resolvePage } from "./resolve";

export const ICONS: Record<Action["kind"], LucideIcon> = {
  page: ArrowRight,
  show: Eye,
  touch: Hand,
  set: PenLine,
  run: Play,
  call: Workflow,
  click: MousePointerClick,
  send: Radio,
};

export const actionIcon = (action: Action, doc?: CodeDoc): LucideIcon => {
  if (action.kind === "show" && !action.show) return EyeOff;
  if (action.kind === "run" && !action.start) return Square;
  if (action.kind === "page" && doc && resolvePage(action.target, doc).kind === "caller") return CornerUpLeft;
  return ICONS[action.kind];
};

export const addActionButtonClass =
  "inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-xs text-sky-400 outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500 [&_svg]:size-3.5";
