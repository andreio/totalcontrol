import { IdChange } from "../api";

/** What to say above the list. */
export const idChangeWarning = (changes: IdChange[]) => {
  const count = changes.length;
  const what = changes.every((c) => c.component === null) ? "page" : changes.some((c) => c.component === null) ? "page or component" : "component";
  return `${count} ${what}${count === 1 ? " gets" : "s get"} another id. The display reports touches by id, and code on the controller that uses ${count === 1 ? "this number" : "these numbers"} has to follow.`;
};
