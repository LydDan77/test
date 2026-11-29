// How wide a line of Figtree is, near enough to decide a layout before the browser has drawn
// it (the step line of a flow, <Steps>: do the names fit in one row?). Measured once from the
// font itself at weight 700, in thousandths of an em; lighter weights run about 2 in 100
// narrower, so the answer errs on the wide side. Kerning is ignored. Pure: no DOM here.

/** The advance of each character from U+0020 (space) to U+007E (~). */
const ASCII: readonly number[] = [
  238, 312, 412, 631, 554, 813, 647, 245, 382, 382, 488, 632, 257, 408, 248, 432, 648, 422, 579,
  556, 633, 581, 580, 556, 612, 580, 301, 305, 632, 632, 632, 513, 992, 714, 612, 725, 700, 589,
  554, 743, 750, 289, 552, 666, 537, 857, 773, 787, 603, 789, 645, 607, 584, 704, 722, 985, 679,
  647, 632, 344, 432, 344, 581, 434, 263, 533, 596, 546, 595, 554, 393, 601, 570, 262, 291, 538,
  246, 872, 568, 581, 601, 592, 379, 466, 402, 568, 556, 835, 536, 576, 477, 394, 256, 394, 667,
];

const OTHERS: Record<string, number> = { "’": 219, "‘": 219, "“": 415, "”": 415, "–": 550, "—": 1100, "·": 260, "é": 557, "É": 589, "…": 709 };

/** A letter this table has never met: about the width of an "n". */
const UNKNOWN = 600;

/** The width of `text` set in Figtree, in em (multiply by the font size). */
export function figtreeWidth(text: string): number {
  let total = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    total += code >= 32 && code <= 126 ? ASCII[code - 32] : (OTHERS[char] ?? UNKNOWN);
  }
  return total / 1000;
}
