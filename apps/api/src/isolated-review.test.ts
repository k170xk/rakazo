import type { ArtifactStore } from "@rakazo/adapter-kit";
import { setCompanyPolicy } from "@rakazo/adapters";
import { DEFAULT_COMPANY_FEATURES, DEFAULT_COMPANY_TOOLS } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isAdmin } from "./admins.js";
import { createAgentSkillsService } from "./agent-skills.js";
import { pendingAnnouncements } from "./announcements.js";
import { requireCompanyFeature } from "./company-admin.js";
import { evolveLeaverSweep } from "./evolve-leavers.js";
import { syncEvolvePhoto } from "./evolve-photo.js";
import {
  provisionReviewAccount,
  REVIEW_ACCOUNT_DEFAULTS,
  REVIEW_DEMO_BOTS,
} from "./review-account.js";
import type { RouterDeps } from "./router.js";
import { evolveActorEmail, evolveAssistantFor } from "./routes/bots.js";
import { meDto } from "./routes/shared.js";
import { transcribeVoice } from "./voice.js";

afterEach(() => {
  setCompanyPolicy({ features: null, tools: null });
  vi.restoreAllMocks();
});

const actor = {
  userId: "review-user-1",
  spaceId: "space-personal-1",
  email: "app-review@ocsc.me",
  isDeploymentOwner: false,
};

function makeUser(isolated: boolean) {
  return {
    id: actor.userId,
    email: "app-review@ocsc.me",
    emailVerified: true,
    name: "App Review",
    image: null,
    timezone: null,
    locale: null,
    botAvatarSet: "organic",
    computerAccess: "full",
    modelAccess: "fixed",
    allowedModels: [],
    isolated,
    signupSurvey: null,
  };
}

