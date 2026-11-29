import { Catalog, CatalogComponent } from "../api";
import { TYPE } from "../model";

// Families in the order people reach for them; others follow by name.
const GROUP_ORDER = ["display", "input", "media", "logic"];
const GROUP_TITLES: Record<string, string> = {
  display: "Show",
  input: "Touch and input",
  media: "Pictures and media",
  logic: "Logic, not on screen",
};

export const groupTitle = (group: string) =>
  GROUP_TITLES[group] ?? group.charAt(0).toUpperCase() + group.slice(1);

/** The catalog's components by family, without the page type. */
export function catalogGroups(catalog: Catalog): [string, CatalogComponent[]][] {
  const groups = new Map<string, CatalogComponent[]>();
  for (const entry of catalog.components) {
    if (entry.type === TYPE.PAGE) continue;
    groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
  }
  const rank = (group: string) => {
    const index = GROUP_ORDER.indexOf(group);
    return index < 0 ? GROUP_ORDER.length : index;
  };
  return [...groups.entries()].sort(
    ([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)
  );
}
