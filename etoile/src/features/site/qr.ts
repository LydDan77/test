// A QR code for an address of this site, as one small SVG. Pure and synchronous: the same
// address always gives the same picture, and nothing is fetched.
//
//   <QrBlock svg={qrSvg("https://etoile.app/hartley-christmas")} label="…" address="…" />
//
// Night on white, whatever the theme: a camera needs the contrast, and paper is white.

import QRCode from "qrcode";

export function qrSvg(text: string): string {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const size = modules.size;
  let path = "";
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      if (!modules.get(row, column)) continue;
      // Join a run of dark modules on one row into a single rectangle.
      let run = 1;
      while (column + run < size && modules.get(row, column + run)) run++;
      path += `M${column} ${row}h${run}v1h-${run}z`;
      column += run - 1;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><path fill="#0E1730" d="${path}"/></svg>`;
}
