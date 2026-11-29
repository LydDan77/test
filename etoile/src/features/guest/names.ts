// "Which one are you?": a name a visitor typed, matched against the people on a plan's list.
// Pure.
//
// Anyone who has a page's address can type into this form, so it must not be a way to read the
// guest list (finding S1). A name matches only when it is typed WHOLE:
//
//   - every word of the name on the list has been typed, as a whole word. No prefixes: "ru",
//     "ruth h" and a first name alone ("ruth" for Ruth Hartley) match nobody;
//   - nothing else has been typed beside it, so one try cannot carry a list of guesses. The one
//     exception is a name the organizer wrote as a first name only ("Ruth"): then a family name
//     after it is fine ("Ruth Hartley"), because that is what a guest would type;
//   - capitals, accents, punctuation, emoji and extra spaces do not matter, and neither does a
//     title in front ("Grandma June" is June; "Dr. Ruth Hartley" is Ruth Hartley).
//
// What the caller does with a match matters as much: it never says the stored name or the
// reply back (see findMyself in ./actions).

const fold = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    // "D'Arcy" and "O’Neil" are one word each.
    .replace(/['’‘`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Words in front of a name that are not the name: the list may say "Grandma June", the guest types "June". */
const TITLES = new Set(["grandma", "grandpa", "granny", "gran", "grandad", "granddad", "nana", "nanna", "papa", "aunt", "auntie", "uncle", "cousin", "mom", "mum", "dad", "mr", "mrs", "ms", "miss", "dr"]);

/** The most words a typed name may have. A name is a few words; a list of guesses is many. */
const MAX_WORDS = 6;

/** A name as the words that must be typed: titles dropped, unless the name is nothing but one. */
function nameWords(text: string): string[] {
  const words = fold(text).split(" ").filter(Boolean);
  const real = words.filter((word) => !TITLES.has(word));
  return real.length > 0 ? real : words;
}

export type NameMatch<T> = { kind: "one"; person: T } | { kind: "several" } | { kind: "none" };

/**
 *   matchName("Ruth Hartley", people)        the one Ruth Hartley
 *   matchName("hartley, ruth", people)       the same person: the order does not matter
 *   matchName("ruth", people)                none, while the list says "Ruth Hartley"
 *   matchName("ruth", [{ name: "Ruth" }])    Ruth: the list has only her first name
 *   matchName("ru", people)                  none: never a prefix
 *   matchName("Chris", [Chris, Chris])       several
 */
export function matchName<T extends { name: string }>(typed: string, people: readonly T[]): NameMatch<T> {
  const wanted = nameWords(typed);
  if (wanted.length === 0 || wanted.length > MAX_WORDS || wanted[0].length < 2) return { kind: "none" };
  const typedSet = new Set(wanted);

  const exact: T[] = [];
  const firstOnly: T[] = [];
  for (const person of people) {
    const words = nameWords(person.name);
    if (words.length === 0) continue;
    const stored = new Set(words);
    // Every word of the stored name was typed, whole.
    if (![...stored].every((word) => typedSet.has(word))) continue;
    // … and nothing else: the same words, in any order.
    if (typedSet.size === stored.size) exact.push(person);
    // The list has one word for them (a first name): the typed name must start with it.
    else if (stored.size === 1 && wanted[0] === words[0]) firstOnly.push(person);
  }

  // "Ruth Hartley" typed with both a "Ruth Hartley" and a plain "Ruth" on the list means the first.
  const found = exact.length > 0 ? exact : firstOnly;
  if (found.length === 1) return { kind: "one", person: found[0] };
  return found.length > 1 ? { kind: "several" } : { kind: "none" };
}
