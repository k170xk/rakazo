import type { AdapterContext, ConnectorEvent, SecretStore } from "@rakazo/adapter-kit";
import { DEFAULT_COMPANY_FEATURES, DEFAULT_COMPANY_TOOLS } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  findSiteLogin,
  listBotSecrets,
  loadBotCommandEnvironment,
  loadLoginPasswordRedactions,
} from "./bot-secrets.js";
import {
  applyIsolatedFeaturePolicy,
  companyFeatureOpenForRun,
  isDeploymentAdmin,
  setCompanyPolicy,
} from "./company-policy.js";
import { EvolveCompanyTools } from "./evolve-company-tools.js";
import { resetLibraryTemplateCache, withDefaultWordTemplate } from "./ocsc-tool.js";
import { evolvePluginTools } from "./run-tools-evolve-plugins.js";
import {
  applyAssistantSkillPolicy,
  companyAgentSkillRecords,
  listAgentSkillRecords,
  resolveAssistantRequiredSkills,
  sharedAgentSkillRecords,
  skillReadFromTool,
} from "./skill-tools.js";

const SECRET = "s".repeat(40);
const connection = { url: "https://evolve.test/functions/v1/", secret: SECRET };
const adapterContext = {
  operationId: "op-1",
  traceId: "trace-1",
  spaceId: "space-1",
  userId: "isolated-user-1",
  botId: "bot-1",
  signal: new AbortController().signal,
} as AdapterContext;

