import { ImageResponse } from "next/og";
import { loadSharePage } from "@/features/guest/load";
import { constellationSvg, layoutConstellation } from "@/lib/constellation";
import { SKY_PRESETS, drawSky, placeOptions } from "@/lib/sky";

// GET /[slug]/card: the picture a messaging app shows beside a pasted link, 1200 by 630. The
// plan's own constellation over its own sky on the evening of the main night, with the title
// and the dates in white: the invitation, small.
//
// It shows what anyone with the address may see and no more: stars without names (who has said
// yes is only a count), never a guest's name even through a guest's link. A page behind its
// passcode gives its name alone; a page that is not up answers 404.
//
// One picture per request, drawn from numbers: no file is read and nothing is fetched. The
// words are set in the face that ships with the image library, since it reads only TrueType
// and the app's own faces are packed as WOFF2.

const SIZE = { width: 1200, height: 630 };
const dataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

export async function GET(_request: Request, { params }: RouteContext<"/[slug]/card">) {
  const { slug } = await params;
  const now = new Date();
  const loaded = await loadSharePage(slug, undefined, { now });
  if (loaded.state === "not_found") return new Response("This page isn’t available.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex" } });

  // The picture is the same for everyone who asks for this address, and it is kept by whoever
  // fetched it (a chat app, a cache): a browser that has entered the page's passcode gets the
  // locked picture too, never a guest's view of the place.
  const behindPasscode = loaded.state === "locked" || (loaded.state === "open" && loaded.page.viewer === "guest");
  const open = loaded.state === "open" && !behindPasscode ? loaded.page : null;
  const title = open ? open.title : loaded.state === "locked" ? loaded.title : loaded.state === "open" ? loaded.page.title : "";
  const sky = open
    ? drawSky({ id: "card", ...SIZE, at: open.plate.night, ...placeOptions(open.plate.place), ...SKY_PRESETS.invitation, horizon: 0.86, unit: 0.62, safe: 0.5, twinkle: 0 }).svg
    : drawSky({ id: "card", ...SIZE, alt: -9, ...SKY_PRESETS.plate, twinkle: 0 }).svg;
  // The figure, on the right half: every star unnamed, nothing to press.
  const box = { width: 560, height: 360 };
  const figure =
    open && open.plate.stars.length > 0
      ? constellationSvg(layoutConstellation({ ...box, seed: open.plate.seed, stars: open.plate.stars.map(({ id, state, mag }) => ({ id, state: state === "next" ? "hollow" : state, mag })), labels: "none", pad: [30, 40, 30, 40], size: 1.5, line: 1.4 }), { id: "cardstars" })
      : null;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", backgroundColor: "#0B1130", color: "#FFFFFF" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- an image library's own markup, not a page */}
        <img alt="" src={dataUri(sky)} width={SIZE.width} height={SIZE.height} style={{ position: "absolute", top: 0, left: 0 }} />
        {figure ? (
          // eslint-disable-next-line @next/next/no-img-element -- as above
          <img alt="" src={dataUri(figure)} width={box.width} height={box.height} style={{ position: "absolute", top: 44, left: 600 }} />
        ) : null}
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 0 60px 72px", width: figure ? 600 : 1056 }}>
          <div style={{ fontSize: 30, color: "#C9D0EA", marginBottom: 18 }}>{behindPasscode ? "Open with your passcode" : open?.plate.total ? "You’re invited" : "Have a look"}</div>
          <div style={{ fontSize: title.length > 36 ? 60 : 76, lineHeight: 1.08, fontWeight: 700, letterSpacing: "-0.02em" }}>{title}</div>
          {open?.plate.when ? <div style={{ fontSize: 34, marginTop: 26, color: "#FFFFFF" }}>{open.plate.when}</div> : null}
        </div>
      </div>
    ),
    // Nothing a share page serves may be kept by a shared cache (finding S4): a page that is
    // taken down, or put behind a passcode, takes its picture down with it at once.
    { ...SIZE, headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex" } },
  );
}
