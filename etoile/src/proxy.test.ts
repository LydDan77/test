import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { SESSION_COOKIE_NAMES } from "@/lib/auth/cookie-names";
import { config, isDevGallery, proxy } from "./proxy";

const request = (path: string, cookie?: string) => new NextRequest(new URL(path, "http://localhost:3000"), cookie ? { headers: { cookie } } : undefined);

afterEach(() => vi.unstubAllEnvs());

describe("the design galleries under /dev (finding S13)", () => {
  it("are let through while the app is being built", () => {
    vi.stubEnv("NODE_ENV", "development");
    for (const path of ["/dev/kit", "/dev/sky", "/dev/sky/horizons", "/dev/kit/flow?x=1"]) {
      const response = proxy(request(path));
      expect(response.status, path).toBe(200);
      expect(response.headers.get("x-middleware-next"), path).toBe("1");
    }
  });

  it("answer a bare 404 in production, before anything of a gallery is rendered or read", async () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const path of ["/dev", "/dev/kit", "/dev/sky", "/dev/sky/horizons", "/dev/sky/your-sky", "/dev/sky/keepsake", "/dev/kit/flow?x=1"]) {
      const response = proxy(request(path));
      expect(response.status, path).toBe(404);
      expect(response.headers.get("x-middleware-next"), path).toBeNull();
      expect(response.headers.get("location"), path).toBeNull();
      const body = await response.text();
      expect(body, path).toBe("Not found");
      expect(body).not.toMatch(/Plates|constellation|<html/i);
    }
    // A signed-in person gets the same answer: a session opens nothing here.
    expect(proxy(request("/dev/sky", `${SESSION_COOKIE_NAMES[0]}=abc`)).status).toBe(404);
  });

  it("covers every address under /dev and nothing else", () => {
    expect(config.matcher).toContain("/dev/:path*");
    for (const path of ["/dev", "/dev/", "/dev/kit", "/dev/sky/home"]) expect(isDevGallery(path), path).toBe(true);
    // A family's page may be called anything that is not reserved: "/developers" is not a gallery.
    for (const path of ["/", "/developers", "/devon-reunion", "/plans/dev", "/device"]) expect(isDevGallery(path), path).toBe(false);
  });
});

describe("the routes that need an account", () => {
  it("send a visitor with no session cookie to sign-in, and back afterwards", () => {
    const response = proxy(request("/plans/abc/car?step=2"));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("next")).toBe("/plans/abc/car?step=2");
  });

  it("let a request with a session cookie through (the real check is next to the data)", () => {
    const response = proxy(request("/plans/abc", `${SESSION_COOKIE_NAMES[0]}=abc`));
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});