async function collect(events: AsyncIterable<ConnectorEvent>) {
  const out: ConnectorEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

afterEach(() => {
  setCompanyPolicy({ features: null, tools: null });
  resetLibraryTemplateCache();
  vi.restoreAllMocks();
});

describe("isolated review account worker/adapter defense-in-depth", () => {
  it("blocks EvolveCompanyTools discovery, resolution, and execution for isolated users", async () => {
    const fetchSpy = vi.fn(async () =>
      Response.json({
        jsonrpc: "2.0",
        id: 1,
        result: {
          tools: [{ name: "search_project_datasheets", description: "Projects", inputSchema: {} }],
        },
      }),
    ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

    const isolatedPrisma = {
      user: {
        findUnique: vi.fn(async () => ({
          email: "app-review@ocsc.me",
          emailVerified: true,
          isolated: true,
        })),
      },
    } as unknown as PrismaClient;

    const tools = new EvolveCompanyTools(isolatedPrisma, connection, { fetch: fetchSpy });

    expect(await tools.discoverTools(adapterContext)).toEqual([]);
    expect(
      await tools.resolveCall(
        { executionId: "ex-1", tool: "mcp__evolve__search_project_datasheets", args: {} },
        adapterContext,
      ),
    ).toBeUndefined();

    const execEvents = await collect(
      tools.execute(
        { executionId: "ex-2", tool: "mcp__evolve__search_project_datasheets", args: {} },
        adapterContext,
      ),
    );
    expect(execEvents).toEqual([
      { type: "error", message: "Evolve's tools are not available for this account." },
    ]);

    const unavailableEvents = await collect(
      tools.execute(
        { executionId: "ex-3", tool: "mcp__evolve__unavailable", args: {} },
        adapterContext,
      ),
    );
    expect(unavailableEvents).toEqual([
      { type: "error", message: "Evolve's tools are not available for this account." },
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("omits company skills everywhere in skill-tools when isolated is true", async () => {
    setCompanyPolicy({
      features: DEFAULT_COMPANY_FEATURES,
      tools: {
        ...DEFAULT_COMPANY_TOOLS,
        companySkills: [
          {
            id: "company-bid-guide",
            name: "ocsc-bid-guide",
            description: "Internal bid guidance",
            content: "---\nname: ocsc-bid-guide\ndescription: Internal\n---\nConfidential",
            availableToAll: true,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        assistantConfigs: {
          "asst-1": {
            skills: [{ skillKey: "company:company-bid-guide", mode: "required" }],
          },
        },
      },
    });

    const prisma = {
      agentSkill: { findMany: vi.fn(async () => []) },
    } as unknown as PrismaClient;

    expect(companyAgentSkillRecords("asst-1", { isolated: true })).toEqual([]);
    expect(companyAgentSkillRecords("asst-1", { isolated: false })).toHaveLength(1);
    expect(
      sharedAgentSkillRecords("asst-1", { isolated: true }).some((s) => s.source === "company"),
    ).toBe(false);
    expect(
      applyAssistantSkillPolicy([], "asst-1", { isolated: true }).some(
        (s) => s.source === "company",
      ),
    ).toBe(false);
    expect(resolveAssistantRequiredSkills("asst-1", { isolated: true })).toEqual([]);
    expect(resolveAssistantRequiredSkills("asst-1", { isolated: false })).toHaveLength(1);

    const listed = await listAgentSkillRecords(
      prisma,
      { spaceId: "s1", userId: "u1" },
      { assistantId: "asst-1", isolated: true },
    );
    expect(listed.some((s) => s.source === "company")).toBe(false);

    const readAttempt = await skillReadFromTool(
      prisma,
      { spaceId: "s1", userId: "u1" },
      { name: "ocsc-bid-guide" },
      { assistantId: "asst-1", isolated: true },
    );
    expect(readAttempt).toEqual({ error: "Skill not found." });
  });

  it("refuses Document Library default word templates for isolated users even when cached", async () => {
    setCompanyPolicy({
      features: DEFAULT_COMPANY_FEATURES,
      tools: { ...DEFAULT_COMPANY_TOOLS, defaultWordTemplateId: "tpl-ocsc-report" },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        title: "OCSC Report",
        fileUrl: "https://evolve.test/files/ocsc-report.docx",
      }),
    );

    const staffCtx = {
      ownerIsolated: false,
      run: { userId: "staff-1" },
      deps: {
        evolvePlugins: connection,
        prisma: {
          user: {
            findUnique: vi.fn(async () => ({
              email: "staff@ocsc.co.uk",
              emailVerified: true,
              isolated: false,
            })),
          },
        },
      },
    } as never;

    // Warm the module-level template cache via a staff run.
    const staffArgs = await withDefaultWordTemplate(staffCtx, "word", ["new", "--out", "a.docx"]);
    expect(staffArgs).toContain("--default-template-url");
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // An isolated user must NOT receive the cached template or trigger a lookup.
    const isolatedCtx = {
      ownerIsolated: true,
      run: { userId: "isolated-1" },
      deps: {
        evolvePlugins: connection,
        prisma: {
          user: {
            findUnique: vi.fn(async () => ({
              email: "app-review@ocsc.me",
              emailVerified: true,
              isolated: true,
            })),
          },
        },
      },
    } as never;

    const isolatedArgs = await withDefaultWordTemplate(isolatedCtx, "word", [
      "new",
      "--out",
      "b.docx",
    ]);
    expect(isolatedArgs).toEqual(["new", "--out", "b.docx"]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("blocks built-in Evolve plugin/profile tools for isolated users", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const ctx = {
      run: { userId: "isolated-1" },
      context: adapterContext,
      deps: {
        evolvePlugins: connection,
        prisma: {
          user: {
            findUnique: vi.fn(async () => ({
              email: "keith@ocsc.co.uk",
              emailVerified: true,
              isolated: true,
            })),
          },
        },
      },
    } as never;

    const finished: unknown[] = [];
    await evolvePluginTools.evolve_my_profile!(ctx, {
      args: {},
      finish: (value: unknown) => {
        finished.push(value);
        return value;
      },
    } as never);

    expect(finished).toEqual([{ error: "Your account has no email to match in Evolve." }]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("never grants admin or blocked features and never exposes company vault secrets to isolated users", async () => {
    setCompanyPolicy({
      features: { ...DEFAULT_COMPANY_FEATURES, evolveTools: true, computers: true },
      tools: DEFAULT_COMPANY_TOOLS,
    });

    const isolatedPrisma = {
      user: {
        findUnique: vi.fn(async () => ({
          email: "admin@ocsc.co.uk",
          emailVerified: true,
          isolated: true,
        })),
      },
      vaultCredential: {
        findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          if (where.userId === "company") {
            return [
              {
                id: "cv-1",
                name: "COMPANY_API_KEY",
                origin: "https://internal.ocsc.me",
                auth: { type: "command" },
                title: "Company secret",
                note: "",
                ciphertext: "enc",
              },
            ];
          }
          return [];
        }),
      },
      space: { findUnique: vi.fn(async () => ({ organizationId: "org-1" })) },
      spaceSettingOverride: { findUnique: vi.fn(async () => null) },
    } as unknown as PrismaClient;

    expect(
      await isDeploymentAdmin(isolatedPrisma, "isolated-1", {
        RAKAZO_ADMIN_EMAILS: "admin@ocsc.co.uk",
      }),
    ).toBe(false);
    expect(await companyFeatureOpenForRun(isolatedPrisma, "evolveTools", "isolated-1")).toBe(false);
    expect(applyIsolatedFeaturePolicy(DEFAULT_COMPANY_FEATURES)).toMatchObject({
      evolveTools: false,
      evolvePlugins: false,
      computers: false,
      mcpServers: false,
      plugins: false,
      connectedApps: false,
    });

    const secretStore = { load: vi.fn(async () => "SUPER_SECRET") } as unknown as SecretStore;
    const scope = { spaceId: "space-1", userId: "isolated-1" };

    expect(await loadBotCommandEnvironment(isolatedPrisma, secretStore, scope)).toEqual({});
    expect(await listBotSecrets(isolatedPrisma, secretStore, scope)).toEqual([]);
    expect(await findSiteLogin(isolatedPrisma, scope, "https://internal.ocsc.me")).toBeNull();
    expect(await loadLoginPasswordRedactions(isolatedPrisma, secretStore, scope)).toEqual([]);
    expect(secretStore.load).not.toHaveBeenCalled();
  });
});
