// A few code skeletons for the autocomplete. `${1:name}` marks a field to fill
// in, showing "name" until then (Tab moves to the next one); fields with the
// same number and name are typed once.
// They follow the editor's layout: the { on its own line, }else unspaced.

export type Snippet = {
  /** What to type to get it. */
  label: string;
  detail: string;
  template: string;
  info: string;
};

export const SNIPPETS: Snippet[] = [
  {
    label: "if",
    detail: "if block",
    template: "if(${1:condition})\n{\n  ${2}\n}",
    info: "Run the block when the condition holds.",
  },
  {
    label: "ifelse",
    detail: "if / else",
    template: "if(${1:condition})\n{\n  ${2}\n}else\n{\n  ${3}\n}",
    info: "One block when the condition holds, another when it does not.",
  },
  {
    label: "while",
    detail: "while loop",
    template: "while(${1:condition})\n{\n  ${2}\n}",
    info: "Repeat the block as long as the condition holds. Add doevents inside to keep the screen alive.",
  },
  {
    label: "for",
    detail: "for loop",
    template: "for(${1:sys0}=0;${1:sys0}<${2:10};${1:sys0}++)\n{\n  ${3}\n}",
    info: "Count with a variable from 0 up to a limit.",
  },
  {
    label: "gotoif",
    detail: "skip ahead",
    template: "if(${1:condition})\n{\n  goto ${2:done}\n}\n${3}\n${2:done}:",
    info: "Skip some lines when a condition holds: a goto and the label it jumps to.",
  },
  {
    label: "debounce",
    detail: "restart a timer",
    template: "${1:tm0}.en=0\n${1:tm0}.tim=${2:300}\n${1:tm0}.en=1${0}",
    info: "Act once after things go quiet: every run restarts the timer, and the timer's own event does the work (start it with timeronce).",
  },
  {
    label: "timeronce",
    detail: "timer that runs once",
    template: "${1:tm0}.en=0\n${2}",
    info: "For a timer event: stop the timer first, so the event runs once per start.",
  },
  {
    label: "page",
    detail: "change page",
    template: "page ${1:name}",
    info: "Leave this page and load another, by name or number.",
  },
];
