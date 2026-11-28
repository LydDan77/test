// Figtree letter widths at weights 600 and 700, as a share of the font size, measured once from
// the font file (design-final/metrics.js). Names in a constellation are seated from this table
// everywhere, not by asking the browser, so a server render and a browser render agree.
// A letter that is not in the table is taken as 0.62 of the font size: a little wide, so an
// unusual name is given room rather than run into a star.

type Widths = Readonly<Record<string, number>>;

const METRICS: { readonly 600: Widths; readonly 700: Widths } = {
  600: {
    "0": 0.645, "1": 0.419, "2": 0.571, "3": 0.551, "4": 0.628, "5": 0.578, "6": 0.574, "7": 0.548,
    "8": 0.613, "9": 0.574, " ": 0.241, "A": 0.699, "B": 0.612, "C": 0.723, "D": 0.695, "E": 0.59,
    "F": 0.55, "G": 0.75, "H": 0.75, "I": 0.282, "J": 0.537, "K": 0.644, "L": 0.53, "M": 0.853, "N": 0.774,
    "O": 0.783, "P": 0.594, "Q": 0.785, "R": 0.637, "S": 0.61, "T": 0.572, "U": 0.705, "V": 0.711,
    "W": 0.975, "X": 0.653, "Y": 0.63, "Z": 0.635, "a": 0.524, "b": 0.592, "c": 0.544, "d": 0.591,
    "e": 0.551, "f": 0.384, "g": 0.596, "h": 0.565, "i": 0.25, "j": 0.282, "k": 0.517, "l": 0.236,
    "m": 0.864, "n": 0.564, "o": 0.581, "p": 0.597, "q": 0.586, "r": 0.363, "s": 0.466, "t": 0.393,
    "u": 0.564, "v": 0.542, "w": 0.815, "x": 0.512, "y": 0.556, "z": 0.483, "·": 0.258, "’": 0.204,
    "'": 0.227, ".": 0.232, ",": 0.245, ":": 0.282, "&": 0.646, "-": 0.411, "–": 0.55, "…": 0.671,
    "(": 0.37, ")": 0.37, "é": 0.553, "è": 0.553, "á": 0.52, "í": 0.25, "ó": 0.581, "ú": 0.564, "ñ": 0.564,
    "ü": 0.564, "ö": 0.581, "ä": 0.52,
  },
  700: {
    "0": 0.648, "1": 0.422, "2": 0.579, "3": 0.556, "4": 0.633, "5": 0.581, "6": 0.58, "7": 0.556,
    "8": 0.612, "9": 0.58, " ": 0.238, "A": 0.714, "B": 0.612, "C": 0.725, "D": 0.7, "E": 0.589, "F": 0.554,
    "G": 0.743, "H": 0.75, "I": 0.289, "J": 0.552, "K": 0.666, "L": 0.537, "M": 0.857, "N": 0.773,
    "O": 0.787, "P": 0.603, "Q": 0.789, "R": 0.645, "S": 0.607, "T": 0.584, "U": 0.704, "V": 0.722,
    "W": 0.985, "X": 0.679, "Y": 0.647, "Z": 0.632, "a": 0.533, "b": 0.596, "c": 0.546, "d": 0.595,
    "e": 0.554, "f": 0.393, "g": 0.601, "h": 0.57, "i": 0.262, "j": 0.291, "k": 0.538, "l": 0.246,
    "m": 0.872, "n": 0.568, "o": 0.581, "p": 0.601, "q": 0.592, "r": 0.379, "s": 0.466, "t": 0.402,
    "u": 0.568, "v": 0.556, "w": 0.835, "x": 0.536, "y": 0.576, "z": 0.477, "·": 0.26, "’": 0.219,
    "'": 0.245, ".": 0.248, ",": 0.257, ":": 0.301, "&": 0.647, "-": 0.408, "–": 0.55, "…": 0.709,
    "(": 0.382, ")": 0.382, "é": 0.557, "è": 0.557, "á": 0.528, "í": 0.262, "ó": 0.581, "ú": 0.568,
    "ñ": 0.568, "ü": 0.568, "ö": 0.581, "ä": 0.528,
  },
};

/** The width assumed for a letter the table does not hold. */
export const UNKNOWN_LETTER_WIDTH = 0.62;

/**
 * How wide `text` is drawn in Figtree at `px` and the given weight (600 or 700), with 2% to
 * spare. Close enough to seat a name beside a star; never use it to cut text.
 */
export function textWidth(text: string, px: number, weight: number): number {
  const table = METRICS[weight >= 700 ? 700 : 600];
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const letter = table[text[i]];
    w += letter == null ? UNKNOWN_LETTER_WIDTH : letter;
  }
  return w * px * 1.02;
}

/** Cuts a name longer than `max` letters, ending it with an ellipsis. The full name belongs in the list underneath. */
export function clipName(name: string, max: number): string {
  const text = String(name);
  return text.length > max ? text.slice(0, max - 1).replace(/\s+$/, "") + "…" : text;
}
