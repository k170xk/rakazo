import type { SecretStore } from "@rakazo/adapter-kit";
import type {
  CompanyAssistantConfig,
  CompanyAssistantModel,
  CompanyFeatureId,
  CompanyFeatures,
  CompanySkill,
  CompanyTools,
  StaffLimits,
  ThinkingLevel,
} from "@rakazo/contracts";
import {
  AUDIENCE_FEATURES,
  ComputerAccessSchema,
  canonicalPiProviderId,
  companyFeaturesFrom,
  companyToolsFrom,
  DEFAULT_COMPANY_FEATURES,
  DEFAULT_STAFF_LIMITS,
  inAudience,
  isAudienceFeature,
  staffLimitsFrom,
  ThinkingLevelSchema,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { isIsolatedUser, runAsSystem } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";

/** Record id binding the company model's encrypted key to the deployment settings row. */
export const COMPANY_MODEL_SECRET_RECORD = "deployment-model";

/** Record id binding an additional company provider key to the deployment settings row. */
export function companyProviderSecretRecord(provider: string): string {
  return `deployment-model-provider:${canonicalPiProviderId(provider)}`;
}

export type StoredCompanyProviderKey = {
  ciphertext: string;
  keyHint?: string | null;
  updatedAt?: string;
};

/** Parse the JSON map of additional company provider keys stored on deployment_settings. */
export function storedCompanyProviderKeysFrom(
  raw: unknown,
): Record<string, StoredCompanyProviderKey> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, StoredCompanyProviderKey> = {};
  for (const [provider, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!provider || !value || typeof value !== "object" || Array.isArray(value)) continue;
    const record = value as Record<string, unknown>;
    if (typeof record.ciphertext !== "string" || !record.ciphertext) continue;
    const canonical = canonicalPiProviderId(provider);
    result[canonical] = {
      ciphertext: record.ciphertext,
      ...(typeof record.keyHint === "string" || record.keyHint === null
        ? { keyHint: record.keyHint }
        : {}),
      ...(typeof record.updatedAt === "string" ? { updatedAt: record.updatedAt } : {}),
    };
  }
  return result;
}

/** Other processes pick up an admin's change within this window. */
const REFRESH_MS = 15_000;

export type LiveCompanyModel = { provider: string; model: string; key: string };

let loadedFeatures: CompanyFeatures | null = null;
let loadedModel: LiveCompanyModel | null = null;
let loadedProviderKeys = new Map<string, string>();
let loadedTools: CompanyTools | null = null;
let loadedThinkingLevel: ThinkingLevel | null = null;
let loadedStaffLimits: StaffLimits | null = null;

export function companyFeatures(): CompanyFeatures {
  let features = loadedFeatures ?? DEFAULT_COMPANY_FEATURES;
  // The browser suite sets this so its vault specs can open the page. A deployment
  // leaves it unset; the admin switch is what turns personal vaults on.
  if (process.env.RAKAZO_E2E_PERSONAL_VAULT === "1")
    features = { ...features, personalVault: true };
  // The browser suite sets this so its skill specs can open the staff sections.
  if (process.env.RAKAZO_E2E_STAFF_SKILLS === "1") features = { ...features, staffSkills: true };
  return features;
}

/** Whether a switch is on and, if an admin limited it, this person is in its audience. Admins are not exempt here. */
export function companyFeatureOpenTo(feature: CompanyFeatureId, userId: string): boolean {
  if (!companyFeatures()[feature]) return false;
  if (!isAudienceFeature(feature)) return true;
  const tools = companyTools();
  return inAudience(tools.featureAudiences?.[feature], tools.accessGroups, userId);
}

/** The company switches as they apply to one person; admins see every switch as the company set it. */
export function companyFeaturesFor(userId: string, admin: boolean): CompanyFeatures {
  const features = { ...companyFeatures() };
  if (admin) return features;
  for (const feature of AUDIENCE_FEATURES) {
    if (features[feature]) features[feature] = companyFeatureOpenTo(feature, userId);
  }
  return features;
}

/**
 * Company-internal or Evolve-linked features forced off for isolated non-staff accounts
 * (e.g. App Review demo accounts), enforced in API capabilities, RPC guards, and worker runs.
 */
export const ISOLATED_BLOCKED_FEATURES: ReadonlySet<CompanyFeatureId> = new Set([
  "evolveTools",
  "evolvePlugins",
  "staffIntegrations",
  "connectedApps",
  "plugins",
  "mcpServers",
  "outlookSend",
  "outlookFiling",
  "cursorAgents",
  "computers",
  "staffSkills",
  "personalVault",
]);

