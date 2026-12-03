import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { PUBLIC_LEGAL_ROUTES, publicLegalPagesMiddleware } from "./public-pages.js";

const publicDir = path.resolve(import.meta.dirname, "../public");

function invoke(url: string, method = "GET") {
  const middleware = publicLegalPagesMiddleware([publicDir]);
  let statusCode = 0;
  const headers = new Map<string, string>();
  let body = "";
  const next = vi.fn();
  const req = { url, method } as IncomingMessage;
  const res = {
    set statusCode(code: number) {
      statusCode = code;
    },
    get statusCode() {
      return statusCode;
    },
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
    },
    end(chunk?: string) {
      if (chunk) body += chunk;
    },
  } as unknown as ServerResponse;

  middleware(req, res, next);
  return { statusCode, headers, body, next };
}

describe("publicLegalPagesMiddleware", () => {
  it.each(Object.keys(PUBLIC_LEGAL_ROUTES))(
    "serves standalone OCSC HTML with HTTP 200 on %s and trailing slash",
    (route) => {
      for (const candidate of [route, `${route}/`]) {
        const result = invoke(candidate);
        expect(result.next).not.toHaveBeenCalled();
        expect(result.statusCode).toBe(200);
        expect(result.headers.get("content-type")).toBe("text/html; charset=utf-8");
        expect(result.body).toContain("<!doctype html>");
        expect(result.body).toContain("OCSC Intelligence");
        expect(result.body).toContain("/legal/styles.css");
      }
    },
  );

  it("includes named AI providers and account deletion link in /privacy", () => {
    const result = invoke("/privacy");
    expect(result.body).toContain("OpenAI");
    expect(result.body).toContain("Anthropic");
    expect(result.body).toContain("Google (Gemini)");
    expect(result.body).toContain("OneSignal");
    expect(result.body).toContain("/account-deletion");
  });

  it("passes non-legal routes through to the SPA", () => {
    const result = invoke("/sign-in");
    expect(result.next).toHaveBeenCalledTimes(1);
    expect(result.body).toBe("");
  });
});
