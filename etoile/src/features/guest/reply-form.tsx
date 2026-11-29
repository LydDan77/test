"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Checkbox, RadioCards, Segmented } from "@/components/ui/choice-inputs";
import { FieldFrame, FieldStack, TextArea, TextInput } from "@/components/ui/field";
import type { RsvpAnswers, RsvpQuestion } from "@/lib/domain";
import { useToast } from "@/components/ui/toast";
import { replyAsGuest, type GuestReplyResult } from "./actions";
import { replySaid, type Member } from "./reply-words";

// A household's reply, person by person, with the questions the host asks and a note for her.
// Sent, it goes back to the page, where the stars and the count have changed.

function Question({ question, answer, error }: { question: RsvpQuestion; answer: RsvpAnswers[string] | undefined; error?: string }) {
  const name = `q:${question.id}`;
  const optional = !question.required;
  switch (question.type) {
    case "choice":
      return <RadioCards label={question.label} optional={optional} name={name} error={error} defaultValue={typeof answer === "string" ? answer : undefined} options={(question.options ?? []).map((option) => ({ value: option, title: option }))} />;
    case "multi":
      return (
        <FieldFrame as="legend" label={question.label} optional={optional} error={error}>
          {() => (
            <div className="flex flex-col">
              {(question.options ?? []).map((option) => (
                <Checkbox key={option} name={name} value={option} label={option} defaultChecked={Array.isArray(answer) && answer.includes(option)} />
              ))}
            </div>
          )}
        </FieldFrame>
      );
    case "yes_no":
      return (
        <Segmented
          label={question.label}
          optional={optional}
          name={name}
          error={error}
          defaultValue={typeof answer === "boolean" ? (answer ? "yes" : "no") : undefined}
          options={[
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ]}
        />
      );
    case "number":
      return <TextInput label={question.label} optional={optional} name={name} inputMode="numeric" error={error} defaultValue={typeof answer === "number" ? String(answer) : undefined} />;
    default:
      return <TextInput label={question.label} optional={optional} name={name} maxLength={500} error={error} defaultValue={typeof answer === "string" ? answer : undefined} />;
  }
}

export function ReplyForm({
  slug,
  token,
  back,
  members,
  allowMaybe,
  questions,
  answers,
  message,
  host,
}: {
  slug: string;
  token: string;
  /** The guest's page: where a sent reply goes back to. */
  back: Route;
  members: readonly Member[];
  allowMaybe: boolean;
  questions: readonly RsvpQuestion[];
  answers: RsvpAnswers;
  message: string | null;
  host: string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  // Sent, the reply is said once as the page comes back (finding A6): the toast outlives the change of screen.
  const [state, formAction, pending] = useActionState<GuestReplyResult | null, FormData>(async (prev, formData) => {
    const result = await replyAsGuest(prev, formData);
    if (result.ok) {
      const said = replySaid(members, result.replies);
      toast(said.text, said.star ? undefined : { mark: "tick" });
    }
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  useEffect(() => {
    if (state?.ok) router.replace(back);
  }, [state, router, back]);

  const choices = [{ value: "yes", label: "Coming" }, { value: "no", label: "Can’t make it" }, ...(allowMaybe ? [{ value: "maybe", label: "Not sure" }] : [])];
  return (
    <form action={formAction} className="mt-6">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="questions" value="1" />
      <FieldStack>
        {members.map((member) => (
          <Segmented key={member.id} label={members.length > 1 ? member.name : "Are you coming?"} name={`reply:${member.id}`} defaultValue={member.reply === "none" ? "yes" : member.reply} options={choices} />
        ))}
        {questions.map((question) => (
          <Question key={question.id} question={question} answer={answers[question.id]} error={failed?.fieldErrors?.[`q:${question.id}`]?.[0]} />
        ))}
        <TextArea label={`A note for ${host ?? "the host"}`} optional name="message" rows={3} maxLength={1000} defaultValue={message ?? ""} placeholder="We’ll bring the good coffee." />
        {failed && !Object.keys(failed.fieldErrors ?? {}).length ? <Problem>{failed.error}</Problem> : null}
        <Button kind="primary" size="main" type="submit" busy={pending || Boolean(state?.ok)} busyLabel="Sending…">
          Send our reply
        </Button>
      </FieldStack>
    </form>
  );
}