/** Forces every company-internal and Evolve-linked feature off for an isolated account, while keeping accountData on so App Review can exercise Delete account. */
export function applyIsolatedFeaturePolicy(features: CompanyFeatures): CompanyFeatures {
  const next = { ...features };
  for (const feature of ISOLATED_BLOCKED_FEATURES) {
    next[feature] = false;
  }
  next.accountData = true;
  return next;
}

/** companyFeatureOpenTo for a run's owner, letting deployment admins through, so they can test. */
export async function companyFeatureOpenForRun(
  prisma: Pick<PrismaClient, "user">,
  feature: CompanyFeatureId,
  userId: string,
): Promise<boolean> {
  if (ISOLATED_BLOCKED_FEATURES.has(feature) && (await isIsolatedUser(prisma, userId))) {
    return false;
  }
  if (companyFeatureOpenTo(feature, userId)) return true;
  return companyFeatures()[feature] && (await isDeploymentAdmin(prisma, userId));
}

/** Company routine and spend limits that people without their own override follow. */
export function companyStaffLimits(): StaffLimits {
  return loadedStaffLimits ?? DEFAULT_STAFF_LIMITS;
}

/** Built-in skills and company tools switched off for every account. */
export function companyTools(): CompanyTools {
  return loadedTools ?? companyToolsWithDefaults(undefined);
}

/**
 * Whether the account is listed in RAKAZO_ADMIN_EMAILS with a verified email, as the API
 * decides admins, for processes such as the worker that have no admin list of their own.
 */
export async function isDeploymentAdmin(
  prisma: Pick<PrismaClient, "user">,
  userId: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  const admins = (env.RAKAZO_ADMIN_EMAILS ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((email) => email.toLowerCase());
  if (admins.length === 0) return false;
  const user = await runAsSystem("check whether a run owner is an admin", () =>
    prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, emailVerified: true, isolated: true },
    }),
  );
  if (user?.isolated) return false;
  return Boolean(user?.emailVerified && admins.includes(user.email.toLowerCase()));
}

/**
 * The stored company tools; until an admin picks a default computer access level,
 * RAKAZO_COMPUTER_ACCESS_DEFAULT sets it, else everyone gets "tools".
 */
export function companyToolsWithDefaults(
  stored: unknown,
  env: NodeJS.ProcessEnv = process.env,
): CompanyTools {
  const tools = companyToolsFrom(stored);
  const chosen = ComputerAccessSchema.safeParse(
    (stored as { defaultComputerAccess?: unknown } | null | undefined)?.defaultComputerAccess,
  );
  if (chosen.success) return tools;
  const deployment = ComputerAccessSchema.safeParse(env.RAKAZO_COMPUTER_ACCESS_DEFAULT);
  return deployment.success ? { ...tools, defaultComputerAccess: deployment.data } : tools;
}

/** The admin-set model every account runs on when it has none of its own, with its key. */
export function companyModel(): LiveCompanyModel | null {
  return loadedModel;
}

/** Live company API key for a provider (either the primary company model or an additional provider). */
export function companyProviderKey(provider: string | null | undefined): string | undefined {
  if (!provider) return undefined;
  const canonical = canonicalPiProviderId(provider);
  if (loadedModel && canonicalPiProviderId(loadedModel.provider) === canonical) {
    return loadedModel.key;
  }
  return loadedProviderKeys.get(canonical);
}

/** Canonical provider ids currently backed by a company API key (primary + additional). */
export function companyProviderIds(): string[] {
  const ids = new Set<string>();
  if (loadedModel) ids.add(canonicalPiProviderId(loadedModel.provider));
  for (const provider of loadedProviderKeys.keys()) ids.add(provider);
  return [...ids];
}

/** How hard every bot thinks while members cannot choose models; null is the model's default. */
export function companyThinkingLevel(): ThinkingLevel | null {
  return loadedThinkingLevel;
}

/**
 * The model an admin chose for bots started from this Evolve assistant. It runs on a company
 * provider key, so it is ignored while no company key exists for its provider.
 */
export function companyAssistantModel(
  assistantId: string | null | undefined,
): CompanyAssistantModel | null {
  if (!assistantId) return null;
  const chosen = companyTools().assistantModels?.[assistantId];
  return chosen && companyProviderKey(chosen.provider) ? chosen : null;
}

