"use client";

import { Moon } from "lucide-react";
import type { Route } from "next";
import { useActionState, useState } from "react";
import { CornerLink, InvitationPlate } from "@/components/sky";
import { Button, ButtonPair } from "@/components/ui/button";
import { invitationBand } from "@/components/ui/page-parts";
import { StarGlyph } from "@/components/ui/star-glyph";
import { useToast } from "@/components/ui/toast";
import { replyAsGuest, type GuestReplyResult } from "./actions";
import type { PlateModel } from "./model";
import { replyNote, replySaid, type Member } from "./reply-words";

// The top of the page a plan shares: the invitation, with everyone as stars and the two
// answers. A guest with their own link answers right here: "I'm coming" and their star comes
// on (the figure itself never moves; the note under the buttons is two lines before and two
// lines after). Anyone else gets one button that takes them to "Which one are you?".
//
// It is a client component because the buttons answer, and because the invitation's sky and
// its figure are (they measure their box). Everything it shows came from the page's model.

export type ReplyPlateProps = {
  plate: PlateModel;
  /** The people this link is for. Empty for a visitor without a link. */
  members: readonly Member[];
  /** True while the page takes replies. */
  open: boolean;
  /** The day replies are wanted by, said under the buttons until they answer: "Thu Dec 10". */
  byDay?: string | null;
  /** The page itself on a computer: from 960 the invitation is a band across the window. */
  wide?: boolean;
  slug: string;
  /** The link's token: with it the two answers are real. Without it there is nothing to answer as. */
  token: string | null;
  /** Where "Not Tom?" goes: the page with nobody's name on it. */
  notYouHref?: Route;
  /** For a household of several: the screen where each person gets their own answer. */
  eachHref?: Route;
  /** Where "Reply" goes for a visitor without a link: the "Which one are you?" card on this page. */
  askHref?: Route;
};

export function ReplyPlate({ plate, members, open, byDay = null, wide = false, slug, token, notYouHref, eachHref, askHref }: ReplyPlateProps) {
  const toast = useToast();
  // A reply is heard as well as seen (finding A6): the lit star for a yes, a tick for a no.
  const [state, formAction, pending] = useActionState<GuestReplyResult | null, FormData>(async (prev, formData) => {
    const result = await replyAsGuest(prev, formData);
    if (result.ok) {
      const said = replySaid(members, result.replies);
      toast(said.text, said.star ? undefined : { mark: "tick" });
    }
    return result;
  }, null);
  const [pressed, setPressed] = useState<"yes" | "no" | null>(null);
  // "Change reply" brings the two answers back. It is remembered together with the reply it was
  // asked about, so that once the answer changes the question is over without anyone clearing it.
  const signature = members.map((member) => member.reply).join("");
  const [asked, setAsked] = useState<string | null>(null);
  const changing = asked === signature;
  const failed = state && !state.ok ? state.error : null;

  const identified = members.length > 0 && token !== null;
  const yes = members.filter((member) => member.reply === "yes").length;
  const answered = members.filter((member) => member.reply !== "none").length;
  const several = members.length > 1;
  const [first, second] = replyNote({ members, coming: plate.coming, total: plate.total, open, identified, byDay, byName: Boolean(askHref) });

  let reply: React.ReactNode = null;
  if (identified && open && (answered === 0 || changing)) {
    reply = (
      <form action={formAction}>
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="token" value={token} />
        <ButtonPair>
          <Button kind="light" size="pair" type="submit" name="reply" value="yes" busy={pending && pressed === "yes"} busyLabel="Saving…" onClick={() => setPressed("yes")}>
            {several ? "We’re coming" : "I’m coming"}
          </Button>
          <Button kind="glass" size="pair" type="submit" name="reply" value="no" busy={pending && pressed === "no"} busyLabel="Saving…" onClick={() => setPressed("no")}>
            Can’t make it
          </Button>
        </ButtonPair>
      </form>
    );
  } else if (identified && answered > 0) {
    const words = yes === members.length ? "You’re coming" : yes > 0 ? `${yes} of ${members.length} coming` : answered === members.length && members.every((member) => member.reply === "no") ? "Not this time" : "You said maybe";
    reply = (
      <ButtonPair replied>
        <Button kind="glass" size="pair" aria-pressed="true" lead={yes > 0 ? <StarGlyph kind="lit" className="size-[26px]" /> : undefined}>
          {words}
        </Button>
        {open ? (
          several && eachHref ? (
            <Button kind="glass" size="pair" href={eachHref}>
              Change reply
            </Button>
          ) : (
            <Button kind="glass" size="pair" onClick={() => setAsked(signature)}>
              Change reply
            </Button>
          )
        ) : null}
      </ButtonPair>
    );
  } else if (!identified && open && askHref) {
    reply = (
      <ButtonPair>
        <Button kind="light" size="pair" href={askHref}>
          Reply
        </Button>
      </ButtonPair>
    );
  }

  return (
    <InvitationPlate
      className={wide ? invitationBand : undefined}
      place={plate.place}
      night={plate.night}
      seed={plate.seed}
      stars={plate.stars}
      greeting={plate.greeting}
      corner={plate.notYou && notYouHref ? <CornerLink href={notYouHref}>{plate.notYou}</CornerLink> : undefined}
      title={plate.title}
      when={plate.when}
      reply={reply}
      note={
        failed ? (
          <>
            <b>That didn’t save.</b>
            <br />
            {failed}
          </>
        ) : (
          <>
            <b>{first}</b>
            <br />
            {second}
          </>
        )
      }
      moonIcon={plate.moonLine ? <Moon strokeWidth={2} aria-hidden="true" /> : undefined}
      moonLine={plate.moonLine ?? undefined}
      subject={plate.total > 0 ? "Who’s coming, as a constellation" : "The plan’s constellation"}
    />
  );
}
