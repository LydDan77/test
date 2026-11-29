// Keeping a page off the development server's live-reload channel (development only).
//
// `next dev` gives every page a web socket (/_next/hmr) over which the server tells it to
// update, or reload, when a compile lands. On the one development server that several people
// and their scripts share, that channel is a hazard:
//  - a page reloads under a script that is half way through a form whenever anyone saves a file;
//  - in this version of Next.js the server can answer "restart" to every page that subscribes
//    (seen after a route compiles while pages are open, on a busy machine): each page then
//    reloads for ever, a few times a second, and every reload is a full render (hand-over H-9:
//    one page left on /sign-up was served more than two hundred times in a minute).
//
// So in development the root layout puts this script first in the <head>, unless the server
// was started with ETOILE_LIVE_RELOAD=on. It wraps the browser's WebSocket for that one
// address only:
//  - going out, "turbopack-subscribe" and "browser-logs" are not sent: the server has nothing
//    to tell this page about, and a script's console noise stays out of the server's log;
//  - coming in, only binary frames (React's own data) and the two greetings ("sync",
//    "turbopack-connected") reach the page: a fully silent channel stops a page hydrating.
// Everything else on the page is untouched. A page shows an edit when it is next loaded.
//
// Working alone on your own machine and wanting hot reload back: start the server with
// ETOILE_LIVE_RELOAD=on (`ETOILE_LIVE_RELOAD=on scripts/dev-ensure.sh --restart`). Nothing is
// added then, and Next's hot reload works as it always does. It never exists in a production
// build. The end-to-end specs do the same from outside the page: e2e/support/live-reload.ts.

/** True unless this development server was started with ETOILE_LIVE_RELOAD=on. Never in production. */
export function liveReloadIsOff(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV === "development" && env.ETOILE_LIVE_RELOAD !== "on";
}

export const LIVE_RELOAD_OFF_SCRIPT = `(function(){try{var N=window.WebSocket;if(!N||N.__etoileQuiet)return;var hmr=/\\/_next\\/(webpack-)?hmr/,out=/"turbopack-subscribe"|"browser-logs"/,keep=/"type":"(sync|turbopack-connected)"/;function heard(s,fn){return function(e){if(typeof e.data==="string"&&!keep.test(e.data))return;return fn.call(s,e)}}function W(url,protocols){var s=protocols===undefined?new N(url):new N(url,protocols);if(!hmr.test(String(url)))return s;var send=s.send;s.send=function(d){if(typeof d==="string"&&out.test(d))return;return send.call(s,d)};var slot=Object.getOwnPropertyDescriptor(N.prototype,"onmessage"),mine=null;if(slot&&slot.set)Object.defineProperty(s,"onmessage",{configurable:true,get:function(){return mine},set:function(fn){mine=fn;slot.set.call(s,typeof fn==="function"?heard(s,fn):fn)}});var add=s.addEventListener;s.addEventListener=function(type,fn,options){return add.call(s,type,type==="message"&&typeof fn==="function"?heard(s,fn):fn,options)};return s}W.prototype=N.prototype;W.CONNECTING=0;W.OPEN=1;W.CLOSING=2;W.CLOSED=3;W.__etoileQuiet=true;window.WebSocket=W}catch(e){}})()`;