/** Company-defined SKILL.md definitions managed in Company Admin. */
export function companySkills(): readonly CompanySkill[] {
  return companyTools().companySkills ?? [];
}

/** Per-default-agent runtime settings (standing rules, skills, tuning, tool overrides). */
export function companyAssistantConfig(
  assistantId: string | null | undefined,
): CompanyAssistantConfig | null {
  if (!assistantId) return null;
  return companyTools().assistantConfigs?.[assistantId] ?? null;
}

/** Test seam: what a process would have read from deployment settings. */
export function setCompanyPolicy(policy: {
  features?: CompanyFeatures | null;
  model?: LiveCompanyModel | null;
  providerKeys?: Readonly<Record<string, string>> | null;
  tools?: CompanyTools | null;
  thinkingLevel?: ThinkingLevel | null;
  staffLimits?: StaffLimits | null;
}): void {
  if (policy.staffLimits !== undefined) loadedStaffLimits = policy.staffLimits;
  if (policy.thinkingLevel !== undefined) loadedThinkingLevel = policy.thinkingLevel;
  if (policy.tools !== undefined) loadedTools = policy.tools;
  if (policy.features !== undefined) loadedFeatures = policy.features;
  if (policy.model !== undefined) loadedModel = policy.model;
  if (policy.providerKeys !== undefined) {
    loadedProviderKeys = new Map(
      Object.entries(policy.providerKeys ?? {}).map(([provider, key]) => [
        canonicalPiProviderId(provider),
        key,
      ]),
    );
  }
}

export async function refreshCompanyPolicy(
  prisma: PrismaClient,
  secrets: Pick<SecretStore, "load">,
): Promise<void> {
  const row = await runAsSystem("read the company policy", () =>
    prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: {
        companyFeatures: true,
        companyTools: true,
        defaultModelProvider: true,
        defaultModelId: true,
        deploymentModelCredentialCipher: true,
        companyProviderKeys: true,
        companyThinkingLevel: true,
        staffLimits: true,
      },
    }),
  );
  loadedStaffLimits = staffLimitsFrom(row?.staffLimits);
  loadedFeatures = companyFeaturesFrom(row?.companyFeatures);
  loadedThinkingLevel = ThinkingLevelSchema.safeParse(row?.companyThinkingLevel).data ?? null;
  loadedTools = companyToolsWithDefaults(row?.companyTools);
  const storedExtra = storedCompanyProviderKeysFrom(row?.companyProviderKeys);
  const nextExtra = new Map<string, string>();
  for (const [provider, entry] of Object.entries(storedExtra)) {
    try {
      const key = await secrets.load(entry.ciphertext, companyProviderSecretRecord(provider));
      nextExtra.set(provider, key);
    } catch (error) {
      const previous = loadedProviderKeys.get(provider);
      if (previous) nextExtra.set(provider, previous);
      getLogger().error("company provider key could not be read", { provider, error });
    }
  }
  loadedProviderKeys = nextExtra;
  if (!row?.defaultModelProvider || !row.defaultModelId || !row.deploymentModelCredentialCipher) {
    loadedModel = null;
    return;
  }
  try {
    const key = await secrets.load(
      row.deploymentModelCredentialCipher,
      COMPANY_MODEL_SECRET_RECORD,
    );
    loadedModel = { provider: row.defaultModelProvider, model: row.defaultModelId, key };
  } catch (error) {
    // Keep the last key that worked: a store that cannot be read now is not a removed key.
    getLogger().error("company model key could not be read", error);
  }
}

/** Loads the policy now and keeps it fresh; returns the stop function. */
export async function watchCompanyPolicy(
  prisma: PrismaClient,
  secrets: Pick<SecretStore, "load">,
): Promise<() => void> {
  await refreshCompanyPolicy(prisma, secrets).catch((error) =>
    getLogger().error("company policy could not be read", error),
  );
  const timer = setInterval(() => {
    void refreshCompanyPolicy(prisma, secrets).catch((error) =>
      getLogger().error("company policy could not be read", error),
    );
  }, REFRESH_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}

/** The deployment key a run may use: the company model's, else the one from the environment. */
export function liveDeploymentModelKey(environmentKey: string | undefined): string | undefined {
  return loadedModel?.key ?? environmentKey;
}

export function liveDeploymentModelConfigured(environmentConfigured: boolean | undefined): boolean {
  return Boolean(loadedModel) || Boolean(environmentConfigured);
}
