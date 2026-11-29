// A short stable name for "everything that decides a drawing".

/**
 * Raise this when the drawing code changes what an unchanged request looks
 * like: every hash changes with it, so generated pictures are rebuilt.
 */
export const ART_VERSION = 1;

/** JSON with the keys of every object in order and absent values left out: equal values give equal text. */
export function stableText(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableText).join(",") + "]";
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined && typeof record[k] !== "function")
      .sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableText(record[k])).join(",") + "}";
  }
  return "null";
}

/** Twelve hex digits from a text (two independent 32-bit mixes; not for security). */
export function hashText(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (v: number) => (v >>> 0).toString(16).padStart(8, "0");
  return (hex(h2) + hex(h1)).slice(0, 12);
}

export function artHash(value: unknown): string {
  return hashText(`art${ART_VERSION}:` + stableText(value));
}
