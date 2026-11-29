import { keepsakeFonts } from "@/components/sky/keepsake-fonts";
import { keepsakeSvg } from "@/components/sky/keepsake-image";
import { loadKeepsake } from "@/features/sky/queries";
import { getUser } from "@/lib/auth";
import { requestNow } from "@/lib/request";

// GET /plans/<id>/keepsake: the plan's keepsake as one picture, 1080 by 1350 (an SVG with its
// typefaces inside it): what "Send it to the family" sends. Only the plan's owner can ask:
// anybody else, signed in or not, is told there is no such picture.
//
// A get-together is kept as its people, one star for everyone who came, with their first
// names; a trip of her own as its things, with no names at all. Only what is lit is drawn,
// each star in its own place, so before a trip is over this is the picture so far. It carries
// first names and nothing else of anyone's.
//
// What is drawn is worked out in src/features/sky/keep.ts, the same place Your sky reads, so
// the picture on that screen and the picture that is sent are one picture. The browser turns
// it into a PNG before it is handed to the phone's share sheet (src/features/sky/send-keepsake.tsx).
export async function GET(_request: Request, { params }: RouteContext<"/plans/[planId]/keepsake">) {
  const { planId } = await params;
  const user = await getUser();
  if (!user) return new Response("Sign in to see this.", { status: 401, headers: NO_STORE });
  const picture = await loadKeepsake(user, planId, { now: await requestNow() });
  if (!picture) return new Response("There is no such picture.", { status: 404, headers: NO_STORE });

  const svg = keepsakeSvg({
    place: picture.place,
    night: picture.night,
    seed: picture.seed,
    stars: picture.stars,
    name: picture.name,
    where: picture.where,
    facts: picture.facts,
    fonts: await keepsakeFonts(),
  });
  return new Response(svg, { headers: { ...NO_STORE, "content-type": "image/svg+xml; charset=utf-8" } });
}

// It holds first names: never kept by a shared cache, and never guessed to be anything but a picture.
const NO_STORE = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
