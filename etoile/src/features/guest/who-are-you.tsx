"use client";

import { useActionState, useState } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldStack, TextInput } from "@/components/ui/field";
import { Status } from "@/components/ui/status";
import { findMyself, replyByName, type FindMyselfResult, type ReplyByNameResult } from "./actions";

// "Which one are you?": a visitor who has the page's address but no link of their own types
// their name. If a reply can be taken for that name here they can say whether they are coming.
// They stay a visitor: what only guests may see still needs their own link.
//
// The form never shows anything it was told about the list (finding S1): it greets the visitor
// with the name they typed themselves, and every "no" from the server is the same sentence.

/** "ruth hartley" as a greeting: the first word typed, with a capital. Their own words, nobody else's. */
function typedFirst(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first ? first[0].toUpperCase() + first.slice(1) : "";
}

export function WhoAreYou({ slug, host, allowMaybe }: { slug: string; /** Who to ask for a link: "Lydia", or null. */ host: string | null; allowMaybe: boolean }) {
  const [found, findAction, finding] = useActionState<FindMyselfResult | null, FormData>(findMyself, null);
  const [replied, replyAction, replying] = useActionState<ReplyByNameResult | null, FormData>(replyByName, null);
  const [name, setName] = useState("");
  const [pressed, setPressed] = useState<string | null>(null);
  const asker = host ?? "the host";
  const first = typedFirst(name);

  if (replied?.ok) {
    return (
      <Card>
        <Status kind={replied.reply === "yes" ? "done" : "none"}>{replied.reply === "yes" ? `You’re coming, ${first}.` : replied.reply === "no" ? `Sorry you can’t make it, ${first}.` : `You said maybe, ${first}.`}</Status>
        <p className="mt-2 text-15 text-ink-2" role="status">
          {asker[0].toUpperCase() + asker.slice(1)} can see your reply now. Ask for your own link to see the rest of the page and to say how you’re getting there.
        </p>
      </Card>
    );
  }

  if (found?.ok) {
    const failed = replied && !replied.ok ? replied.error : null;
    return (
      <Card>
        <form action={replyAction} className="flex flex-col gap-3">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="name" value={name} />
          <p className="text-17 font-bold" role="status">
            Hi, {first}. Are you coming?
          </p>
          <Button kind="primary" size="main" type="submit" name="reply" value="yes" busy={replying && pressed === "yes"} busyLabel="Saving…" onClick={() => setPressed("yes")}>
            I’m coming
          </Button>
          <Button size="main" type="submit" name="reply" value="no" busy={replying && pressed === "no"} busyLabel="Saving…" onClick={() => setPressed("no")}>
            Can’t make it
          </Button>
          {allowMaybe ? (
            <Button kind="outline" block type="submit" name="reply" value="maybe" busy={replying && pressed === "maybe"} busyLabel="Saving…" onClick={() => setPressed("maybe")}>
              Not sure yet
            </Button>
          ) : null}
          {failed ? <Problem>{failed}</Problem> : null}
        </form>
      </Card>
    );
  }

  const failed = found && !found.ok ? found : null;
  return (
    <Card>
      <form action={findAction}>
        <input type="hidden" name="slug" value={slug} />
        <FieldStack>
          <TextInput
            label="Your name"
            name="name"
            autoComplete="name"
            placeholder="Tom Rivers"
            required
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            hint="Your first and last name, as on your invitation."
            error={failed?.fieldErrors?.name ? failed.error : undefined}
          />
          {failed && !failed.fieldErrors?.name ? <Problem>{failed.error}</Problem> : null}
          <Button kind="primary" size="main" type="submit" busy={finding} busyLabel="Looking…">
            Find me on the list
          </Button>
        </FieldStack>
      </form>
    </Card>
  );
}
