import type { AiConsentStatus, AiDataUse, AiRecipient, SettingsScope } from "@rakazo/contracts";
import { AI_CONSENT_REQUIRED, SettingsScopeSchema } from "@rakazo/contracts";

/** A foreground check failed before the requested mutation was dispatched. */
export class AiConsentBlocked extends Error {
  constructor(message = AI_CONSENT_REQUIRED, cause?: unknown) {
    super(message);
    // Keeps an unreachable server recognizable behind the consent check.
    if (cause !== undefined) {
      Object.defineProperty(this, "cause", { value: cause, writable: true, configurable: true });
    }
  }
}

const pendingAiConsent = new Map<string, Promise<void>>();
/** Closed disclosures, so a later action in this page does not ask again. */
const declinedAiConsent = new Set<string>();
const DECLINED_AI_CONSENT_KEY = "rakazo.aiConsent.declined";

function declineStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

function readStoredDeclines(): Set<string> {
  const storage = declineStorage();
  if (!storage) return new Set();
  try {
    const parsed = JSON.parse(storage.getItem(DECLINED_AI_CONSENT_KEY) ?? "[]") as unknown;
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

function writeStoredDeclines(keys: Set<string>) {
  const storage = declineStorage();
  if (!storage) return;
  try {
    if (keys.size === 0) storage.removeItem(DECLINED_AI_CONSENT_KEY);
    else storage.setItem(DECLINED_AI_CONSENT_KEY, JSON.stringify([...keys]));
  } catch {
    // Private mode can reject storage; the in-memory set still covers this page.
  }
}

function aiConsentDecisionKey(
  coalesceKey: string | undefined,
  status: { scope: string; version: string },
  recipientKey: string,
) {
  return [coalesceKey ?? "", status.scope, status.version, recipientKey].join("\u0000");
}

function declineRemembered(key: string) {
  return declinedAiConsent.has(key) || readStoredDeclines().has(key);
}

function rememberDecline(key: string) {
  declinedAiConsent.add(key);
  const stored = readStoredDeclines();
  stored.add(key);
  writeStoredDeclines(stored);
}

function forgetDecline(key: string) {
  if (!declinedAiConsent.delete(key) && !readStoredDeclines().has(key)) return;
  declinedAiConsent.delete(key);
  const stored = readStoredDeclines();
  stored.delete(key);
  writeStoredDeclines(stored);
}

/** Clears remembered closes. Tests only. */
export function resetAiDataConsentForTest() {
  pendingAiConsent.clear();
  declinedAiConsent.clear();
  try {
    declineStorage()?.removeItem(DECLINED_AI_CONSENT_KEY);
  } catch {
    // Storage can be unavailable in private mode.
  }
}

/** Only user actions that can start AI processing need a foreground disclosure. */
export function aiDataUsesForProcedure(procedure: string, input?: unknown): AiDataUse[] {
  const path = procedure.replaceAll(".", "/");
  if (
    path === "routines/update" &&
    input &&
    typeof input === "object" &&
    "active" in input &&
    input.active === false
  )
    return [];
  if (
    [
      "threads/send",
      "threads/sendWithRoutines",
      "artifacts/create",
      "threads/followUp",
      "threads/react",
      "threads/answer",
      "routines/create",
      "routines/update",
      "routines/testRun",
    ].includes(path)
  )
    return ["model", "memory"];
  if (["voice/prepare", "voice/speak", "voice/transcribe"].includes(path)) return ["voice"];
  return [];
}

export function aiDataSharingPlaceholder(status: AiConsentStatus | null, loadFailed: boolean) {
  if (!status) return loadFailed ? "failed" : "loading";
  return status.recipients.length === 0 ? "empty" : null;
}

export function groupAiRecipients(recipients: AiRecipient[]) {
  return (["model", "voice", "memory"] as const)
    .map((use) => ({ use, recipients: recipients.filter((recipient) => recipient.use === use) }))
    .filter((group) => group.recipients.length > 0);
}

export function aiPrivacyLinks(recipients: AiRecipient[]) {
  const links = new Map<string, { name: string; url: string }>();
  for (const recipient of recipients) {
    if (!recipient.privacyUrl) continue;
    const key = JSON.stringify([recipient.name, recipient.privacyUrl]);
    links.set(key, { name: recipient.name, url: recipient.privacyUrl });
  }
  return [...links.values()];
}

export async function ensureAiDataConsent(options: {
  uses: AiDataUse[];
  status(): Promise<AiConsentStatus>;
  prompt(recipient: AiRecipient, privacyUrl?: string): Promise<boolean>;
  allow(input: { scope: string; version: string; keys: string[] }): Promise<unknown>;
  /** Separates independent API servers before the account-space scope is applied. */
  coalesceKey?: string;
}) {
  if (options.uses.length === 0) return;
  try {
    const status = await options.status();
    for (const recipient of status.recipients) {
      const key = aiConsentDecisionKey(options.coalesceKey, status, recipient.key);
      if (recipient.allowed) {
        forgetDecline(key);
        continue;
      }
      if (!options.uses.includes(recipient.use)) continue;
      // Closing the disclosure blocks the send without asking again on the next
      // step of work-space and team setup. Account settings can still allow it.
      if (declineRemembered(key)) throw new Error(AI_CONSENT_REQUIRED);
      let pending = pendingAiConsent.get(key);
      if (!pending) {
        pending = (async () => {
          if (!(await options.prompt(recipient, status.privacyUrl))) {
            rememberDecline(key);
            throw new Error(AI_CONSENT_REQUIRED);
          }
          await options.allow({
            scope: status.scope,
            version: status.version,
            keys: [recipient.key],
          });
          forgetDecline(key);
        })().finally(() => {
          if (pendingAiConsent.get(key) === pending) pendingAiConsent.delete(key);
        });
        pendingAiConsent.set(key, pending);
      }
      await pending;
    }
  } catch (error) {
    throw new AiConsentBlocked(error instanceof Error ? error.message : AI_CONSENT_REQUIRED, error);
  }
}

export function aiConsentTarget(input: unknown): {
  botId?: string;
  groupId?: string;
  routineId?: string;
  settingsScope?: SettingsScope;
} {
  if (!input || typeof input !== "object") return {};
  // A request that names a settings copy is asked about that copy's recipients.
  const scope = SettingsScopeSchema.safeParse((input as { scope?: unknown }).scope).data;
  const thread = threadConsentTarget(input);
  return scope ? { ...thread, settingsScope: scope } : thread;
}

function threadConsentTarget(input: object): {
  botId?: string;
  groupId?: string;
  routineId?: string;
} {
  const target = input as { botId?: unknown; groupId?: unknown; routineId?: unknown };
  const routineId = typeof target.routineId === "string" ? target.routineId : undefined;
  if (typeof target.groupId === "string") {
    return routineId ? { groupId: target.groupId, routineId } : { groupId: target.groupId };
  }
  if (typeof target.botId === "string") {
    return routineId ? { botId: target.botId, routineId } : { botId: target.botId };
  }
  return routineId ? { routineId } : {};
}
