// @vitest-environment jsdom
import type { CompanyAdminState, StaffLimitsState } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) => String.raw(parts, ...values),
    i18n: { locale: "en-GB" },
  }),
}));

const staffState: StaffLimitsState = {
  defaults: { routineRunsPerDay: 1, maxActiveRoutines: 5, monthlyBudgetUsd: 50 },
  memberModels: false,
  people: [
    {
      userId: "u1",
      name: "Wian Marais",
      email: "wian.marais@ocsc.ie",
      routineRunsPerDay: 2,
      maxActiveRoutines: 4,
      monthlyBudgetUsd: 100,
      modelAccess: "choose",
      allowedModels: ["openai/gpt-6.2-astra", "openrouter/anthropic/claude-opus"],
      activeRoutines: 1,
      spentThisMonthUsd: 12,
    },
    {
      userId: "u2",
      name: "Ian Crehan",
      email: "ian@ocsc.ie",
      routineRunsPerDay: null,
      maxActiveRoutines: null,
      monthlyBudgetUsd: null,
      modelAccess: null,
      allowedModels: [],
      activeRoutines: 0,
      spentThisMonthUsd: 0,
    },
  ],
};

function makeCompanyState(memberModels = false): CompanyAdminState {
  return {
    model: { provider: "openai", providerName: "OpenAI", modelId: "gpt-6-luna", keyHint: "1234" },
    providerKeys: [{ provider: "openrouter", providerName: "OpenRouter", keyHint: "5678" }],
    environmentModel: null,
    thinkingLevel: null,
    voice: {
      openaiConnected: true,
      keyHint: "1234",
      elevenlabsConnected: false,
      elevenlabsKeyHint: null,
    },
    features: {
      memberModels,
      computers: true,
      messaging: false,
      routines: true,
      evolvePlugins: false,
      outlookSend: false,
      outlookFiling: false,
      accountData: false,
      personalVault: false,
      cursorAgents: false,
      chatFileSearch: true,
      staffIntegrations: true,
      connectedApps: true,
      plugins: true,
      mcpServers: false,
      staffSkills: false,
      sendWithEnter: true,
      streamReplies: true,
      toolActivity: true,
      webImages: true,
    },
    access: {
      groups: [],
      featureAudiences: {},
      appAudiences: {},
      skillAudiences: {},
      ocscToolAudiences: {},
    },
    apps: [],
    ocscTools: [],
    builtInSkills: [],
    assistantModels: {},
    admins: ["keith@ocsc.ie"],
    staff: { accounts: 2, withOwnModels: 0 },
    computerAccess: {
      policy: "all",
      audience: { groups: [], emails: [] },
      monthlyBudgetUsd: null,
      activeComputers: 0,
    },
    storage: {
      cleanupEnabled: false,
      retentionDays: 90,
      lastRunAt: null,
      totalBytes: 0,
    },
    emailFiling: {
      enabled: false,
      minConfidence: 0.75,
      createProjectFolders: false,
      fileSentItems: false,
    },
  } as unknown as CompanyAdminState;
}

const { rpc } = vi.hoisted(() => ({
  rpc: {
    companyAdmin: {
      setFeatures: vi.fn(),
      staffLimits: { get: vi.fn(), setPerson: vi.fn() },
    },
    models: { list: vi.fn() },
  },
}));
vi.mock("../lib/rpc", () => ({ rpc }));
vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    me: { key: () => ["me"] },
    companyAdmin: {
      staffLimits: {
        get: {
          queryKey: () => ["staff-limits"],
          queryOptions: () => ({
            queryKey: ["staff-limits"],
            queryFn: rpc.companyAdmin.staffLimits.get,
          }),
        },
      },
    },
  }),
}));
vi.mock("@rakazo/ui-web", async (original) => ({
  ...(await original<typeof import("@rakazo/ui-web")>()),
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { StaffModelsSection } from "./AdminStaffModels";

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  rpc.companyAdmin.staffLimits.get.mockResolvedValue(staffState);
  rpc.companyAdmin.staffLimits.setPerson.mockResolvedValue(staffState);
  rpc.companyAdmin.setFeatures.mockResolvedValue(makeCompanyState(true));
  rpc.models.list.mockResolvedValue([
    {
      provider: "openai",
      providerName: "OpenAI",
      id: "gpt-6.2-astra",
      label: "GPT-6.2 Astra",
      billing: "Uses company key",
      managed: true,
    },
    {
      provider: "openrouter",
      providerName: "OpenRouter",
      id: "anthropic/claude-opus",
      label: "Anthropic: Claude Opus",
      billing: "Uses company key",
      managed: true,
    },
    {
      provider: "anthropic",
      providerName: "Anthropic",
      id: "claude-sonnet",
      label: "Claude Sonnet",
      billing: "api",
    },
  ]);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function render(
  state = makeCompanyState(false),
  onSaved = vi.fn().mockResolvedValue(undefined),
) {
  await act(async () =>
    root.render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <StaffModelsSection state={state} onSaved={onSaved} />
      </QueryClientProvider>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return onSaved;
}

async function setValue(selector: string, value: string) {
  await act(async () => {
    const input = host.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
    const proto =
      input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value);
    input.dispatchEvent(
      new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
    );
  });
}

it("shows staff model access summaries and filters people", async () => {
  await render();
  expect(host.textContent).toContain("Wian Marais");
  expect(host.textContent).toContain("GPT-6.2 Astra, Anthropic: Claude Opus");
  expect(host.textContent).toContain("Ian Crehan");

  const canChooseBtn = [...host.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Can choose (1)"),
  )!;
  await act(async () => canChooseBtn.click());
  expect(host.textContent).toContain("Wian Marais");
  expect(host.textContent).not.toContain("Ian Crehan");

  const allBtn = [...host.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("All (2)"),
  )!;
  await act(async () => allBtn.click());
  await setValue('input[aria-label="Search people"]', "ian@ocsc.ie");
  expect(host.textContent).toContain("Ian Crehan");
  expect(host.textContent).not.toContain("Wian Marais");
});

it("toggles company-wide memberModels directly from the Model page", async () => {
  const onSaved = await render();
  const toggle = host.querySelector<HTMLButtonElement>("#staff-models-company-default")!;
  await act(async () => toggle.click());
  expect(rpc.companyAdmin.setFeatures).toHaveBeenCalledWith({ memberModels: true });
  expect(onSaved).toHaveBeenCalled();
});

it("updates only modelAccess and allowedModels when saving a person", async () => {
  await render();
  const editButtons = [...host.querySelectorAll("button")].filter((b) => b.textContent === "Edit");
  // Open Ian Crehan (second person)
  await act(async () => editButtons[1]!.click());
  await setValue("#staff-model-access-u2", "choose");

  // Filter by provider = OpenRouter
  await setValue('select[aria-label="Filter by provider"]', "openrouter");
  expect(
    host.querySelector('[id="staff-model-u2-openrouter/anthropic/claude-opus"]'),
  ).not.toBeNull();
  expect(host.querySelector('[id="staff-model-u2-openai/gpt-6.2-astra"]')).toBeNull();

  await act(async () => {
    host
      .querySelector<HTMLButtonElement>('[id="staff-model-u2-openrouter/anthropic/claude-opus"]')!
      .click();
  });

  const saveBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Save")!;
  await act(async () => saveBtn.click());

  expect(rpc.companyAdmin.staffLimits.setPerson).toHaveBeenCalledWith({
    userId: "u2",
    modelAccess: "choose",
    allowedModels: ["openrouter/anthropic/claude-opus"],
  });
});