describe("isolated review account API guards", () => {
  it("strips Evolve, admin, computer, and company capabilities in meDto for isolated users", async () => {
    setCompanyPolicy({
      features: {
        ...DEFAULT_COMPANY_FEATURES,
        evolveTools: true,
        evolvePlugins: true,
        staffIntegrations: true,
        connectedApps: true,
        plugins: true,
        mcpServers: true,
        outlookSend: true,
        outlookFiling: true,
        cursorAgents: true,
        computers: true,
        staffSkills: true,
        personalVault: true,
      },
      tools: DEFAULT_COMPANY_TOOLS,
    });

    const prisma = {
      user: {
        findUnique: vi.fn(async () => makeUser(true)),
        findUniqueOrThrow: vi.fn(async () => makeUser(true)),
      },
      userModelCredential: { findMany: vi.fn(async () => []) },
      userModelRoleChoice: { findMany: vi.fn(async () => []) },
      spaceModelRoleChoice: { findMany: vi.fn(async () => []) },
      spaceSettingOverride: { findUnique: vi.fn(async () => null) },
      deploymentSettings: { findUnique: vi.fn(async () => null) },
    } as unknown as PrismaClient;

    const deps = {
      prisma,
      secrets: { load: vi.fn() },
      evolvePlugins: { url: "https://evolve.test/functions/v1/", secret: "s".repeat(40) },
      env: {
        adminEmails: ["app-review@ocsc.me"],
        defaultProvider: "openai",
        defaultModel: "gpt-5.4",
        sandboxProvider: "docker",
        phoneCallsEnabled: false,
        ticketBoardEnabled: false,
        navLinks: [{ label: "Evolve", href: "https://evolve.ocsc.me" }],
        mcpStdioEnabled: true,
        mcpStdioAllowedCommands: ["npx"],
        deploymentModelConfigured: true,
        agentRuntime: "pi",
      },
    } as unknown as RouterDeps;

    const me = await meDto(deps, actor);

    expect(me.isAdmin).toBe(false);
    expect(me.companyEvolveTools).toBe(false);
    expect(me.dictationEnabled).toBe(false);
    expect(me.computerAccess).toBe("none");
    expect(me.sandboxProvider).toBe("none");
    expect(me.mcpStdioEnabled).toBe(false);
    expect(me.navLinks).toEqual([]);
    expect(me.features).toMatchObject({
      evolveTools: false,
      evolvePlugins: false,
      staffIntegrations: false,
      connectedApps: false,
      plugins: false,
      mcpServers: false,
      outlookSend: false,
      outlookFiling: false,
      cursorAgents: false,
      computers: false,
      staffSkills: false,
      personalVault: false,
      accountData: true,
    });
  });

  it("blocks evolveActorEmail, evolveAssistantFor, isAdmin, company features, announcements, photo sync, and Evolve Whisper", async () => {
    setCompanyPolicy({
      features: { ...DEFAULT_COMPANY_FEATURES, evolveTools: true, plugins: true },
      tools: DEFAULT_COMPANY_TOOLS,
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const prisma = {
      user: {
        findUnique: vi.fn(async () => ({
          id: actor.userId,
          email: "keith@ocsc.co.uk",
          emailVerified: true,
          isolated: true,
        })),
      },
      companyAnnouncement: { findMany: vi.fn(async () => [{ id: "ann-1" }]) },
      userVoiceCredential: { findMany: vi.fn(async () => []) },
      userVoicePreference: { findMany: vi.fn(async () => []) },
      spaceVoicePreference: { findMany: vi.fn(async () => []) },
      spaceSettingOverride: { findUnique: vi.fn(async () => null) },
      deploymentSettings: { findUnique: vi.fn(async () => null) },
    } as unknown as PrismaClient;

    const deps = {
      prisma,
      secrets: { load: vi.fn() },
      evolvePlugins: { url: "https://evolve.test/functions/v1/", secret: "s".repeat(40) },
      env: { adminEmails: ["keith@ocsc.co.uk"] },
    } as unknown as RouterDeps;

    expect(await evolveActorEmail(deps, actor)).toBeNull();
    expect(await isAdmin(deps, actor.userId)).toBe(false);
    await expect(evolveAssistantFor(deps, actor, "asst-1")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(requireCompanyFeature(deps, actor, "evolveTools")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(requireCompanyFeature(deps, actor, "plugins")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(await pendingAnnouncements(deps, actor.userId)).toEqual([]);
    await syncEvolvePhoto(deps, { id: actor.userId, email: "keith@ocsc.co.uk", image: null });
    await expect(
      transcribeVoice(
        deps as never,
        { ...actor, email: "keith@ocsc.co.uk" },
        { audio: new Uint8Array([1, 2, 3]), mimeType: "audio/webm" },
      ),
    ).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("hides company skills from isolated users while keeping them for regular staff", async () => {
    setCompanyPolicy({
      features: DEFAULT_COMPANY_FEATURES,
      tools: {
        ...DEFAULT_COMPANY_TOOLS,
        companySkills: [
          {
            id: "ocsc-secret-skill",
            name: "ocsc-internal-bids",
            description: "Internal bid guidance",
            content: "---\nname: ocsc-internal-bids\ndescription: Internal\n---\nSecret",
            availableToAll: true,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    });

    const makeService = (isolated: boolean) =>
      createAgentSkillsService({
        user: { findUnique: vi.fn(async () => ({ isolated })) },
        agentSkill: { findMany: vi.fn(async () => []) },
      } as unknown as PrismaClient);

    const isolatedSkills = await makeService(true).list(actor);
    expect(isolatedSkills.some((skill) => skill.id === "company:ocsc-secret-skill")).toBe(false);
    await expect(
      makeService(true).get(actor, { skillId: "company:ocsc-secret-skill" }),
    ).rejects.toThrow();
    await expect(makeService(true).get(actor, { name: "ocsc-internal-bids" })).rejects.toThrow();

    const staffSkills = await makeService(false).list(actor);
    expect(staffSkills.some((skill) => skill.id === "company:ocsc-secret-skill")).toBe(true);
  });

  it("skips isolated users in the Evolve leaver sweep even with a staff domain email", async () => {
    const isActive = vi.fn(async () => false);
    const deleteSessions = vi.fn(async () => ({ count: 0 }));
    const db = {
      user: {
        findMany: async () => [
          { id: "u-isolated", email: "review@ocsc.co.uk", isolated: true },
          { id: "u-staff", email: "staff@ocsc.co.uk", isolated: false },
        ],
      },
      connection: { findMany: async () => [], updateMany: vi.fn(async () => ({ count: 0 })) },
      secret: { deleteMany: vi.fn(async () => ({ count: 0 })) },
      session: { deleteMany: deleteSessions },
      routine: { updateMany: vi.fn(async () => ({ count: 0 })) },
      $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
    };

    const sweep = evolveLeaverSweep({
      prisma: db as never,
      isActive,
      now: () => 0,
    });
    await sweep(new AbortController().signal);
    expect(isActive).toHaveBeenCalledTimes(1);
    expect(isActive).toHaveBeenCalledWith("staff@ocsc.co.uk");
    expect(deleteSessions).not.toHaveBeenCalled();
  });
});

describe("provisionReviewAccount", () => {
  function makeInMemoryProvisionEnv() {
    let seq = 1;
    const users = new Map<string, Record<string, unknown>>();
    const accounts = new Map<string, Record<string, unknown>>();
    const orgs = new Map<string, Record<string, unknown>>();
    const spaces = new Map<string, Record<string, unknown>>();
    const bots = new Map<string, Record<string, unknown>>();
    const threads = new Map<string, Record<string, unknown>>();
    const messages = new Map<string, Record<string, unknown>>();
    const artifacts = new Map<string, Record<string, unknown>>();
    const sessions: Array<{ userId: string }> = [{ userId: "stale" }];
    let settings: Record<string, unknown> = {
      id: "default",
      signupsEnabled: false,
      signupAllowlist: "",
      signupPolicyInitialized: true,
    };
    const storedBytes = new Map<string, Uint8Array>();

    const tx = {
      $queryRaw: vi.fn(async () => []),
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
          for (const u of users.values()) {
            if ((where.id && u.id === where.id) || (where.email && u.email === where.email)) {
              return u;
            }
          }
          return null;
        }),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const { accounts: nested, ...rest } = data;
          users.set(String(rest.id), { ...rest });
          const createdAccount = (nested as { create?: Record<string, unknown> } | undefined)
            ?.create;
          if (createdAccount) {
            accounts.set(String(createdAccount.id), { ...createdAccount, userId: rest.id });
          }
          return rest;
        }),
        update: vi.fn(
          async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
            const current = users.get(where.id)!;
            const updated = { ...current, ...data };
            users.set(where.id, updated);
            return updated;
          },
        ),
      },
      account: {
        findFirst: vi.fn(async ({ where }: { where: { userId: string; providerId: string } }) => {
          for (const a of accounts.values()) {
            if (a.userId === where.userId && a.providerId === where.providerId) return a;
          }
          return null;
        }),
        update: vi.fn(
          async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
            const updated = { ...accounts.get(where.id)!, ...data };
            accounts.set(where.id, updated);
            return updated;
          },
        ),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          accounts.set(String(data.id), { ...data });
          return data;
        }),
      },
      session: {
        deleteMany: vi.fn(async ({ where }: { where: { userId: string } }) => {
          const before = sessions.length;
          for (let i = sessions.length - 1; i >= 0; i -= 1) {
            if (sessions[i]!.userId === where.userId) sessions.splice(i, 1);
          }
          return { count: before - sessions.length };
        }),
      },
      organization: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          for (const o of orgs.values()) {
            if (o.slug === data.slug) throw Object.assign(new Error("unique"), { code: "P2002" });
          }
          orgs.set(String(data.id), { ...data });
          return data;
        }),
        findUniqueOrThrow: vi.fn(async ({ where }: { where: { slug: string } }) => {
          for (const o of orgs.values()) if (o.slug === where.slug) return o;
          throw new Error("not found");
        }),
      },
      member: { create: vi.fn(async () => ({})) },
      space: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          if (spaces.has(String(data.id))) {
            throw Object.assign(new Error("unique"), { code: "P2002" });
          }
          spaces.set(String(data.id), { ...data });
          return data;
        }),
      },
      spaceMember: {
        create: vi.fn(async () => ({})),
        findUnique: vi.fn(
          async ({ where }: { where: { spaceId_userId: { spaceId: string } } }) => ({
            space: { id: where.spaceId_userId.spaceId, deletingAt: null },
          }),
        ),
      },
      memoryDocument: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({})),
      },
      notificationPreference: { create: vi.fn(async () => ({})) },
      deploymentSettings: {
        findUnique: vi.fn(async () => settings),
        upsert: vi.fn(
          async ({
            create,
            update,
          }: {
            create: Record<string, unknown>;
            update: Record<string, unknown>;
          }) => {
            settings = { ...settings, ...(Object.keys(update).length ? update : create) };
            return settings;
          },
        ),
      },
      computer: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: `comp-${seq++}`,
          ...data,
        })),
        upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => ({
          id: `comp-${seq++}`,
          ...create,
        })),
      },
      browserProfile: { create: vi.fn(async () => ({})) },
      bot: {
        aggregate: vi.fn(async () => ({ _max: { position: bots.size } })),
        findMany: vi.fn(async () => [...bots.values()]),
        findFirstOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
          const b = bots.get(where.id)!;
          const thread = [...threads.values()].find((t) => t.botId === b.id) ?? null;
          return { ...b, thread, computer: null };
        }),
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          for (const b of bots.values()) {
            if (
              b.spaceId === where.spaceId &&
              b.userId === where.userId &&
              b.spawnKey === where.spawnKey
            ) {
              const thread = [...threads.values()].find((t) => t.botId === b.id) ?? null;
              return { ...b, thread };
            }
          }
          return null;
        }),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const id = String(data.id ?? `bot-${seq++}`);
          const row = {
            createdAt: new Date(),
            updatedAt: new Date(),
            disabledBuiltinTools: [],
            ...data,
            id,
          };
          bots.set(id, row);
          return row;
        }),
        deleteMany: vi.fn(async ({ where }: { where: { spawnKey?: { in: string[] } } }) => {
          let count = 0;
          for (const [id, b] of bots.entries()) {
            if (!where.spawnKey || where.spawnKey.in.includes(String(b.spawnKey))) {
              bots.delete(id);
              for (const [tid, t] of threads.entries()) {
                if (t.botId === id) {
                  threads.delete(tid);
                  for (const [mid, m] of messages.entries()) {
                    if (m.threadId === tid) messages.delete(mid);
                  }
                }
              }
              count += 1;
            }
          }
          return { count };
        }),
      },
      thread: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const id = `thread-${seq++}`;
          const row = { id, nextMessageSeq: 1, ...data };
          threads.set(id, row);
          return row;
        }),
        findFirst: vi.fn(async ({ where }: { where: { botId: string } }) => {
          return [...threads.values()].find((t) => t.botId === where.botId) ?? null;
        }),
        update: vi.fn(async ({ where }: { where: { id: string } }) => {
          const row = threads.get(where.id)!;
          row.nextMessageSeq = Number(row.nextMessageSeq) + 1;
          return { nextMessageSeq: row.nextMessageSeq };
        }),
      },
      message: {
        count: vi.fn(async ({ where }: { where: { threadId: string } }) => {
          return [...messages.values()].filter((m) => m.threadId === where.threadId).length;
        }),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const id = `msg-${seq++}`;
          const row = { id, ...data };
          messages.set(id, row);
          return row;
        }),
      },
      artifact: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          for (const a of artifacts.values()) {
            if (
              a.spaceId === where.spaceId &&
              a.userId === where.userId &&
              a.clientNonce === where.clientNonce
            ) {
              return a;
            }
          }
          return null;
        }),
        findMany: vi.fn(async ({ where }: { where: { clientNonce?: { in: string[] } } }) => {
          return [...artifacts.values()].filter(
            (a) => !where.clientNonce || where.clientNonce.in.includes(String(a.clientNonce)),
          );
        }),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const id = `art-${seq++}`;
          const row = { id, ...data };
          artifacts.set(id, row);
          return row;
        }),
        deleteMany: vi.fn(async ({ where }: { where: { clientNonce?: { in: string[] } } }) => {
          let count = 0;
          for (const [id, a] of artifacts.entries()) {
            if (!where.clientNonce || where.clientNonce.in.includes(String(a.clientNonce))) {
              artifacts.delete(id);
              count += 1;
            }
          }
          return { count };
        }),
      },
      $transaction: async <T>(fn: (client: unknown) => Promise<T>) => fn(tx),
    };

    const artifactStore = {
      describe: () => ({
        id: "memory",
        contractVersion: "1",
        adapterVersion: "1",
        capabilities: {},
      }),
      put: vi.fn(async (input: { bytes: Uint8Array }) => {
        const id = `stored-${seq++}`;
        storedBytes.set(id, input.bytes);
        return { id, hash: String(input.bytes.byteLength) };
      }),
      get: vi.fn(async (id: string) => storedBytes.get(id)!),
      remove: vi.fn(async (id: string) => {
        storedBytes.delete(id);
      }),
    } as unknown as ArtifactStore;

    return {
      prisma: tx as unknown as PrismaClient,
      artifactStore,
      users,
      orgs,
      bots,
      messages,
      artifacts,
      storedBytes,
      getSettings: () => settings,
    };
  }

  it("creates an isolated capped account with fictional demo bots/files and is idempotent", async () => {
    const env = makeInMemoryProvisionEnv();
    const first = await provisionReviewAccount({
      prisma: env.prisma,
      artifacts: env.artifactStore,
      hashPassword: async (pw) => `hashed:${pw}`,
      email: "App-Review@ocsc.me",
      password: "a-very-strong-review-password-2026",
      adminEmails: ["keith@ocsc.co.uk"],
    });

    expect(first.createdUser).toBe(true);
    expect(first.email).toBe("app-review@ocsc.me");
    expect(first.bots).toHaveLength(REVIEW_DEMO_BOTS.length);
    expect(first.bots.every((bot) => bot.created)).toBe(true);
    expect(first.artifacts).toHaveLength(REVIEW_DEMO_BOTS.length);
    expect(first.artifacts.every((a) => a.created)).toBe(true);

    const savedUser = env.users.get(first.userId)!;
    expect(savedUser).toMatchObject({
      isolated: true,
      emailVerified: true,
      computerAccess: REVIEW_ACCOUNT_DEFAULTS.computerAccess,
      modelAccess: REVIEW_ACCOUNT_DEFAULTS.modelAccess,
      monthlyBudgetUsd: REVIEW_ACCOUNT_DEFAULTS.monthlyBudgetUsd,
      maxActiveRoutines: REVIEW_ACCOUNT_DEFAULTS.maxActiveRoutines,
      routineRunsPerDay: REVIEW_ACCOUNT_DEFAULTS.routineRunsPerDay,
    });
    expect(env.orgs.size).toBe(1);
    expect(env.getSettings().signupsEnabled).toBe(false);
    expect(env.messages.size).toBe(2);

    // Re-running without --reset is strictly idempotent.
    const second = await provisionReviewAccount({
      prisma: env.prisma,
      artifacts: env.artifactStore,
      hashPassword: async (pw) => `hashed:${pw}`,
      email: "app-review@ocsc.me",
      password: "a-very-strong-review-password-2026",
      adminEmails: ["keith@ocsc.co.uk"],
    });
    expect(second.createdUser).toBe(false);
    expect(second.bots.every((bot) => !bot.created)).toBe(true);
    expect(second.artifacts.every((a) => !a.created)).toBe(true);
    expect(env.bots.size).toBe(2);
    expect(env.artifacts.size).toBe(2);
    expect(env.messages.size).toBe(2);

    // Re-running with --reset recreates demo bots and artifacts cleanly.
    const resetRun = await provisionReviewAccount({
      prisma: env.prisma,
      artifacts: env.artifactStore,
      hashPassword: async (pw) => `hashed:${pw}`,
      email: "app-review@ocsc.me",
      password: "a-very-strong-review-password-2026",
      adminEmails: ["keith@ocsc.co.uk"],
      reset: true,
    });
    expect(resetRun.resetApplied).toBe(true);
    expect(resetRun.bots.every((bot) => bot.created)).toBe(true);
    expect(resetRun.artifacts.every((a) => a.created)).toBe(true);
    expect(env.bots.size).toBe(2);
    expect(env.artifacts.size).toBe(2);
  });

  it("refuses admin emails, weak passwords, and existing non-isolated staff accounts", async () => {
    const env = makeInMemoryProvisionEnv();
    await expect(
      provisionReviewAccount({
        prisma: env.prisma,
        artifacts: env.artifactStore,
        hashPassword: async (pw) => pw,
        email: "admin@ocsc.co.uk",
        password: "a-very-strong-review-password-2026",
        adminEmails: ["admin@ocsc.co.uk"],
      }),
    ).rejects.toThrow(/RAKAZO_ADMIN_EMAILS/);

    await expect(
      provisionReviewAccount({
        prisma: env.prisma,
        artifacts: env.artifactStore,
        hashPassword: async (pw) => pw,
        email: "app-review@ocsc.me",
        password: "too-short",
      }),
    ).rejects.toThrow(/16 characters/);

    env.users.set("staff-1", { id: "staff-1", email: "staff@ocsc.co.uk", isolated: false });
    await expect(
      provisionReviewAccount({
        prisma: env.prisma,
        artifacts: env.artifactStore,
        hashPassword: async (pw) => pw,
        email: "staff@ocsc.co.uk",
        password: "a-very-strong-review-password-2026",
      }),
    ).rejects.toThrow(/non-isolated/);
  });
});
