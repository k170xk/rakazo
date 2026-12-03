import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { createAuth } from "./index.js";

function makeMinimalPrisma(
  users: Record<string, { id: string; email: string; isolated: boolean }>,
) {
  return {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
        for (const u of Object.values(users)) {
          if ((where.id && u.id === where.id) || (where.email && u.email === where.email)) {
            return u;
          }
        }
        return null;
      }),
    },
    deploymentSettings: {
      findUnique: vi.fn(async () => ({
        signupsEnabled: false,
        signupAllowlist: "",
        signupPolicyInitialized: true,
      })),
    },
  } as unknown as PrismaClient;
}

describe("password auth isolation when Evolve SSO is active", () => {
  it("refuses email/password sign-in for non-isolated staff accounts when evolveSso is enabled", async () => {
    const prisma = makeMinimalPrisma({
      staff: { id: "u-staff", email: "staff@ocsc.co.uk", isolated: false },
      review: { id: "u-review", email: "app-review@ocsc.me", isolated: true },
    });

    const auth = createAuth(prisma, {
      secret: "s".repeat(40),
      baseURL: "https://computer.ocsc.me",
      webOrigin: "https://computer.ocsc.me",
      passwordAuth: true,
      evolveSso: true,
      signupsEnabled: "false",
      signupAllowlist: "",
    });

    const staffAttempt = await auth.handler(
      new Request("https://computer.ocsc.me/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://computer.ocsc.me",
        },
        body: JSON.stringify({
          email: "staff@ocsc.co.uk",
          password: "any-password-12345678",
        }),
      }),
    );
    expect(staffAttempt.status).toBe(401);

    const resetAttempt = await auth.handler(
      new Request("https://computer.ocsc.me/api/auth/request-password-reset", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://computer.ocsc.me",
        },
        body: JSON.stringify({ email: "staff@ocsc.co.uk" }),
      }),
    );
    expect(resetAttempt.status).toBe(403);
  });
});
