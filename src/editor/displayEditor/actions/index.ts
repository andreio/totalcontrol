// Actions: what an event does, read out of its code and written back into it.
// See README.md in this folder.
export type {
  Action,
  ActionItem,
  ActionKind,
  CodeItem,
  EventItem,
  EventModel,
  PageTarget,
  SendWith,
  SetOperator,
  Standing,
  Swipe,
} from "./model";
export { KEYBOARD_PAGES, NO_KEYBOARD, NO_SWIPE, PRESS, RELEASE, SENDKEY_BIT, SWIPES } from "./model";
export { actionOf, GEN_END, GEN_START, isSettable, readEvent, statementFor, writeEvent } from "./parse";
export type { InsertWhere, LinkOutcome } from "./edit";
export {
  addAction,
  applyCode,
  changeAction,
  dropAction,
  insertAction,
  linkToPage,
  removeAction,
  removeLines,
  replaceAction,
  setAttributes,
} from "./edit";
export type { ResolvedPage } from "./resolve";
export {
  canLinkFrom,
  canSwipe,
  hasTouchEvents,
  keyboardOf,
  reportsAny,
  reportsOf,
  resolvePage,
  sendKeyWith,
  swipesOf,
} from "./resolve";
export type { Part, Phrase, WordContext } from "./words";
export {
  ACTION_CHOICES,
  attributeWord,
  describeAction,
  describeCondition,
  phraseText,
  splitTarget,
  standingNote,
  valueKind,
} from "./words";
export type { Choice } from "./picks";
export { defaultAction } from "./picks";
