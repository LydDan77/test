/** A class list from parts; anything falsy is left out: cx("btn", next && "edge-next", className). */
export type ClassValue = string | false | null | undefined;

export function cx(...values: ClassValue[]): string {
  let out = "";
  for (const value of values) {
    if (value) out += (out ? " " : "") + value;
  }
  return out;
}
