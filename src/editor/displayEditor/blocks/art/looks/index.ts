// The kinds that can be drawn. To add one: write looks/<kind>.ts exporting a
// KindDef (see paint.ts) and list it here.

import { KindDef } from "../paint";
import { BlockKind } from "../types";
import { banner } from "./banner";
import { button } from "./button";
import { dialog } from "./dialog";
import { field } from "./field";
import { header } from "./header";
import { list } from "./list";
import { meter } from "./meter";
import { pager } from "./pager";
import { segmented } from "./segmented";
import { slider } from "./slider";
import { stepper } from "./stepper";
import { tile } from "./tile";
import { toggle } from "./toggle";

export const KINDS: Partial<Record<BlockKind, KindDef>> = {
  button,
  toggle,
  tile,
  header,
  pager,
  segmented,
  stepper,
  slider,
  meter,
  list,
  dialog,
  banner,
  field,
};
