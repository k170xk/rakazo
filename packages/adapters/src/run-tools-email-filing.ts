import { companyFeatureOpenForRun } from "./company-policy.js";
import { isOwnersPrivateChat } from "./connection-context.js";
import type {
  CandidateMessage,
  FolderNode,
  StoredFilingItem,
  StoredFilingTarget,
} from "./email-filing.js";
import {
  addFilingMemory,
  candidateFrom,
  companyEmailFilingPolicy,
  confidenceCap,
  conversationFolderMap,
  createFilingBatch,
  describeSender,
  evidenceFor,
  fileableFolders,
  filingIncludesSentItems,
  filingMemoryText,
  filingThreshold,
  folderForJob,
  jobKeyOf,
  learnRule,
  listMailFolders,
  loadFilingProfile,
  pendingFilingMessageIds,
  projectFolderName,
  resolveEvolveJob,
  textJobReferences,
  updateFilingProfile,
  wellKnownFolderIds,
} from "./email-filing.js";
import type { MicrosoftConnector } from "./microsoft-connector.js";
import type { MailGraph, MailMessage } from "./microsoft-mail.js";
import { mailId, OUTLOOK_PROVIDER, PRIVATE, UNTRUSTED } from "./microsoft-mail.js";
import { MAILBOX_CONCURRENCY, mapLimited } from "./microsoft-mail-triage.js";
import { TOOL_RESULT_TEXT_LIMIT } from "./pi-runtime-limits.js";
import type { RunContext } from "./run-context.js";
import { publishMessage } from "./run-messages.js";
import type { ToolCall, ToolHandlers } from "./run-tool-gate.js";
import { personEmail } from "./run-tools-evolve-plugins.js";

export const FILING_CANDIDATES_TOOL = "outlook_filing_candidates";
export const PROPOSE_FILING_TOOL = "outlook_propose_filing";
export const REMEMBER_FILING_TOOL = "outlook_filing_remember";
export const FILING_TOOL_NAMES: ReadonlySet<string> = new Set([
  FILING_CANDIDATES_TOOL,
  PROPOSE_FILING_TOOL,
  REMEMBER_FILING_TOOL,
]);

const UNAVAILABLE = "Filing Outlook email is not available here.";
const MESSAGE_FIELDS =
  "id,subject,from,receivedDateTime,sentDateTime,hasAttachments,isRead,flag,bodyPreview,conversationId,parentFolderId,webLink";
const EXPAND_ATTACHMENTS = encodeURIComponent("attachments($select=name,isInline)");
const DAYS_DEFAULT = 7;
const DAYS_MAX = 30;
const PREVIEW = 240;
const CANDIDATE_PREVIEW = 140;
const HOUR_MS = 3_600_000;
/** Keep candidate tool payloads strictly under TOOL_RESULT_TEXT_LIMIT so they are never clipped. */
const CANDIDATES_RESULT_BUDGET = TOOL_RESULT_TEXT_LIMIT - 800;

/** Flagged messages stay in place until unflagged or marked complete. */
export function isFlaggedMail(message: Pick<MailMessage, "flag">): boolean {
  return message.flag?.flagStatus === "flagged";
}

/** True when the email is at least `minAgeHours` old (or no minimum age is set). */
export function isOldEnoughToFile(
  message: Pick<MailMessage, "receivedDateTime" | "sentDateTime">,
  source: "inbox" | "sentitems",
  minAgeHours: number,
  nowMs = Date.now(),
): boolean {
  if (minAgeHours <= 0) return true;
  const stamp = source === "inbox" ? message.receivedDateTime : message.sentDateTime;
  if (!stamp) return true;
  const ms = Date.parse(stamp);
  if (!Number.isFinite(ms)) return true;
  return nowMs - ms >= minAgeHours * HOUR_MS;
}

