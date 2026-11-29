// "Which one are you?": a name a visitor typed, matched against the people on a plan's list.
// Pure. Generous on purpose (product spec 5.17): capitals, accents, extra spaces and a missing
// last name do not matter; a first name alone is enough when only one person has it.

const fold = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export type NameMatch<T> = { kind: "one"; person: T } | { kind: "several" } | { kind: "none" };

/**
 *   matchName("ruth", people)             the one Ruth
 *   matchName("Ruth H", people)           Ruth Hartley
 *   matchName("chris", [Chris A, Chris B]) several: ask for the full name
 */
export function matchName<T extends { name: string }>(typed: string, people: readonly T[]): NameMatch<T> {
  const wanted = fold(typed);
  if (!wanted) return { kind: "none" };
  const folded = people.map((person) => ({ person, name: fold(person.name) }));

  // The whole name, exactly.
  const exact = folded.filter((entry) => entry.name === wanted);
  if (exact.length === 1) return { kind: "one", person: exact[0].person };
  if (exact.length > 1) return { kind: "several" };

  // Every word typed starts a word of the name, in order: "ruth", "ruth h", "r hartley".
  const words = wanted.split(" ");
  const loose = folded.filter((entry) => {
    const parts = entry.name.split(" ");
    let from = 0;
    for (const word of words) {
      const at = parts.findIndex((part, index) => index >= from && part.startsWith(word));
      if (at < 0) return false;
      from = at + 1;
    }
    // A single letter is not a name.
    return words[0].length >= 2 && parts[0].startsWith(words[0]);
  });
  if (loose.length === 1) return { kind: "one", person: loose[0].person };
  if (loose.length > 1) {
    // "Chris" with a Chris and a Christine on the list means Chris.
    const first = loose.filter((entry) => entry.name.split(" ")[0] === words[0]);
    if (words.length === 1 && first.length === 1) return { kind: "one", person: first[0].person };
    return { kind: "several" };
  }
  return { kind: "none" };
}
