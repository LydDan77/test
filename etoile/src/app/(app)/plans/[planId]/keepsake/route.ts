import { keepsakeFonts } from "@/components/sky/keepsake-fonts";
import { keepsakeSvg } from "@/components/sky/keepsake-image";
import { findPlanData } from "@/features/plans/queries";
import { planViewFrom } from "@/features/plans/view";
import { getUser } from "@/lib/auth";
import { countWord, planPeopleStars, seedFromId } from "@/lib/constellation";
import { requestNow } from "@/lib/request";
import { firstNightAt, skyPlace } from "@/lib/sky";

// GET /plans/<id>/keepsake: the plan's keepsake as one picture, 1080 by 1350 (an SVG with its
// typefaces inside it): what "Send it to the family" sends. Only the plan's owner can ask.
//
// A get-together is kept as its people, one star for everyone who came, with their names; a
// trip of her own as its things. Only what is lit is drawn, so before a trip is over this is
// the picture so far. It carries first names and nothing else of anyone's.
export async function GET(_request: Request, { params }: RouteContext<"/plans/[planId]/keepsake">) {
  const { planId } = await params;
  const user = await getUser();
  if (!user) return new Response("Sign in to see this.", { status: 401 });
  const data = await findPlanData(user, planId);
  if (!data) return new Response("There is no such plan.", { status: 404 });

  const now = await requestNow();
  const view = planViewFrom(data, user, { now });
  const seed = seedFromId(data.plan.id);
  const gathering = data.plan.template === "family_event";
  const people = gathering ? planPeopleStars({ seed, people: data.people }) : null;
  const stars = (people ? people.stars : view.figure.stars).filter((star) => star.state === "lit");
  const place = skyPlace(data.plan.destination ?? user.home, { date: data.plan.startDate ?? undefined, gathering });
  const year = (view.plan.startDate ?? "").slice(0, 4);

  const svg = keepsakeSvg({
    place,
    night: firstNightAt(place, data.plan.startDate, now),
    seed,
    stars,
    name: view.plan.title,
    where: [view.plan.placeText, view.plan.datesText ? (year ? `${view.plan.datesText}, ${year}` : view.plan.datesText) : null].filter(Boolean).join(" · "),
    facts: people && people.coming > 1 ? [`${countWord(people.coming)} of us.`] : [],
    fonts: await keepsakeFonts(),
  });
  return new Response(svg, { headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "private, no-store" } });
}
