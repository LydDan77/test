import type { ReactNode } from "react";
import { TimeGap } from "@/components/ui/people-parts";
import { StopNote, StopRow } from "@/components/ui/rows";
import { ChangeWord, StopFoot, StopGroup } from "@/components/ui/schedule-parts";
import { Status } from "@/components/ui/status";
import { Time } from "@/components/ui/time";
import type { ScheduleScreen } from "./load";
import type { StopModel } from "./model";

// A stop of the schedule, drawn: its time both ways (or "All day"), what it is, one quiet line
// (until when, where, who), and where it stands. The screen and the printed page share these.

type User = ScheduleScreen["user"];

/** The time a stop leads with: the lockup, or two short words where there is no time. */
export function stopTime(stop: StopModel, user: User): ReactNode {
  if (stop.time.kind === "at") return <Time at={stop.time.at} tz={stop.time.tz} user={user} variant="lockup" size="s" />;
  return <TimeGap>{stop.time.kind === "all_day" ? "All day" : stop.time.kind === "words" ? stop.time.words : "No time yet"}</TimeGap>;
}

/** The quiet line under a stop's name: "Until 8:00 PM · Lakeside house · Everyone". Undefined when there is nothing to say. */
export function stopSub(stop: StopModel, user: User): ReactNode {
  const until = stop.until ? (
    <>
      {stop.until.word} <Time at={stop.until.at} tz={stop.until.tz} user={user} />
      {stop.until.note ? `, ${stop.until.note}` : null}
    </>
  ) : null;
  // A day's travel leads with how many flights it is: "3 flights · The last lands 6:50 PM".
  const parts: ReactNode[] = (stop.inside ? [stop.detail, until, stop.where, stop.who] : [until, stop.where, stop.detail, stop.who]).filter((part) => part !== null);
  if (parts.length === 0) return undefined;
  return parts.map((part, index) => (
    <span key={index}>
      {index > 0 ? " · " : null}
      {part}
    </span>
  ));
}

/**
 * One stop as a row. The whole row is the way in: a booked thing opens its booking in its own
 * tool, something she added opens where it is changed (and says "Change").
 */
export function Stop({ stop, user, page }: { stop: StopModel; user: User; /** "the family’s page" */ page: string }) {
  const foot =
    stop.status || stop.own ? (
      <StopFoot>
        {stop.status ? (
          <Status kind={stop.status.shape} size="s">
            {stop.status.label}
          </Status>
        ) : stop.onPage ? (
          <Status kind="plain" size="s">
            On {page}
          </Status>
        ) : null}
        {stop.own ? <ChangeWord /> : null}
      </StopFoot>
    ) : null;
  const tag =
    foot || stop.zoneNote ? (
      <span className="flex flex-col gap-1">
        {stop.zoneNote ? <StopNote>{stop.zoneNote}</StopNote> : null}
        {foot}
      </span>
    ) : undefined;
  // The travel of a day, said once: it opens to each household's flight, which opens its booking.
  if (stop.inside) {
    return (
      <StopGroup time={stopTime(stop, user)} title={stop.title} sub={stopSub(stop, user)} tag={tag}>
        {stop.inside.map((inner) => (
          <Stop key={inner.key} stop={inner} user={user} page={page} />
        ))}
      </StopGroup>
    );
  }
  return <StopRow href={stop.href} time={stopTime(stop, user)} title={stop.title} sub={stopSub(stop, user)} tag={tag} />;
}
