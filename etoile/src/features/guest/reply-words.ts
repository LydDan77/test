// The words under a guest's two reply buttons, and the few shapes they are worked out from.
// Pure and small on purpose: the invitation (a client component) works them out again the
// moment a guest answers, before the server has said anything.

import { countWord } from "@/lib/constellation/describe";
import { listOf } from "@/lib/people/text";

export type Reply = "yes" | "no" | "maybe" | "none";

/** One person of the household whose link this is. */
export type Member = {
  id: string;
  name: string;
  first: string;
  reply: Reply;
  child: boolean;
};

export type Household = {
  partyId: string;
  name: string;
  members: Member[];
  /** "Ruth and Walt": the people this link is for. */
  who: string;
};

/**
 * The two lines under the reply buttons. Always two, before a reply and after, so the picture
 * under them never moves (DESIGN.md section 11).
 *
 * `byDay` is the day replies are wanted by ("Thu Dec 10"), while it has not passed: it is said
 * right here, beside the two answers, until they have answered (finding F42). `byName` says a
 * visitor without a link can reply by typing their name; without it they need their own link.
 */
export function replyNote(input: { members: readonly Pick<Member, "first" | "reply">[]; coming: number; total: number; open: boolean; identified: boolean; byDay?: string | null; byName?: boolean }): [string, string] {
  const { members, coming, total, open, identified, byDay = null, byName = true } = input;
  const soFar = total > 0 ? `${coming} of ${total} ${coming === 1 ? "is" : "are"} coming so far.` : "Nobody is on the list yet.";
  const yes = members.filter((member) => member.reply === "yes");
  const no = members.filter((member) => member.reply === "no");
  const maybe = members.filter((member) => member.reply === "maybe");
  const names = (list: readonly Pick<Member, "first">[]) => listOf(list.map((member) => member.first));
  const makes = coming >= total && total > 1 ? `That’s everyone: all ${countWord(total).toLowerCase()}.` : `That makes ${countWord(coming).toLowerCase()} of ${countWord(total).toLowerCase()}.`;
  const sayYes = byDay ? `Say yes by ${byDay} and your star comes on.` : "Say yes and your star comes on.";

  // "Isn't taking replies" is true both ways: she closed them, or this plan never asked for them here.
  const closed = "This page isn’t taking replies.";
  if (!identified) return [soFar, !open ? closed : !byName ? "Open your own link to reply." : byDay ? `Tell us who you are to reply by ${byDay}.` : "Tell us who you are to reply."];
  if (yes.length === 0 && no.length === 0 && maybe.length === 0) return [soFar, open ? sayYes : closed];
  if (yes.length === members.length) return [`You’re coming, ${names(yes)}.`, makes];
  if (no.length === members.length) return [`Sorry you can’t make it, ${names(no)}.`, soFar];
  if (yes.length > 0) {
    const rest = [...no, ...maybe];
    const others = rest.length > 0 ? ` ${names(rest)} ${no.length === rest.length ? "can’t make it" : rest.length === 1 ? "isn’t sure yet" : "aren’t sure yet"}.` : "";
    return [`${names(yes)} ${yes.length === 1 ? "is" : "are"} coming.${others}`, makes];
  }
  if (maybe.length > 0) return [`You said maybe, ${names(maybe)}.`, byDay ? `Tell us by ${byDay} if you can.` : "Tell us when you know."];
  return [soFar, sayYes];
}

/**
 * What is said once, the moment a reply has been saved (a toast: heard as well as seen, finding
 * A6). `star` is true when somebody is coming: a star is a yes, and only a yes.
 *
 *   replySaid(members, { ruth: "yes", walt: "yes" })   // { text: "You’re coming, Ruth and Walt.", star: true }
 */
export function replySaid(members: readonly Pick<Member, "id" | "first">[], replies: Readonly<Record<string, "yes" | "no" | "maybe">>): { text: string; star: boolean } {
  const answered = members.filter((member) => replies[member.id] !== undefined);
  const names = (list: readonly Pick<Member, "first">[]) => listOf(list.map((member) => member.first));
  const all = (reply: "yes" | "no" | "maybe") => answered.length > 0 && answered.every((member) => replies[member.id] === reply);
  if (all("yes")) return { text: `You’re coming, ${names(answered)}.`, star: true };
  if (all("no")) return { text: `Sorry you can’t make it, ${names(answered)}.`, star: false };
  const yes = answered.filter((member) => replies[member.id] === "yes");
  if (yes.length > 0) return { text: `${names(yes)} ${yes.length === 1 ? "is" : "are"} coming. Your reply is saved.`, star: true };
  return { text: "Your reply is saved.", star: false };
}
