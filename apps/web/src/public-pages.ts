import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

/**
 * Standalone public HTML documents required by Apple App Store and Google Play
 * (must return HTTP 200 HTML directly without sign-in or SPA hydration).
 */
export const PUBLIC_LEGAL_ROUTES: Readonly<Record<string, string>> = {
  "/privacy": "legal/privacy.html",
  "/terms": "legal/terms.html",
  "/support": "legal/support.html",
  "/about": "legal/about.html",
  "/marketing": "legal/about.html",
  "/account-deletion": "legal/account-deletion.html",
};

function normalizePath(url: string | undefined): string {
  const raw = (url ?? "/").split("?", 1)[0] ?? "/";
  if (raw.length > 1 && raw.endsWith("/")) return raw.slice(0, -1);
  return raw;
}

export function publicLegalPagesMiddleware(roots: readonly string[]) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method && req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    const relative = PUBLIC_LEGAL_ROUTES[normalizePath(req.url)];
    if (!relative) {
      next();
      return;
    }
    const file = roots
      .map((root) => path.join(root, relative))
      .find((candidate) => existsSync(candidate));
    if (!file) {
      next();
      return;
    }
    const html = readFileSync(file, "utf8");
    res.statusCode = 200;
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("cache-control", "public, max-age=300");
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    res.end(html);
  };
}
