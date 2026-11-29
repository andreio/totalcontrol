// What an event does, as a list. An action is a statement of event code that
// the editor recognises and can write back as exactly that statement. The code
// stays the truth: the list is read out of it every time, nothing is stored
// beside it, and what is not recognised is "custom code", left as it is.
//
// Pure (no React, type-only imports of the pane), so it runs under Node.

/** Where `page …` goes, as written. A bare word is a page name here; whether
 *  such a page exists (or the word is a global variable) is settled against
 *  the document by `resolvePage`. */
export type PageTarget =
  | { by: "name"; name: string }
  | { by: "number"; number: number }
  /** Computed at run time: `page loadpageid.val`. */
  | { by: "expression"; expression: string };

export type SetOperator = "=" | "+=" | "-=" | "*=" | "/=" | "++" | "--";

export type SendWith = "printh" | "prints" | "print" | "get" | "sendme";

export type Action =
  /** `page main`, `page 2`, `page loadpageid.val` */
  | { kind: "page"; target: PageTarget }
  /** `vis b0,0`: the component by name or id; 255 is every component. */
  | { kind: "show"; component: string; show: boolean }
  /** `tsw b0,0`: let a component take touches or not; 255 is every component. */
  | { kind: "touch"; component: string; enable: boolean }
  /** `t0.txt="x"`, `main.n0.val=3`, `sys0=1`, `n0.val+=1`, `n0.val++`.
   *  `target` is the left side as written; `value` the right side as written
   *  (empty for ++ and --). */
  | { kind: "set"; target: string; operator: SetOperator; value: string }
  /** `tm0.en=1`: start or stop a timer (or anything else with `en`). */
  | { kind: "run"; component: string; start: boolean }
  /** `call name` */
  | { kind: "call"; macro: string }
  /** `click b0,1`: run a component's press (1) or release (0) event. */
  | { kind: "click"; component: string; press: boolean }
  /** `printh 65 01 ff`, `prints t0.txt,0`, `print "x"`, `get n0.val`, `sendme`:
   *  bytes to the controller. `data` is the parameters as written. */
  | { kind: "send"; with: SendWith; data: string };

export type ActionKind = Action["kind"];

/** What every item of an event knows about where it stands. */
export type Standing = {
  /** Inside the block of an if, else, while or for, or after a line that may
   *  end or leave the event early: it does not always run. */
  conditional: boolean;
  /** Why, in the code's own words: `if(sys0==1)`, `else`, `while(n0.val<3)`,
   *  or "after return" / "after goto". Null when it always runs. */
  condition: string | null;
  /** An earlier line of the event, one that always runs, changes the page. */
  afterPage: boolean;
  /** Inside `//@gen NAME` … `//@/gen`: written by a block, not to be edited. */
  generated: string | null;
  /** Inside `//@shared NAME` … `//@end`: a linked copy. */
  shared: string | null;
  /**
   * Between two generated regions of the block NAME, inside a brace the first
   * of them opened and `//@gen NAME.end` closes: the short press of a block
   * with a long press. It runs whenever the block lets it, so it does not
   * count as conditional.
   */
  within: string | null;
};

export type ActionItem = Standing & {
  kind: "action";
  /** Line of the code, from 0. */
  line: number;
  action: Action;
};

/** A stretch of statements the editor has no words for. */
export type CodeItem = Standing & {
  kind: "code";
  /** First and last line, from 0, both inclusive. */
  line: number;
  to: number;
  /** How many statements it holds (comments and blank lines don't count). */
  statements: number;
  /** Its first statement, for a one-line preview. */
  preview: string;
};

export type EventItem = ActionItem | CodeItem;

/** One block of code read as a list. */
export type EventModel = {
  code: string;
  lines: string[];
  /** In code order. Comments, blank lines, braces and the if/while/for lines
   *  themselves are not items; they show in each item's `condition`. */
  items: EventItem[];
};

/** `key` holds one of these when a keyboard is bound; 255 means none. The
 *  editor finds the keyboard page by this name (nextion_hmi/catalog.py). */
export const KEYBOARD_PAGES: Readonly<Record<number, string>> = {
  1: "keybdA",
  2: "keybdB",
  3: "keybdC",
  4: "keybdAP",
};

export const NO_KEYBOARD = 255;
/** A swipe attribute (`left`, `right`, `up`, `down`) that leads nowhere. */
export const NO_SWIPE = 255;

export const SWIPES = ["left", "right", "up", "down"] as const;
export type Swipe = (typeof SWIPES)[number];

/** The events a touch runs, and the `sendkey` bit that reports each. */
export const PRESS = "codesdown";
export const RELEASE = "codesup";
export const SENDKEY_BIT: Readonly<Record<string, number>> = { [RELEASE]: 1, [PRESS]: 2 };