/** Start-of-day UTC epoch ms for a YYYY-MM-DD cutoff, or null when unset/invalid. */
export function startDateMs(onlyFromDate: string | null): number | null {
  if (!onlyFromDate) return null;
  const ms = Date.parse(`${onlyFromDate}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

/** True when the email was received/sent on or after `onlyFromDate` (or no start date is set). */
export function isOnOrAfterStartDate(
  message: Pick<MailMessage, "receivedDateTime" | "sentDateTime">,
  source: "inbox" | "sentitems",
  onlyFromDate: string | null,
): boolean {
  const cutoff = startDateMs(onlyFromDate);
  if (cutoff === null) return true;
  const stamp = source === "inbox" ? message.receivedDateTime : message.sentDateTime;
  if (!stamp) return true;
  const ms = Date.parse(stamp);
  if (!Number.isFinite(ms)) return true;
  return ms >= cutoff;
}

type Ready = {
  graph: MailGraph;
  owner: { spaceId: string; userId: string };
  policy: ReturnType<typeof companyEmailFilingPolicy>;
  profile: Awaited<ReturnType<typeof loadFilingProfile>>;
};

/** Every check the selection made, made again: the tool, the person's chat, the switch, Outlook. */
async function readyToFile(ctx: RunContext, call: ToolCall): Promise<Ready | { error: string }> {
  const { deps, run, bot, thread } = ctx;
  const owner = { spaceId: run.spaceId, userId: run.userId };
  const outlookConnected = ctx.context.connectedConnections?.some(
    (connection) =>
      connection.connectorId === "microsoft" && connection.externalId === OUTLOOK_PROVIDER,
  );
  if (
    !ctx.tools.offered.some((tool) => tool.name === call.name) ||
    !outlookConnected ||
    !isOwnersPrivateChat({ run, bot, thread, peerBotUserId: ctx.source?.peerBotUserId }) ||
    !(await companyFeatureOpenForRun(deps.prisma, "outlookFiling", run.userId))
  ) {
    return { error: UNAVAILABLE };
  }
  const profile = await loadFilingProfile(deps.prisma, owner);
  if (!profile.settings.enabled) {
    return {
      error: "Email filing is turned off for this person. They can enable it in Tools & Skills or Settings → Email.",
    };
  }
  const microsoft = deps.connectors?.managed("microsoft") as
    | Pick<MicrosoftConnector, "outlookReader">
    | undefined;
  const graph =
    typeof microsoft?.outlookReader === "function"
      ? await microsoft.outlookReader(owner, ctx.context.signal)
      : null;
  if (!graph) return { error: "Outlook is not connected. Ask the person to reconnect it." };
  ctx.state.privateAppsRead = true;
  return { graph, owner, policy: companyEmailFilingPolicy(), profile };
}

function excludedSender(fromAddress: string | null, excluded: readonly string[]): boolean {
  if (!fromAddress) return false;
  const domain = `@${fromAddress.split("@")[1] ?? ""}`;
  return excluded.includes(fromAddress) || excluded.includes(domain);
}

async function listFolderMail(
  graph: MailGraph,
  folder: "inbox" | "sentitems",
  sinceMs: number,
  beforeMs: number | null,
  minAgeHours: number,
  onlyFromDate: string | null,
  max: number,
  nowMs: number,
): Promise<MailMessage[]> {
  if (beforeMs !== null && sinceMs > beforeMs) return [];
  const since = new Date(sinceMs).toISOString();
  const before = beforeMs !== null ? new Date(beforeMs).toISOString() : null;
  const field = folder === "inbox" ? "receivedDateTime" : "sentDateTime";
  const path = (readOnly: boolean, withBefore: boolean, expand: boolean) => {
    const window =
      withBefore && before ? `${field} ge ${since} and ${field} le ${before}` : `${field} ge ${since}`;
    const filter = readOnly ? `isRead eq true and ${window}` : window;
    return `/me/mailFolders/${folder}/messages?$top=${max}&$filter=${encodeURIComponent(filter)}&$orderby=${encodeURIComponent(`${field} desc`)}&$select=${MESSAGE_FIELDS}${expand ? `&$expand=${EXPAND_ATTACHMENTS}` : ""}`;
  };
  const listed = await graph
    .json<{ value?: MailMessage[] }>(path(true, true, true))
    .catch(() => graph.json<{ value?: MailMessage[] }>(path(true, true, false)))
    .catch(() => graph.json<{ value?: MailMessage[] }>(path(true, false, false)))
    .catch(() => graph.json<{ value?: MailMessage[] }>(path(false, false, false)));
  return (listed.value ?? []).filter(
    (message) =>
      message.isRead === true &&
      !isFlaggedMail(message) &&
      isOldEnoughToFile(message, folder, minAgeHours, nowMs) &&
      isOnOrAfterStartDate(message, folder, onlyFromDate),
  );
}

const pathOf = (folders: readonly FolderNode[], id: string) =>
  folders.find((folder) => folder.id === id)?.path ?? "";

function folderRef(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 400) : undefined;
}

const normalizeFolderPath = (value: string) =>
  value
    .toLowerCase()
    .split(/\s*[›>/\\]\s*/)
    .filter(Boolean)
    .join(" › ");

/** Resolve either a Graph folder_id or a folder path from outlook_filing_candidates. */
export function resolveTargetFolder(
  targets: readonly FolderNode[],
  ref: string | undefined,
): FolderNode | undefined {
  if (!ref) return undefined;
  const trimmed = ref.trim();
  if (!trimmed) return undefined;
  const byId = targets.find((folder) => folder.id === trimmed);
  if (byId) return byId;
  const lower = trimmed.toLowerCase();
  const byPath = targets.find((folder) => folder.path.toLowerCase() === lower);
  if (byPath) return byPath;
  const normalized = normalizeFolderPath(trimmed);
  return targets.find((folder) => normalizeFolderPath(folder.path) === normalized);
}

const QUERY_WORDS = /[a-z0-9]{2,}/gi;
const MATCH_WORDS = /[a-z]{4,}|\d{3,}/gi;

function matchesAllWords(haystack: string, query: string): boolean {
  const words = query.toLowerCase().match(QUERY_WORDS);
  if (!words || words.length === 0) return true;
  const lower = haystack.toLowerCase();
  return words.every((word) => lower.includes(word));
}

function rankFoldersForCandidates(
  targets: readonly FolderNode[],
  priorityFolderIds: ReadonlySet<string>,
  candidateWordSet: ReadonlySet<string>,
  folderQuery: string | undefined,
): { priority: FolderNode[]; rest: FolderNode[] } {
  const priority: FolderNode[] = [];
  const scored: Array<{ folder: FolderNode; score: number; depth: number }> = [];
  for (const folder of targets) {
    const queryHit = folderQuery ? matchesAllWords(folder.path, folderQuery) : false;
    if (priorityFolderIds.has(folder.id) || queryHit) {
      priority.push(folder);
      continue;
    }
    if (folderQuery) continue;
    const words = folder.path.toLowerCase().match(MATCH_WORDS) ?? [];
    let overlap = 0;
    for (const word of words) {
      if (candidateWordSet.has(word)) overlap += 1;
    }
    const depth = folder.path.split(" › ").length;
    scored.push({ folder, score: overlap, depth });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score || a.depth - b.depth || a.folder.path.localeCompare(b.folder.path),
  );
  return { priority, rest: scored.map((entry) => entry.folder) };
}

export const emailFilingTools: ToolHandlers = {
  /** Reads only: mail still in Inbox (and Sent Items when allowed), the folders and the evidence. */
  async outlook_filing_candidates(ctx, call) {
    const ready = await readyToFile(ctx, call);
    if ("error" in ready) return call.finish(ready);
    const { graph, owner, policy, profile } = ready;
    const { settings } = profile;
    const requestedDays = Math.min(
      Math.max(Math.floor(Number(call.args.days) || DAYS_DEFAULT), 1),
      DAYS_MAX,
    );
    const minWindowDays = Math.ceil((settings.minAgeHours + 24) / 24);
    const days = Math.min(Math.max(requestedDays, minWindowDays), DAYS_MAX);
    const max = Math.min(
      Math.max(Math.floor(Number(call.args.max_messages) || policy.maxPerBatch), 1),
      policy.maxPerBatch,
    );
    const includeSent =
      filingIncludesSentItems(policy, settings) &&
      (policy.sentItems === "on" || call.args.include_sent !== false);
    const query =
      typeof call.args.query === "string" && call.args.query.trim()
        ? call.args.query.trim().slice(0, 120)
        : undefined;
    const folderQuery =
      typeof call.args.folder_query === "string" && call.args.folder_query.trim()
        ? call.args.folder_query.trim().slice(0, 120)
        : undefined;
    const nowMs = Date.now();
    const lookbackSinceMs = nowMs - days * 86_400_000;
    const cutoffMs = startDateMs(settings.onlyFromDate);
    const sinceMs = cutoffMs !== null ? Math.max(lookbackSinceMs, cutoffMs) : lookbackSinceMs;
    const beforeMs = settings.minAgeHours > 0 ? nowMs - settings.minAgeHours * HOUR_MS : null;

    const [folders, known, inbox, sent, pending] = await Promise.all([
      listMailFolders(graph),
      wellKnownFolderIds(graph),
      listFolderMail(
        graph,
        "inbox",
        sinceMs,
        beforeMs,
        settings.minAgeHours,
        settings.onlyFromDate,
        max,
        nowMs,
      ),
      includeSent
        ? listFolderMail(
            graph,
            "sentitems",
            sinceMs,
            beforeMs,
            settings.minAgeHours,
            settings.onlyFromDate,
            max,
            nowMs,
          )
        : Promise.resolve([]),
      pendingFilingMessageIds(ctx.deps.prisma, owner),
    ]);
    const targets = fileableFolders(folders, known, settings);
    const messages = [
      ...inbox.map((message) => ({ message, source: "inbox" as const })),
      ...sent.map((message) => ({ message, source: "sentitems" as const })),
    ]
      .filter(({ message }) => !pending.has(message.id))
      .filter(
        ({ message }) =>
          !excludedSender(
            message.from?.emailAddress?.address?.toLowerCase() ?? null,
            settings.excludedSenders,
          ),
      )
      .filter(({ message }) => {
        if (!query) return true;
        const haystack = [
          message.subject ?? "",
          describeSender(message),
          message.bodyPreview ?? "",
        ].join(" ");
        return matchesAllWords(haystack, query);
      })
      .slice(0, max);
    const skip = new Set(
      [
        known.inbox,
        known.sentitems,
        known.drafts,
        known.deleteditems,
        known.junkemail,
        known.outbox,
      ].filter((id): id is string => Boolean(id)),
    );
    const conversations = await conversationFolderMap(
      graph,
      messages.flatMap(({ message }) => (message.conversationId ? [message.conversationId] : [])),
      skip,
    );
    const parentPath =
      settings.parentFolderPath ??
      `${pathOf(folders, known.inbox ?? "") || "Inbox"} › ${policy.defaultParentFolder}`;

    const foldered = new Set(
      targets.flatMap((folder) => (folder.job ? [folder.job.key, folder.job.parent] : [])),
    );
    const allCandidates = messages.map(({ message, source }) => {
      const candidate = candidateFrom(message);
      const evidence = evidenceFor(candidate, targets, profile.rules, conversations);
      const unmatched = textJobReferences(candidate.text).filter(
        (job) => !foldered.has(job.key) && !foldered.has(job.parent),
      );
      const attachments = (message.attachments ?? [])
        .filter((file) => !file.isInline)
        .map((file) => file.name)
        .slice(0, 6);
      const compactEvidence = evidence.map((entry) => ({
        folder: pathOf(targets, entry.folderId),
        kind: entry.kind,
        detail: entry.detail,
      }));
      const preview = (message.bodyPreview ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, CANDIDATE_PREVIEW);
      return {
        evidenceFolderIds: evidence.map((entry) => entry.folderId),
        item: {
          message_id: message.id,
          source,
          subject: (message.subject || "(no subject)").slice(0, 160),
          from: describeSender(message),
          received: message.receivedDateTime ?? message.sentDateTime,
          ...(preview ? { preview } : {}),
          ...(attachments.length ? { attachments } : {}),
          ...(compactEvidence.length ? { evidence: compactEvidence } : {}),
          ...(unmatched.length
            ? { job_references_without_folder: unmatched.map((job) => job.key) }
            : {}),
        },
      };
    });

    const filterSummary = `read, unflagged emails${settings.onlyFromDate ? ` from ${settings.onlyFromDate} onward` : ""}${settings.minAgeHours > 0 ? ` at least ${settings.minAgeHours} hours old` : ""}${query ? ` matching "${query}"` : ""}`;
    const note =
      allCandidates.length === 0
        ? `No eligible emails found right now. Filing checks ${filterSummary}; unread, flagged, earlier, and newer mail is left in the inbox. Explain this plainly to the person (they can adjust the start date or minimum age in Tools & Skills → Email filing or Settings → Email if they want other emails included). ${PRIVATE}`
        : `Follow memories and rules before you choose a folder. When the person corrects a choice or states a preference, call ${REMEMBER_FILING_TOOL} with their instruction; when it is mail from one sender or domain into one folder, also pass sender or domain and that folder path so it becomes a rule. These are ${filterSummary}; unread, flagged, earlier, and newer mail is left in the inbox. Decide a folder for each candidate, then call ${PROPOSE_FILING_TOOL} once with all of them (pass the exact folder path from folders in folder; include unsure emails with no folder). If you need a folder not listed, call ${FILING_CANDIDATES_TOOL} with folder_query. For a job reference with no folder${policy.allowFolderCreation ? ", give evolve_job with the job number so a project folder can be created from Evolve" : ", leave it without a folder"}. Confidence is 0-100 and honest: high only when evidence supports it; the server lowers confidence that its evidence does not support. Nothing is moved: the person files from the card. ${PRIVATE} ${UNTRUSTED}`;

    const memories = profile.memories.map((memory) => ({ id: memory.id, instruction: memory.text }));
    const rules = profile.rules.map((rule) => ({
      id: rule.id,
      kind: rule.kind,
      label: rule.label,
      folder: rule.folderPath,
    }));
    const newProjectFolders = policy.allowFolderCreation
      ? `allowed, created under ${parentPath}`
      : "not allowed by the company";
    const threshold = filingThreshold(policy, settings);

    // Pack candidates first (never clipped by large folder trees), reserving room for folders.
    const ruleFolderIds = new Set(profile.rules.map((rule) => rule.folderId));
    const shownCandidates: Array<(typeof allCandidates)[number]["item"]> = [];
    const shownEvidenceFolderIds = new Set<string>(ruleFolderIds);
    const candidateWords = new Set<string>();

    const buildPayload = (
      candidatesList: typeof shownCandidates,
      foldersList: string[],
      moreCandidates: number,
      foldersOmitted: number,
    ) => ({
      candidates: candidatesList,
      ...(moreCandidates > 0 ? { more_candidates: moreCandidates } : {}),
      folders: foldersList,
      folders_total: targets.length,
      ...(foldersOmitted > 0 ? { folders_omitted: foldersOmitted } : {}),
      threshold,
      min_age_hours: settings.minAgeHours,
      only_from_date: settings.onlyFromDate,
      new_project_folders: newProjectFolders,
      ...(memories.length ? { memories } : {}),
      ...(rules.length ? { rules } : {}),
      note,
    });

    const folderReserve = targets.length > 0 ? Math.min(2_600, targets.length * 48 + 400) : 0;
    const candidateBudget = Math.max(3_000, CANDIDATES_RESULT_BUDGET - folderReserve);
    for (const entry of allCandidates) {
      const next = [...shownCandidates, entry.item];
      const probe = buildPayload(next, [], allCandidates.length - next.length, targets.length);
      if (shownCandidates.length > 0 && JSON.stringify(probe).length > candidateBudget) break;
      shownCandidates.push(entry.item);
      for (const id of entry.evidenceFolderIds) shownEvidenceFolderIds.add(id);
      const words = `${entry.item.subject} ${entry.item.from} ${entry.item.preview ?? ""}`
        .toLowerCase()
        .match(MATCH_WORDS);
      if (words) {
        for (const word of words) candidateWords.add(word);
      }
    }
    const moreCandidates = allCandidates.length - shownCandidates.length;

    const { priority, rest } = rankFoldersForCandidates(
      targets,
      shownEvidenceFolderIds,
      candidateWords,
      folderQuery,
    );
    const shownFolders: string[] = [];
    for (const folder of [...priority, ...rest]) {
      const nextFolders = [...shownFolders, folder.path];
      const probe = buildPayload(
        shownCandidates,
        nextFolders,
        moreCandidates,
        targets.length - nextFolders.length,
      );
      if (JSON.stringify(probe).length > CANDIDATES_RESULT_BUDGET) {
        // Still try shorter paths if we haven't filled priority folders yet
        if (shownFolders.length >= priority.length) break;
        continue;
      }
      shownFolders.push(folder.path);
    }

    const result = buildPayload(
      shownCandidates,
      shownFolders,
      moreCandidates,
      targets.length - shownFolders.length,
    );
    return call.finish(result);
  },

  /** Writes only the person's own card; their press of File is what moves mail. */
  async outlook_propose_filing(ctx, call) {
    const ready = await readyToFile(ctx, call);
    if ("error" in ready) return call.finish(ready);
    const { graph, owner, policy, profile } = ready;
    const { settings } = profile;
    const raw = Array.isArray(call.args.items) ? call.args.items : [];
    if (raw.length === 0) return call.finish({ error: "Give at least one email in items." });

    type Wanted = {
      messageId: string;
      folderRef?: string;
      evolveJob?: string;
      confidence: number;
      reason: string;
    };
    const wanted: Wanted[] = [];
    const seen = new Set<string>();
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      let messageId: string | undefined;
      try {
        messageId = mailId(item.message_id, "message_id");
      } catch {
        continue;
      }
      if (!messageId || seen.has(messageId)) continue;
      seen.add(messageId);
      const targetFolderRef = folderRef(item.folder) ?? folderRef(item.folder_id);
      const evolveJob =
        typeof item.evolve_job === "string" && item.evolve_job.trim()
          ? item.evolve_job.trim().slice(0, 40)
          : undefined;
      const confidence = Math.round(Math.min(Math.max(Number(item.confidence) || 0, 0), 100));
      const reason = String(item.reason ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300);
      wanted.push({ messageId, folderRef: targetFolderRef, evolveJob, confidence, reason });
    }
    const limited = wanted.slice(0, policy.maxPerBatch);
    if (limited.length === 0) return call.finish({ error: "None of the items had a message_id." });

    const [folders, known, pending] = await Promise.all([
      listMailFolders(graph),
      wellKnownFolderIds(graph),
      pendingFilingMessageIds(ctx.deps.prisma, owner),
    ]);
    const targets = fileableFolders(folders, known, settings);
    const sources = new Map<string, "inbox" | "sentitems">();
    if (known.inbox) sources.set(known.inbox, "inbox");
    if (known.sentitems && filingIncludesSentItems(policy, settings)) {
      sources.set(known.sentitems, "sentitems");
    }
    const parentId = settings.parentFolderId ?? null;
    const parentPath =
      settings.parentFolderPath ??
      `${pathOf(folders, known.inbox ?? "") || "Inbox"} › ${policy.defaultParentFolder}`;

    const fetched = await mapLimited(limited, MAILBOX_CONCURRENCY, (want) =>
      graph
        .json<MailMessage>(
          `/me/messages/${encodeURIComponent(want.messageId)}?$select=${MESSAGE_FIELDS}&$expand=${EXPAND_ATTACHMENTS}`,
        )
        .catch(() => null),
    );
    const nowMs = Date.now();
    const dropped: Array<{ message_id: string; why: string }> = [];
    const found: Array<{ want: Wanted; message: MailMessage; source: "inbox" | "sentitems" }> = [];
    limited.forEach((want, index) => {
      const message = fetched[index];
      const source = message?.parentFolderId ? sources.get(message.parentFolderId) : undefined;
      if (!message) dropped.push({ message_id: want.messageId, why: "not found in the mailbox" });
      else if (!source)
        dropped.push({ message_id: want.messageId, why: "no longer in a folder filing reads" });
      else if (message.isRead !== true)
        dropped.push({ message_id: want.messageId, why: "still unread" });
      else if (isFlaggedMail(message))
        dropped.push({ message_id: want.messageId, why: "flagged for action" });
      else if (!isOnOrAfterStartDate(message, source, settings.onlyFromDate))
        dropped.push({
          message_id: want.messageId,
          why: `before ${settings.onlyFromDate}`,
        });
      else if (!isOldEnoughToFile(message, source, settings.minAgeHours, nowMs))
        dropped.push({
          message_id: want.messageId,
          why: `newer than ${settings.minAgeHours} hours`,
        });
      else if (pending.has(message.id))
        dropped.push({ message_id: want.messageId, why: "already waiting on another card" });
      else found.push({ want, message, source });
    });
    if (found.length === 0)
      return call.finish({ error: "None of these emails can be filed.", dropped });

    const skip = new Set(
      [
        known.inbox,
        known.sentitems,
        known.drafts,
        known.deleteditems,
        known.junkemail,
        known.outbox,
      ].filter((id): id is string => Boolean(id)),
    );
    const conversations = await conversationFolderMap(
      graph,
      found.flatMap(({ message }) => (message.conversationId ? [message.conversationId] : [])),
      skip,
    );

    const email = ctx.deps.evolvePlugins ? await personEmail(ctx) : null;
    const projects = new Map<string, Awaited<ReturnType<typeof resolveEvolveJob>>>();
    const resolveProject = async (job: string) => {
      const key = jobKeyOf(job)?.key ?? job;
      if (!projects.has(key)) {
        projects.set(
          key,
          ctx.deps.evolvePlugins && email
            ? await resolveEvolveJob(ctx.deps.evolvePlugins, email, job, {
                signal: ctx.context.signal,
              }).catch(() => null)
            : null,
        );
      }
      return projects.get(key) ?? null;
    };

    const items: StoredFilingItem[] = [];
    let index = 0;
    for (const { want, message, source } of found) {
      const candidate: CandidateMessage = candidateFrom(message);
      const evidence = evidenceFor(candidate, targets, profile.rules, conversations);
      const notes: string[] = [];
      let target: StoredFilingTarget | null = null;
      let folderForCap: string | null = null;
      let projectCap: number | null = null;
      if (want.folderRef) {
        const folder = resolveTargetFolder(targets, want.folderRef);
        if (folder) {
          target = { kind: "folder", folderId: folder.id, path: folder.path };
          folderForCap = folder.id;
        } else {
          notes.push("The suggested folder cannot be filed into.");
        }
      } else if (want.evolveJob) {
        const job = jobKeyOf(want.evolveJob);
        const existing = job ? folderForJob(targets, job, parentId) : null;
        if (existing) {
          target = { kind: "folder", folderId: existing.id, path: existing.path };
          folderForCap = existing.id;
        } else if (job) {
          const project = await resolveProject(want.evolveJob);
          if (!project) {
            notes.push(`Evolve has no project ${job.key} that you can see.`);
          } else if (!policy.allowFolderCreation) {
            notes.push(
              `No folder exists for ${project.jobNumber}, and new folders are turned off.`,
            );
          } else {
            target = {
              kind: "project",
              jobNumber: project.jobNumber,
              jobKey: project.job.key,
              title: project.title,
              folderName: projectFolderName(project.jobNumber, project.title),
              parentPath,
            };
            const mentioned = textJobReferences(candidate.text).some(
              (reference) => reference.key === project.job.key,
            );
            projectCap = mentioned && project.match === "exact" ? 95 : 80;
            if (project.match === "parent")
              notes.push(`Matched Evolve's parent job ${project.jobNumber}.`);
          }
        }
      }
      const cap = target
        ? target.kind === "project"
          ? (projectCap ?? 80)
          : confidenceCap(evidence, folderForCap)
        : 0;
      const confidence = Math.min(want.confidence, cap);
      const shown = evidence
        .filter((entry) => !folderForCap || entry.folderId === folderForCap)
        .map((entry) => entry.detail)
        .slice(0, 4);
      items.push({
        id: `i${++index}`,
        messageId: message.id,
        conversationId: message.conversationId ?? null,
        sourceFolderId: message.parentFolderId ?? "",
        source,
        subject: message.subject || "(no subject)",
        from: describeSender(message),
        fromAddress: message.from?.emailAddress?.address?.toLowerCase() ?? null,
        receivedAt: message.receivedDateTime ?? message.sentDateTime ?? null,
        hasAttachments: Boolean(message.hasAttachments),
        preview: (message.bodyPreview ?? "").replace(/\s+/g, " ").trim().slice(0, PREVIEW),
        webLink: message.webLink ?? null,
        target,
        confidence,
        reason: want.reason,
        evidence: [...shown, ...notes],
        chosen: false,
        remember: "none",
        status: "proposed",
        error: null,
        filedFolderId: null,
        filedPath: null,
        movedMessageId: null,
        filedAt: null,
      });
    }

    const threshold = filingThreshold(policy, settings);
    const batch = await createFilingBatch(ctx.deps.prisma, owner, {
      threadId: ctx.thread.id,
      botId: ctx.bot.id,
      runId: ctx.run.id,
      content: { items, threshold, allowFolderCreation: policy.allowFolderCreation },
    });
    await publishMessage(ctx.deps, ctx.run, "bot", [{ kind: "email_filing", batchId: batch.id }]);
    const readyCount = items.filter((item) => item.target && item.confidence >= threshold).length;
    return call.finish({
      ok: true,
      batch_id: batch.id,
      ready: readyCount,
      needs_decision: items.length - readyCount,
      ...(dropped.length ? { dropped } : {}),
      note: "The filing card is in the chat. Nothing has moved: the person checks the folders and presses File. Say in one line how many are ready and how many need their decision; do not list the emails again.",
    });
  },

  /** Writes only the person's filing memory. Their press of File is still what moves mail. */
  async outlook_filing_remember(ctx, call) {
    const ready = await readyToFile(ctx, call);
    if ("error" in ready) return call.finish(ready);
    const { graph, owner, profile } = ready;
    const forgetId = typeof call.args.forget_id === "string" ? call.args.forget_id.trim() : "";
    const text = filingMemoryText(typeof call.args.text === "string" ? call.args.text : "");
    const sender =
      typeof call.args.sender === "string" ? call.args.sender.trim().toLowerCase() : "";
    const rawDomain =
      typeof call.args.domain === "string" ? call.args.domain.trim().toLowerCase() : "";
    const domain = rawDomain ? (rawDomain.startsWith("@") ? rawDomain : `@${rawDomain}`) : "";
    const targetFolderRef = folderRef(call.args.folder) ?? folderRef(call.args.folder_id);
    if (!text && !forgetId && !(targetFolderRef && (sender || domain))) {
      return call.finish({
        error:
          "Give text for an instruction, forget_id to remove one, or a sender or domain with folder.",
      });
    }
    if (sender && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender)) {
      return call.finish({ error: "sender must be an email address." });
    }
    if (domain && !/^@[^\s@]+\.[^\s@]+$/.test(domain)) {
      return call.finish({ error: "domain must look like @example.com." });
    }

    let folder: { id: string; path: string } | null = null;
    if (targetFolderRef && (sender || domain)) {
      const [folders, known] = await Promise.all([
        listMailFolders(graph),
        wellKnownFolderIds(graph),
      ]);
      const found = resolveTargetFolder(
        fileableFolders(folders, known, profile.settings),
        targetFolderRef,
      );
      if (!found) {
        return call.finish({
          error:
            "That folder is not one filing can use. Take the exact folder path from outlook_filing_candidates.",
        });
      }
      folder = found;
    }

    const saved = await updateFilingProfile(ctx.deps.prisma, owner, (current) => {
      let rules = forgetId ? current.rules.filter((rule) => rule.id !== forgetId) : current.rules;
      if (folder && (sender || domain)) {
        rules = learnRule(
          rules,
          { fromAddress: sender || `someone${domain}`, conversationId: null, subject: text ?? "" },
          sender ? "sender" : "domain",
          folder,
        );
      }
      const forgotten = forgetId
        ? current.memories.filter((memory) => memory.id !== forgetId)
        : current.memories;
      return {
        ...current,
        rules,
        memories: text ? addFilingMemory(forgotten, text) : forgotten,
      };
    });
    return call.finish({
      ok: true,
      memories: saved.memories.map((memory) => ({ id: memory.id, instruction: memory.text })),
      rules: saved.rules.map((rule) => ({
        id: rule.id,
        kind: rule.kind,
        label: rule.label,
        folder: rule.folderPath,
      })),
      note: `Saved. The next filing reads this. Nothing was moved. If the person wants the open card updated, call ${PROPOSE_FILING_TOOL} again for the emails they still want filed.`,
    });
  },
};
