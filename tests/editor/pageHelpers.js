// How the tests find things in the editor's page, as window.__ui. The app
// has no test ids: a control is found the way a user finds it, by the words
// beside it. Put into the page with fakePedal.js (see vite.config.mjs).
(() => {
  "use strict";

  const all = (scope, selector) => [
    ...(scope ?? document).querySelectorAll(selector),
  ];
  const textOf = (element) => element.textContent.replace(/\s+/g, " ").trim();
  // The first element under scope that reads exactly this.
  const withText = (scope, selector, text) =>
    all(scope, selector).find((element) => textOf(element) === text) ?? null;

  const ui = {
    all,
    textOf,
    withText,
    // The control that follows a label ("CC Number:") in its row: the first
    // sibling after it that is one, or holds one.
    after(scope, label, selector) {
      const span = withText(scope, "span", label);
      for (let next = span?.nextElementSibling; next; next = next.nextElementSibling) {
        if (next.matches(selector)) {
          return next;
        }
        const inside = next.querySelector(selector);
        if (inside) {
          return inside;
        }
      }
      return null;
    },
    select: (scope, label) => ui.after(scope, label, "[role=combobox]"),
    // A slider: its track is the [role=slider]; the value beside it is a
    // button, an input while it is typed.
    slider: (scope, label) => ui.after(scope, label, "[role=slider]"),
    input: (scope, label) => ui.after(scope, label, "input"),
    toggle: (scope, label) => ui.after(scope, label, "[role=switch]"),
    button: (scope, text) => withText(scope, "button", text),
    // A set of choices side by side, or a tile with its buttons.
    group: (scope, label) =>
      all(scope, "[role=group]").find(
        (element) => element.getAttribute("aria-label") === label
      ) ?? null,
    choice: (scope, label, option) => ui.button(ui.group(scope, label), option),
    // What a group has chosen.
    chosen(scope, label) {
      const group = ui.group(scope, label);
      const pressed = group && all(group, "button[aria-pressed=true]")[0];
      return pressed ? textOf(pressed) : null;
    },
    // The block of message 1-8 of the shown preset.
    msg(number) {
      const span = withText(null, "span", `Msg${number}`);
      return span?.parentElement?.parentElement ?? null;
    },
    // The Quick link row of the shown preset: its choices, target and switch.
    quickLink: () =>
      withText(null, "span", "Quick link:")?.parentElement ?? null,
    // A slot of the view that is shown: footswitch 1-8.
    slot: (number) =>
      ui.group(
        document.querySelector("[role=tabpanel][data-state=active]"),
        `Footswitch ${number}`
      ),
    // The tab of a footswitch (A-H) in the Control pane, or of a view.
    tabs: () => all(null, "[role=tab]"),
    tab: (index) => ui.tabs()[index] ?? null,
    // The open list of a select.
    options: () => all(null, "[role=listbox] [role=option]"),
    option: (text) =>
      ui.options().find((element) => textOf(element) === text) ?? null,
    optionTexts: () => ui.options().map(textOf),
    // What the page says, for a quick look.
    says: (text) => document.body.innerText.includes(text),
  };

  window.__ui = ui;
})();
