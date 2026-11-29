import { describe, expect, it } from "vitest";
import { LIVE_RELOAD_OFF_SCRIPT, liveReloadIsOff } from "./live-reload-script";

// Hand-over H-9. On the shared development server a page told "restart" by the live-reload
// channel reloaded for ever; with the switch on, a page never subscribes to that channel and
// never hears anything from it but what it needs to start.

type Listener = (event: { data: unknown }) => void;

/** A stand-in for the browser's WebSocket: it records what is sent and lets a test deliver frames. */
function fakeBrowser() {
  const sockets: FakeSocket[] = [];
  class FakeSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    sent: unknown[] = [];
    listeners: Listener[] = [];
    private handler: Listener | null = null;
    constructor(
      public url: string,
      public protocols?: string | string[],
    ) {
      sockets.push(this);
    }
    get onmessage(): Listener | null {
      return this.handler;
    }
    set onmessage(fn: Listener | null) {
      this.handler = fn;
    }
    send(data: unknown): void {
      this.sent.push(data);
    }
    addEventListener(type: string, fn: Listener): void {
      if (type === "message") this.listeners.push(fn);
    }
    /** The server speaks. */
    deliver(data: unknown): void {
      this.handler?.({ data });
      for (const listener of this.listeners) listener({ data });
    }
  }
  const window = { WebSocket: FakeSocket as unknown as typeof FakeSocket & { __etoileQuiet?: boolean } };
  new Function("window", LIVE_RELOAD_OFF_SCRIPT)(window);
  return { window, sockets, Native: FakeSocket };
}

const SUBSCRIBE = JSON.stringify({ type: "turbopack-subscribe", path: "static/chunks/_1anvha4rlo79g._.js", hmrVersion: "0" });
const LOGS = JSON.stringify({ event: "browser-logs", entries: [] });
const PING = JSON.stringify({ event: "ping" });
const SYNC = JSON.stringify({ type: "sync", errors: [], warnings: [], hash: "" });
const CONNECTED = JSON.stringify({ type: "turbopack-connected", data: { sessionId: 1, hmrVersion: "0" } });
const RESTART = JSON.stringify({ type: "turbopack-message", data: [{ resource: { path: "static/chunks/_1anvha4rlo79g._.js" }, type: "restart" }], hmrVersion: "1" });
const RELOAD = JSON.stringify({ type: "reloadPage", data: "HMR hash mismatch" });
const CHANGES = JSON.stringify({ type: "serverComponentChanges", hash: "2" });

describe("the script that keeps a page off the live-reload channel", () => {
  it("never asks the server for updates, and keeps a script's console out of the server's log", () => {
    const { window, sockets } = fakeBrowser();
    const socket = new window.WebSocket("ws://localhost:3000/_next/hmr?id=abc");
    socket.send(SUBSCRIBE);
    socket.send(LOGS);
    socket.send(PING);
    const binary = new ArrayBuffer(8);
    socket.send(binary);
    // what really went to the server
    expect(sockets[0].sent).toEqual([PING, binary]);
  });

  it("lets through only what a page needs to start: binary frames and the two greetings", () => {
    const { window, sockets } = fakeBrowser();
    const socket = new window.WebSocket("ws://localhost:3000/_next/hmr?id=abc");
    const heard: unknown[] = [];
    const also: unknown[] = [];
    socket.onmessage = (event) => heard.push(event.data);
    socket.addEventListener("message", (event: { data: unknown }) => also.push(event.data));
    const binary = new ArrayBuffer(4);
    for (const frame of [CONNECTED, binary, SYNC, RESTART, RELOAD, CHANGES, JSON.stringify({ type: "building" }), JSON.stringify({ type: "built", hash: "3" })]) sockets[0].deliver(frame);
    expect(heard).toEqual([CONNECTED, binary, SYNC]);
    expect(also).toEqual([CONNECTED, binary, SYNC]);
    // the page still reads back the handler it set
    expect(typeof socket.onmessage).toBe("function");
    socket.onmessage = null;
    sockets[0].deliver(SYNC);
    expect(heard).toHaveLength(3);
  });

  it("leaves every other web socket exactly as the browser made it", () => {
    const { window, sockets, Native } = fakeBrowser();
    const other = new window.WebSocket("wss://example.com/live", "v1");
    expect(other).toBe(sockets[0]);
    expect(other).toBeInstanceOf(Native);
    expect(sockets[0].protocols).toBe("v1");
    other.send(SUBSCRIBE);
    const heard: unknown[] = [];
    other.onmessage = (event) => heard.push(event.data);
    sockets[0].deliver(RESTART);
    expect(sockets[0].sent).toEqual([SUBSCRIBE]);
    expect(heard).toEqual([RESTART]);
  });

  it("still looks like the browser's own WebSocket to the code that uses it", () => {
    const { window, Native } = fakeBrowser();
    const socket = new window.WebSocket("ws://localhost:3000/_next/hmr");
    expect(socket instanceof window.WebSocket).toBe(true);
    expect(socket).toBeInstanceOf(Native);
    expect([window.WebSocket.CONNECTING, window.WebSocket.OPEN, (window.WebSocket as unknown as { CLOSING: number }).CLOSING, (window.WebSocket as unknown as { CLOSED: number }).CLOSED]).toEqual([0, 1, 2, 3]);
    // running it twice wraps once
    const wrapped = window.WebSocket;
    new Function("window", LIVE_RELOAD_OFF_SCRIPT)(window);
    expect(window.WebSocket).toBe(wrapped);
  });

  it("does nothing, and breaks nothing, in a browser with no WebSocket", () => {
    const window: { WebSocket?: unknown } = {};
    expect(() => new Function("window", LIVE_RELOAD_OFF_SCRIPT)(window)).not.toThrow();
    expect(window.WebSocket).toBeUndefined();
  });
});

describe("when live reload is off", () => {
  it("on every development server unless it was started with ETOILE_LIVE_RELOAD=on, and never in production", () => {
    expect(liveReloadIsOff({ NODE_ENV: "development" })).toBe(true);
    expect(liveReloadIsOff({ NODE_ENV: "development", ETOILE_LIVE_RELOAD: "off" })).toBe(true);
    expect(liveReloadIsOff({ NODE_ENV: "development", ETOILE_LIVE_RELOAD: "on" })).toBe(false);
    expect(liveReloadIsOff({ NODE_ENV: "production" })).toBe(false);
    expect(liveReloadIsOff({ NODE_ENV: "production", ETOILE_LIVE_RELOAD: "off" })).toBe(false);
    expect(liveReloadIsOff({ NODE_ENV: "test" })).toBe(false);
  });
});
