import type { AgentRunRequest, ComputerRef, SemanticMemoryProvider } from "@rakazo/adapter-kit";
import {
  DEFAULT_CONTEXT_STRATEGY,
  isModelCredentialRejected,
  runContinueJob,
  SandboxUnavailableError,
  SandboxUnresponsiveError,
} from "@rakazo/adapter-kit";
import type { ComputerAccess, MessageBlock, ModelRoleChoice, RunStatus } from "@rakazo/contracts";
import {
  COMPANY_APP_CONNECTORS,
  canonicalPiProviderId,
  disabledBuiltinToolSet,
  staffMayUseConnectionFor,
} from "@rakazo/contracts";
import {
  assertTransition,
  botMessageAllowsSilence,
  expandSkillReferencesInPrompt,
  formatSkillRunPrompt,
  formatSkillsCatalogInstruction,
  isBackgroundRunTrigger,
  isCallClientNonce,
  isMessagingChannelRun,
  isOwnerStartedRun,
  isTerminal,
  MISSING_MODEL_RUN_ERROR,
  MODEL_ACCESS_REQUIRED_RUN_ERROR,
  messagingChannelId,
  messagingChannelPrivacyBlock,
  messagingDmSurfaceNote,
  nextFence,
  nonOwnerChatPrivacyBlock,
  promptInvokesSkill,
  provenEmail,
  redactSecrets,
  renderBotDirectory,
  userRunError,
  userTurnMessageForRun,
} from "@rakazo/core";
import type { ThreadEvents } from "@rakazo/db";
import {
  availableInSpace,
  effectiveMemoryScope,
  groupHasColleagues,
  isIsolatedUser,
  isPartialReplyClientNonce,
  isTooManyDatabaseConnections,
  loadRunHistoryMessages,
  loadRunTurnCheckpoint,
  parseComputerMode,
  RunHistoryWriteError,
  readRunTimingFields,
  recordUsage,
  settleReleasedTakeoverCards,
  sharedGroupRunFromColleague,
  spaceHasModelAccess,
  teamChatRunFromOwner,
} from "@rakazo/db";
import { enrichLogContext, getLogger } from "@rakazo/logging";
import { sanitizedError } from "@rakazo/logging/monitoring";
import { formatAgentEnvironmentInstruction } from "./agent-environment.js";
import { createApprovedEffectReplayQueue } from "./approval-effect.js";
import { PARTIAL_REPLY_NOTE } from "./automated-messages.js";
import { loadBotMessageContext } from "./bot-messages.js";
import {
  commandCredentialRedactions,
  loadBotCommandEnvironment,
  loadLoginPasswordRedactions,
  loadRunCodeRedactions,
  loadRunLoginRedactions,
} from "./bot-secrets.js";
import { createBrowserProvider } from "./browser-provider-factory.js";
import { partitionTools } from "./builtin-tool-bridge.js";
import { agentConnectionTools, builtinAgentTools } from "./builtin-tools.js";
import {
  CHAT_FILE_SEARCH_INSTRUCTION,
  chatFileSearchKey,
  FIRST_TURN_INDEX_WAIT_MIN_FILES,
  searchableChatFileCount,
  startChatFileIndexing,
  unsearchableReason,
  waitForChatFileIndex,
} from "./chat-file-search.js";
import { cloudAgentsEnabled } from "./cloud-agent-factory.js";
import {
  applyIsolatedFeaturePolicy,
  companyAssistantConfig,
  companyAssistantModel,
  companyFeatures,
  companyFeaturesFor,
  companyModel,
  companyProviderIds,
  companyThinkingLevel,
  companyTools,
  isDeploymentAdmin,
  liveDeploymentModelConfigured,
} from "./company-policy.js";
import { mergeConnectedPlugins, needsLivePluginSync } from "./composio-connector.js";
import {
  computerAccessFor,
  runComputerAccess,
  sharedConversationRun,
  toolRunnersShareHome,
} from "./computer-access.js";
import { diskNoteInstruction, recordComputerDisk } from "./computer-disk.js";
import { scheduleComputerSleep } from "./computer-idle.js";
import type { ComputerExecutionLease } from "./computer-lifecycle.js";
import {
  acquireComputerExecutionLease,
  acquireDedicatedScreenLeaseFence,
  ComputerBusyError,
  provisionComputer,
  releaseComputerExecutionLease,
  renewComputerExecutionLease,
  screenLeaseIdForRun,
} from "./computer-lifecycle.js";
import {
  computerCheckpointResolver,
  isLostPinnedModel,
  PINNED_COMPUTER_MODEL_LOST_RUN_ERROR,
  resolveComputerRunModel,
} from "./computer-model-settings.js";
import { conversationFolder, teamBotWorkspaceDirectory } from "./computer-support.js";
import { checkpointRunComputerWorkspace } from "./computer-workspace.js";
import {
  connectedContext,
  isOwnersPrivateChat,
  loadLivePluginSlugs,
  persistLivePluginConnections,
  selectRunConnections,
  withoutPrivateApps,
} from "./connection-context.js";
import { formatCurrentTimeInstruction } from "./current-time.js";
import { dailyLimitRefusal, dailyRunLimitsFromEnv } from "./daily-run-limits.js";
import { resolveDeploymentModel } from "./deployment-model.js";
import type { StudioDocument } from "./document-versions.js";
import { studioDocumentFiles, studioDocumentForTurn } from "./document-versions.js";
import { loadFilingProfile } from "./email-filing.js";
import { evolveAssistantAccessError } from "./evolve-assistants.js";
import { evolvePersonContext } from "./evolve-person-context.js";
import type { ExecutorDeps } from "./executor-deps.js";
import { runnerHomePath } from "./file-retention.js";
import type { FleetRun } from "./fleet-tools.js";
import { loadBotGroupDirectory, loadGroupContext } from "./group-handoff.js";
import {
  formatCompactedSummary,
  formatRecalledMemory,
  historyWindowSize,
  LEGACY_HISTORY_WINDOW_SIZE,
  MAX_RECALLED_MEMORIES,
  selectCompactedHistory,
} from "./history-compaction.js";
import {
  historySpeaker,
  loadThreadSpeakers,
  neutralizeSpeakerLabels,
  USER_SPEAKER,
} from "./history-speakers.js";
import { createMediaGenerationProvider } from "./media-generation-factory.js";
import { loadAgentMemoryContext } from "./memory-context.js";
import { OUTLOOK_PROVIDER } from "./microsoft-mail.js";
import { sendsOutlookMail } from "./microsoft-mail-send.js";
import { HostedModelCreditsRequiredError } from "./model-credit-observer.js";
import {
  deploymentBackupModels,
  effectiveModelRole,
  resolveMemberMainModel,
  selectConfiguredModel,
} from "./model-roles.js";
import {
  findConnectedModelCredential,
  PINNED_PROVIDER_NOT_CONNECTED,
  pinnedModelCredentialError,
  runModelChoice,
} from "./model-selection.js";
import { modelAcceptsImageInput } from "./model-vision.js";
import { usesNativeShell } from "./native-shell.js";
import { officeProgram } from "./ocsc-tool.js";
import { paymentWalletConnected } from "./payment-wallets.js";
import { isRetiredModelCredentialError } from "./pi-oauth.js";
import { restoreComputerModels } from "./pi-runtime-computer-mode.js";
import { loadPurchaseRedactions } from "./purchase-service.js";
import { loadReplyContext, messageToAgentHistoryText } from "./reply-context.js";
import { backOffRoutineAfterAccountError } from "./routine-backoff.js";
import { lateRoutineRunDueAt, lateRoutineRunInstruction } from "./routine-lateness.js";
import { lazyRunComputer } from "./run-computer.js";
import type {
  RunComputerUseState,
  RunContext,
  RunLeaseState,
  RunningHelper,
  RunState,
  RunToolRunner,
} from "./run-context.js";
import { restoreTurnCheckpointEffects, settleRunningHelpers } from "./run-context.js";
import { APPROVED_EFFECT_REPLAY_ORDER, buildApprovalContinuation } from "./run-effects.js";
import {
  BOT_DIRECTORY_LIMIT,
  DOCUMENTS_APART_INSTRUCTION,
  dockerComputerToolInstruction,
  limitedComputerInstruction,
  persistentComputerInstruction,
  runIdentityInstruction,
  threadContextForRun,
  userTurnInstructions,
  voiceCallInstruction,
} from "./run-instructions.js";
import {
  computerRetryDelay,
  createRunWorkspaceCheckpoint,
  failRunBeforeTurn,
  mayOpenModelStream,
  providerOutageRetryDelay,
  RUN_SETUP_FAILURE_LIMIT,
  renewRunLease,
  requeueComputerRun,
  requeueRunAfterShutdown,
  setupFailureStreak,
  startNextWaitingRun,
  writeComputerRunRequeue,
} from "./run-lifecycle.js";
import { withRunLease } from "./run-messages.js";
import {
  isTerminalModelSetupError,
  modelCreditBillingEnabled,
  resolveConnectedModelKey,
  resolveConnectedRunModel,
  resolvedModelRunFields,
  resolveModelKey,
  resolveRunModel,
  runtimeFallbackModel,
} from "./run-model.js";
import { poolComputerAccess, runInPool } from "./run-pool.js";
import { createReplyState } from "./run-progress.js";
import {
  DELEGATED_EMPTY_NOTICE,
  GROUP_UNADDRESSED_REPLY_GUIDANCE,
  runAllowsSilentEmpty,
  runReplyGuidance,
} from "./run-replies.js";
import {
  notifyRoutineRetryAttemptsExhausted,
  retryRoutineRun,
  wakeRoutine,
} from "./run-routines.js";
import {
  BUILTIN_AGENT_TOOL_NAMES,
  computerAccessRefusal,
  evolvePluginsOffered,
  followUpsOffered,
  offeredFleetTools,
  selectBuiltinToolsForRun,
} from "./run-tool-selection.js";
import { applyTool } from "./run-tools.js";
import { historyMyChatsAllowed } from "./run-tools-memory.js";
import type { UserComputerState } from "./run-tools-user-computer.js";
import { USER_COMPUTER_SHELL_TOOL, userComputerOwner } from "./run-tools-user-computer.js";
import { createRunTrustLoaders } from "./run-trust.js";
import { completeRun, consumeRunEvents, failRun, handoffEndedTurn } from "./run-turn.js";
import {
  claimRunSteering,
  loadCurrentTurnImages,
  missingTurnImagesInstruction,
  RECENT_TURN_IMAGE_TURNS,
  withRecentTurnImages,
} from "./run-turn-images.js";
import { loadAgentScratchpadContext } from "./scratchpad-context.js";
import { inferScript } from "./scripted-runtime.js";
import {
  applyAssistantSkillPolicy,
  formatRequiredSkillsInstruction,
  listAgentSkillRecords,
  resolveAssistantRequiredSkills,
  sharedAgentSkillRecords,
} from "./skill-tools.js";
import { modelAllowed, monthlyBudgetRefusal, personStaffLimits } from "./staff-limits.js";
import {
  filterStrategicInitiativeTools,
  isStrategicInitiativeRun,
} from "./strategic-initiative.js";
import {
  continueRunClaimFence,
  refreshTakeoverContinuePlan,
  takeoverCheckpointOf,
  takeoverContinuePlan,
} from "./takeover-resume.js";
import { TASK_CATALOG_GUIDANCE } from "./task-catalog.js";
import { parsePlaybook } from "./teaching-session.js";
import type { EarlierThreadFile } from "./thread-artifacts.js";
import {
  artifactIdFromAttachmentPath,
  currentTurnFilesInstruction,
  earlierThreadFilesInstruction,
  FILE_NOTES_INSTRUCTION,
  listConversationFiles,
  listCurrentTurnFiles,
  listRecentThreadFiles,
  materializeCurrentTurnFiles,
  materializeRecentThreadFiles,
  recentThreadFilesInstruction,
  selectEarlierThreadFiles,
  threadFileNotes,
  withFileNotes,
} from "./thread-artifacts.js";
import { loadAgentTicketContext } from "./ticket-context.js";
import { appendToolCompletionAudit } from "./tool-completion-audit.js";
import { toolResultFingerprint } from "./tool-loop.js";
import {
  ensureToolRunnerFolder,
  folderFiles,
  TOOL_RUNNER_COMPUTER,
  toolRunnerWorkspace,
} from "./tool-runner.js";
import { restoreTurnCheckpoint } from "./turn-checkpoint.js";
import { createWebProvider } from "./web-provider-factory.js";

/** Same reach as the MCP connector: usable servers assigned to the bot or shared with every bot. */
async function verbatimMcpServersForRun(
  prisma: ExecutorDeps["prisma"],
  scope: { botId: string; spaceId: string; userId: string },
) {
  if (!prisma.mcpServer?.findMany) return undefined;
  const servers = await prisma.mcpServer.findMany({
    where: {
      verbatimResults: true,
      enabled: true,
      ...availableInSpace(scope),
      AND: [{ OR: [{ allBots: true }, { assignments: { some: { botId: scope.botId } } }] }],
    },
    select: { id: true, slug: true },
  });
  if (!servers?.length) return undefined;
  return { ids: servers.map((server) => server.id), slugs: servers.map((server) => server.slug) };
}

/** Owner-only reach a run in a group with colleagues gives up: accounts, money, devices, other bots. */
const COLLEAGUE_BLOCKED_TOOLS: ReadonlySet<string> = new Set([
  "find_my_documents",
  "connect_app",
  "add_mcp_server",
  "request_secret",
  "generate_secret",
  "list_secrets",
  "secret_request",
  "forget_secret",
  "request_purchase",
  "purchase_status",
  "paid_request",
  "user_computer_shell",
  "user_computer_observe",
  "user_computer_act",
  "call_user",
  "cloud_agent_launch",
  "cloud_agent_status",
  "cloud_agent_reply",
  "evolve_knowledge_search",
  "evolve_infographics",
  "evolve_my_profile",
  "evolve_plugin_status",
  "evolve_plugin_scopes",
  "evolve_plugin_submit",
  "evolve_plugin_import_branch",
  "cloud_agent_cancel",
  "search_history",
  "read_history",
  "create_space",
  "spawn_bot",
  "update_bot",
  "archive_bot",
  "message_bot",
  "connect_agent",
  "respond_agent_connection",
  "message_agent",
  "update_preferences",
]);
export function createRunExecutor(executorDeps: ExecutorDeps) {
  const contextStrategy = executorDeps.contextStrategy ?? DEFAULT_CONTEXT_STRATEGY;
  const dailyRunLimits = executorDeps.dailyRunLimits ?? dailyRunLimitsFromEnv({});
  const web = executorDeps.web ?? createWebProvider();
  const mediaGeneration = executorDeps.mediaGeneration ?? createMediaGenerationProvider();
  const browser =
    executorDeps.browser ?? createBrowserProvider(undefined, { sandbox: executorDeps.sandbox });
  const cloudAgent = executorDeps.cloudAgent;
  const resolveConnectedModel = resolveConnectedRunModel.bind(undefined, executorDeps);

  // Run-scoped connector state (installed MCP sessions) outlives one attempt
  // but not its run, so the session side owns the lifetime: the connector ends
  // it when this worker observes the run's end, and bounds the rest itself.
  const endRunConnectorState = (runId: string) => executorDeps.connector?.endRun?.(runId);
  // Every terminal outcome funnels through finalizeRun — completion, failure,
  // the tool-loop stop and pre-turn failures — but only the attempt that still
  // owns the run finalizes it. A fenced-out attempt must not end the run's
  // state while a newer attempt of this run still needs it; whether it may end
  // it depends on the run row, not on this attempt. A rejected finalizeRun left
  // the run unfinished, so its state survives the retry.
  const events: ThreadEvents = {
    ...executorDeps.events,
    finalizeRun: async (input) => {
      const result = await executorDeps.events.finalizeRun(input);
      if (result || (await runEndedForThisWorker(executorDeps.prisma, input))) {
        endRunConnectorState(input.runId);
      }
      return result;
    },
  };
  const baseDeps: ExecutorDeps = { ...executorDeps, events };
  return {
    resolveConnectedModel,
    contextStrategy,
    resolveModel: resolveRunModel.bind(undefined, baseDeps),
    wakeRoutine: wakeRoutine.bind(undefined, baseDeps),
    notifyRoutineRetryAttemptsExhausted: notifyRoutineRetryAttemptsExhausted.bind(
      undefined,
      baseDeps,
    ),
    retryRoutineRun: retryRoutineRun.bind(undefined, baseDeps),

    async continueRun(runId: string, workerId: string, onRunStarted?: () => void) {
      let deps = baseDeps;
      // A stopping process must not claim work it cannot finish. The row stays
      // queued or expired for a worker that is still running.
      if (deps.shutdownSignal?.aborted) return;
      const run = await deps.prisma.run.findUnique({ where: { id: runId } });
      if (!run) return;
      // Another pool's process runs it; its own recovery and handoffs find the row.
      if (!runInPool(run.trigger, deps.runPool ?? "all")) return;
      // Logs and security events raised by this run's tools name its account and space.
      enrichLogContext({
        "run.id": runId,
        "bot.id": run.botId,
        "thread.id": run.threadId,
        "space.id": run.spaceId,
        ...(run.userId ? { "user.id": run.userId } : {}),
      });
      if (isTerminal(run.status as RunStatus)) {
        // Finalized elsewhere (cancelled while waiting, another worker): this
        // worker's run-scoped state for it may end now; until a next touch, the
        // connector's own idle bound holds it.
        endRunConnectorState(runId);
        return;
      }
      let { resumeCheckpoint, heldForTakeover, takeoverResume } = takeoverContinuePlan(run);

      const fence = nextFence(run.leaseFence);
      const now = new Date();
      const leased = await deps.prisma.run.updateMany({
        where: {
          id: runId,
          ...continueRunClaimFence(run),
          AND: [{ OR: [{ wakeAt: null }, { wakeAt: { lte: now } }] }],
          OR: [
            { status: { in: ["queued", "waiting_input", "waiting_takeover"] } },
            {
              status: { in: ["leased", "running"] },
              leaseExpiresAt: { lte: now },
            },
          ],
        },
        data: {
          status: "leased",
          leaseOwner: workerId,
          leaseFence: fence,
          leaseExpiresAt: new Date(Date.now() + 5 * 60_000),
          error: null,
          checkpoint: null,
          wakeAt: null,
        },
      });
      if (leased.count !== 1) return;

      const current = await deps.prisma.run.findUniqueOrThrow({
        where: { id: runId },
      });
      if (
        current.status === "queued" ||
        current.status === "leased" ||
        current.status === "waiting_input" ||
        current.status === "waiting_takeover"
      ) {
        assertTransition(current.status as RunStatus, "running");
      }
      const started = await deps.prisma.run.updateMany({
        where: {
          id: runId,
          status: "leased",
          leaseOwner: workerId,
          leaseFence: fence,
        },
        data: { status: "running" },
      });
      if (started.count !== 1) return;
      const leaseTarget = await deps.prisma.bot.findUniqueOrThrow({
        where: { id: run.botId },
        select: {
          computerId: true,
          computerSwitching: true,
          computer: { select: { scope: true } },
        },
      });
      if (!leaseTarget.computerId) throw new Error("Agent has no computer");
      if (leaseTarget.computerSwitching) {
        await requeueComputerRun(deps, runId, workerId, fence, resumeCheckpoint, heldForTakeover);
        return;
      }
      if (takeoverResume) {
        try {
          await settleReleasedTakeoverCards(
            deps.prisma,
            {
              spaceId: run.spaceId,
              threadId: run.threadId,
              botId: run.botId,
              runId,
              reason: takeoverResume.checkpoint,
              lease: { owner: workerId, fence },
            },
            (threadId, seq) => deps.events.notify(threadId, seq),
          );
        } catch (error) {
          // A newer claim owns the run and its takeover cards.
          if (error instanceof RunHistoryWriteError) return;
          throw error;
        }
      }
      let computerLease: ComputerExecutionLease | null = null;
      try {
        computerLease = await acquireComputerExecutionLease(deps.prisma, {
          computerId: leaseTarget.computerId,
          runId,
          botId: run.botId,
          workerId,
          runFence: fence,
        });
        if (!computerLease && leaseTarget.computer?.scope === "dedicated") {
          computerLease = await acquireDedicatedScreenLeaseFence(deps.prisma, {
            computerId: leaseTarget.computerId,
            runId,
            botId: run.botId,
            workerId,
            runFence: fence,
          });
        }
      } catch (error) {
        if (!(error instanceof ComputerBusyError)) throw error;
        // Maintenance or suspension sends no release, so only a held lease waits for one.
        const heldByAnotherRun = await deps.prisma.computerExecutionLease.findFirst({
          where: {
            computerId: leaseTarget.computerId,
            botId: run.botId,
            runId: { not: runId },
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
        await requeueComputerRun(
          deps,
          runId,
          workerId,
          fence,
          resumeCheckpoint,
          heldForTakeover,
          Boolean(heldByAnotherRun),
        );
        return;
      }
      let attempt: { id: string };
      // Resumed attempts keep the first start, so lateness reflects when the run began.
      const executionStartedAt = current.startedAt ?? new Date();
      // Classified with the first start, so a retry, resume or later schedule edit keeps it.
      let firstLateSince: Date | undefined;
      if (!current.startedAt && run.trigger === "routine" && run.routineId && run.clientNonce) {
        try {
          const routine = await deps.prisma.routine.findUnique({
            where: { id: run.routineId },
            select: { crons: true, timezone: true },
          });
          if (routine) firstLateSince = lateRoutineRunDueAt(run, routine, executionStartedAt);
        } catch {
          // Lateness is optional context; a lookup failure must not prevent a run.
        }
      }
      try {
        // Acquiring the computer can requeue a busy run. Count that wait as queue
        // time, and only stamp execution once this attempt can use its computer.
        const executionStarted = await deps.prisma.run.updateMany({
          where: { id: runId, status: "running", leaseOwner: workerId, leaseFence: fence },
          data: { startedAt: executionStartedAt, lateSince: firstLateSince },
        });
        if (executionStarted.count !== 1) {
          await releaseComputerExecutionLease(deps.prisma, computerLease).catch(() => undefined);
          return;
        }
        getLogger().info("run.execution_started", {
          ...(await readRunTimingFields(deps.prisma, runId)),
        });
        attempt = await deps.prisma.attempt.create({
          data: { runId, fence, status: "running" },
        });
      } catch (error) {
        await releaseComputerExecutionLease(deps.prisma, computerLease).catch(() => undefined);
        throw error;
      }

      // A newer claim of this run now rejects this attempt's history writes.
      deps = withRunLease(deps, runId, { owner: workerId, fence });
      const lease: RunLeaseState = {
        valid: true,
        completed: false,
        lastCheckAt: 0,
        retainComputer: false,
      };
      const computerUse: RunComputerUseState = {
        reason: "none",
        tool: undefined,
        screenRelease: undefined,
      };
      let runAbortController: AbortController | null = null;
      const runningHelpers = new Map<string, RunningHelper>();
      const settleHelpers = () => settleRunningHelpers(deps, run, runningHelpers);

      let detachShutdown: (() => void) | undefined;
      const heartbeat = setInterval(() => {
        if (lease.completed) return;
        void Promise.all([
          renewRunLease(deps, runId, workerId, fence),
          renewComputerExecutionLease(deps.prisma, computerLease),
        ])
          .then(([runRenewed, computerRenewed]) => {
            if (lease.completed) return;
            if (!runRenewed || !computerRenewed) {
              lease.valid = false;
              runAbortController?.abort();
            }
          })
          .catch(() => {
            if (lease.completed) return;
            lease.valid = false;
            runAbortController?.abort();
          });
      }, 60_000);
      heartbeat.unref?.();
      const stopHeartbeatAfterCompletion = () => {
        lease.completed = true;
        clearInterval(heartbeat);
      };

      const companyKey = companyModel()?.key;
      const runSecrets = companyKey ? [...deps.secrets, companyKey] : [...deps.secrets];
      let dispatchHandedOff = false;
      try {
        // Durable run ownership and its heartbeat now carry recovery. Model,
        // integration and computer setup must not occupy a queue dispatch slot.
        onRunStarted?.();
        dispatchHandedOff = Boolean(onRunStarted);
        // A saved computer turn owns both identities. Resolve them before consulting
        // today's main selection, whose connection may have changed while paused.
        let turnCheckpoint: string | undefined;
        let checkpointLoadError: Error | undefined;
        try {
          turnCheckpoint = await loadRunTurnCheckpoint(deps.prisma, run);
        } catch (error) {
          checkpointLoadError =
            error instanceof Error ? error : new Error("Unsupported turn checkpoint");
        }
        const storedTurnCheckpoint = Boolean(turnCheckpoint);
        const resolveCheckpointModel = (
          provider: string,
          id: string,
          connectionId?: string,
          effort?: string,
        ) =>
          resolveConnectedModel(
            run,
            provider,
            id,
            (values) => runSecrets.push(...values),
            true,
            effort ?? null,
            connectionId,
          );
        const checkpointIdentity = { provider: run.modelProvider ?? "", id: run.modelId ?? "" };
        const checkpointModelResolver = computerCheckpointResolver(
          turnCheckpoint,
          checkpointIdentity,
          resolveCheckpointModel,
        );
        const savedComputerMode = checkpointModelResolver
          ? restoreTurnCheckpoint(turnCheckpoint!, checkpointIdentity).computerMode
          : undefined;
        let pinnedComputerModels: Awaited<ReturnType<typeof restoreComputerModels>> | undefined;
        let pinnedComputerFailure: string | undefined;
        if (savedComputerMode) {
          try {
            pinnedComputerModels = await restoreComputerModels(
              { resolveFallbackModel: checkpointModelResolver },
              savedComputerMode,
            );
          } catch (error) {
            // A paused turn whose model or account is gone cannot resume; retrying will not help.
            if (!isLostPinnedModel(error)) throw error;
            pinnedComputerFailure = PINNED_COMPUTER_MODEL_LOST_RUN_ERROR;
          }
        }
        const messagingSource =
          run.trigger === "messaging" && run.sourceMessageId
            ? await deps.prisma.message.findUnique({
                where: { id: run.sourceMessageId },
                select: { blocks: true, clientNonce: true },
              })
            : null;
        const sourceBlocks = messagingSource?.blocks as MessageBlock[] | undefined;
        const channelId = messagingChannelId(sourceBlocks);
        const messagingChannelRun = isMessagingChannelRun(run.trigger, sourceBlocks);
        const [
          bot,
          thread,
          messages,
          peerMessage,
          task,
          storedConnections,
          main,
          settings,
          configuredMemory,
          savedSkills,
          agentSkills,
          initialBotCommandEnvironment,
          savedLoginPasswordRedactions,
          purchaseRedactions,
          runLoginRedactions,
          runCodeRedactions,
        ] = await Promise.all([
          deps.prisma.bot.findUniqueOrThrow({
            where: { id: run.botId },
            include: { computer: true },
          }),
          deps.prisma.thread.findUniqueOrThrow({ where: { id: run.threadId } }),
          loadRunHistoryMessages(deps.prisma, run, LEGACY_HISTORY_WINDOW_SIZE, channelId),
          run.trigger === "bot_message"
            ? loadBotMessageContext(deps.prisma, run.sourceMessageId)
            : Promise.resolve(undefined),
          deps.prisma.task.findUniqueOrThrow({ where: { id: run.taskId } }),
          deps.prisma.connection.findMany({
            where: { userId: run.userId, spaceId: run.spaceId },
            select: {
              id: true,
              connectorId: true,
              provider: true,
              providerRef: true,
              displayName: true,
              status: true,
            },
          }),
          pinnedComputerModels ? Promise.resolve(null) : resolveMemberMainModel(deps, run),
          deps.prisma.deploymentSettings.findUnique({
            where: { id: "default" },
          }),
          deps.memoryProviders.resolve(run.spaceId),
          deps.prisma.taughtSkill.findMany({
            where: { botId: run.botId, spaceId: run.spaceId, status: "saved" },
          }),
          listAgentSkillRecords(
            deps.prisma,
            {
              spaceId: run.spaceId,
              userId: run.userId,
            },
            { isolated: await isIsolatedUser(deps.prisma, run.userId) },
          ),
          loadBotCommandEnvironment(deps.prisma, deps.secretStore, run),
          loadLoginPasswordRedactions(deps.prisma, deps.secretStore, run),
          deps.paymentWallet ? loadPurchaseRedactions(deps, run) : [],
          loadRunLoginRedactions(deps.prisma, deps.secretStore, run, run.id),
          loadRunCodeRedactions(deps.prisma, deps.secretStore, run, run.id),
        ]);
        // Team chat reaches people besides the owner, so their runs get a group channel's limits.
        const teamChatConversationId =
          run.trigger === "messaging" ? thread.externalConversationId : null;
        const colleagueGroupRun = thread.groupId
          ? await sharedGroupRunFromColleague(deps.prisma, {
              groupId: thread.groupId,
              sourceMessageId: run.sourceMessageId,
            })
          : false;
        const nonOwnerChatRun =
          colleagueGroupRun ||
          messagingChannelRun ||
          (teamChatConversationId
            ? !(await teamChatRunFromOwner(deps.prisma, {
                externalConversationId: teamChatConversationId,
                sourceClientNonce: messagingSource?.clientNonce,
              }))
            : false);
        const ownerIsolated = await isIsolatedUser(deps.prisma, run.userId);
        const ownerAccess = ownerIsolated
          ? "none"
          : await computerAccessFor(deps.prisma, bot.userId);
        const sharedConversation = sharedConversationRun({
          colleagueTurn: nonOwnerChatRun,
          groupHasColleagues: thread.groupId
            ? await groupHasColleagues(deps.prisma, thread.groupId)
            : false,
          externalConversation: Boolean(
            thread.externalConversationId || channelId || messagingChannelRun,
          ),
        });
        const personAccess = poolComputerAccess(
          runComputerAccess(ownerAccess, sharedConversation),
          deps.runPool ?? "all",
        );
        const runFolder = sharedConversation ? conversationFolder(thread.id) : undefined;
        const historySearchBeforeSeq =
          contextStrategy !== "current" && run.sourceMessageId
            ? (messages.find((message) => message.id === run.sourceMessageId)?.seq ??
              (
                await deps.prisma.message.findUnique({
                  where: { id: run.sourceMessageId, threadId: thread.id },
                  select: { seq: true },
                })
              )?.seq ??
              thread.nextMessageSeq)
            : thread.nextMessageSeq;
        // Encoded forms too: read_file redacts with these values before any shell command runs.
        runSecrets.push(...commandCredentialRedactions(initialBotCommandEnvironment));
        // A login filled in an earlier run may still be on its page, and anything this run reads
        // or is given may contain it, so every run hides its saved passwords before the model runs.
        runSecrets.push(
          ...savedLoginPasswordRedactions,
          ...purchaseRedactions,
          ...runLoginRedactions,
          ...runCodeRedactions,
        );
        const agentEnvironmentInstruction = formatAgentEnvironmentInstruction(
          initialBotCommandEnvironment,
        );
        // While members cannot choose models, every run uses the company model and thinking level,
        // whatever its bot, routine or owner's own connections say.
        // An admin can let one person choose or not, and limit them to some models; a choice off
        // that list also runs on the company model.
        const ownerLimits = await personStaffLimits(deps.prisma, run.userId).catch(() => null);
        const memberModelChoice = runModelChoice(run, bot);
        const hasMemberOverride = Boolean(
          memberModelChoice.modelProvider && memberModelChoice.modelId,
        );
        const companyChoosesModel = ownerLimits
          ? !ownerLimits.mayChooseModels ||
            (hasMemberOverride
              ? !modelAllowed(
                  ownerLimits,
                  memberModelChoice.modelProvider,
                  memberModelChoice.modelId,
                )
              : Boolean(main) && !modelAllowed(ownerLimits, main?.provider, main?.modelId))
          : !companyFeatures().memberModels;
        // modelPinned distinguishes the captured choice from an attempt's recorded model.
        const modelPinned = run.modelPinned && !companyChoosesModel;
        // A bot started from an Evolve assistant takes the model and runtime settings an admin
        // chose for that default agent, still on the company key.
        const assistantModel = companyAssistantModel(bot.evolveAssistantId);
        const assistantConfig = companyAssistantConfig(bot.evolveAssistantId);
        const modelSettings =
          assistantModel && settings
            ? {
                ...settings,
                defaultModelProvider: assistantModel.provider,
                defaultModelId: assistantModel.modelId,
              }
            : settings;
        const modelChoice = companyChoosesModel
          ? {
              modelProvider: null,
              modelId: null,
              thinkingLevel: assistantModel?.thinkingLevel ?? companyThinkingLevel(),
            }
          : memberModelChoice;
        const hasModelOverride = Boolean(modelChoice.modelProvider && modelChoice.modelId);
        const overrideCredential =
          !pinnedComputerModels && hasModelOverride && modelChoice.modelProvider
            ? await findConnectedModelCredential(
                deps.prisma,
                deps.secretStore,
                run,
                modelChoice.modelProvider,
                modelChoice.modelId,
              )
            : null;
        runAbortController = new AbortController();
        if (!lease.valid) runAbortController.abort();
        if (deps.shutdownSignal?.aborted) runAbortController.abort(deps.shutdownSignal.reason);
        const onShutdown = () => runAbortController?.abort(deps.shutdownSignal?.reason);
        deps.shutdownSignal?.addEventListener("abort", onShutdown);
        detachShutdown = () => deps.shutdownSignal?.removeEventListener("abort", onShutdown);
        // Admins keep every app and switch so they can try one before staff see it.
        const ownerAdmin = ownerIsolated ? false : await isDeploymentAdmin(deps.prisma, run.userId);
        const rawOwnerFeatures = companyFeaturesFor(run.userId, ownerAdmin);
        const ownerFeatures = ownerIsolated
          ? applyIsolatedFeaturePolicy(rawOwnerFeatures)
          : rawOwnerFeatures;
        const appPolicy = companyTools();
        const ownerMayUse = (connection: { connectorId: string; provider: string }) =>
          !COMPANY_APP_CONNECTORS.includes(connection.connectorId) ||
          (ownerFeatures.connectedApps &&
            (ownerAdmin || staffMayUseConnectionFor(appPolicy, connection, run.userId)));
        const peerBotUserId = peerMessage?.fromBotId
          ? (
              await deps.prisma.bot.findUnique({
                where: { id: peerMessage.fromBotId },
                select: { userId: true },
              })
            )?.userId
          : undefined;
        const ownersPrivateChat = isOwnersPrivateChat({
          run,
          bot,
          thread,
          peerBotUserId,
        });
        const usableConnections = withoutPrivateApps(
          storedConnections.filter(ownerMayUse),
          ownersPrivateChat,
        );
        const composioRows = usableConnections.filter(
          (connection) => connection.connectorId === "composio",
        );
        let liveSlugs: string[] = [];
        if (needsLivePluginSync(composioRows)) {
          const listing = await loadLivePluginSlugs(deps.listConnectedPluginSlugs, run.userId);
          if (listing.ok) {
            liveSlugs = listing.slugs;
            await persistLivePluginConnections(deps.prisma, run, composioRows, listing.slugs).catch(
              () => undefined,
            );
          }
        }
        const connectedComposio = mergeConnectedPlugins(composioRows, liveSlugs).filter(
          (connection) => ownerMayUse({ connectorId: "composio", provider: connection.provider }),
        );
        const connectedPlugins = selectRunConnections(
          usableConnections,
          connectedComposio.map((connection) => connection.provider),
        );
        const context = {
          operationId: runId,
          traceId: runId,
          spaceId: run.spaceId,
          userId: run.userId,
          botId: bot.id,
          runId,
          screenLeaseId: screenLeaseIdForRun(computerLease, runId, fence),
          signal: runAbortController.signal,
          ...connectedContext(connectedPlugins),
          connectedProviders: connectedComposio.map((row) => row.provider),
          companyFeatures: ownerFeatures,
        };
        const memoryScope = configuredMemory
          ? effectiveMemoryScope(bot.memoryScope, configuredMemory.defaultScope)
          : null;
        const semanticMemory: SemanticMemoryProvider | null = configuredMemory?.provider ?? null;

        await deps.events.append({
          spaceId: run.spaceId,
          threadId: thread.id,
          botId: bot.id,
          type: "run.started",
          runId,
          payload: { trigger: run.trigger, routineId: run.routineId },
        });

        const discoveredPromise = deps.connector
          ? deps.connector.discoverTools(context)
          : Promise.resolve([]);
        // Group threads only: who wrote each message, so the model can tell the bots and the
        // user apart. Direct chats stay plain user/assistant turns.
        const speakers = await loadThreadSpeakers(
          deps.prisma,
          thread,
          { spaceId: run.spaceId, bot },
          messages,
        );
        const threadContext = threadContextForRun(
          run.trigger,
          {
            messages: [...messages].reverse().map((m) => {
              const speaker = historySpeaker(speakers, m);
              // In a group, turns from several speakers are joined, so no line may pose as a label.
              const text = speakers
                ? neutralizeSpeakerLabels(messageToAgentHistoryText(m))
                : messageToAgentHistoryText(m);
              return {
                id: m.id,
                createdAt: m.createdAt?.toISOString(),
                seq: m.seq,
                role: (m.role === "user" ? "user" : m.role === "system" ? "system" : "assistant") as
                  | "user"
                  | "assistant"
                  | "system",
                ...(speaker ? { speaker } : {}),
                waiting: m.steeringMessages.length > 0,
                content: isPartialReplyClientNonce(m.clientNonce)
                  ? `${text}\n\n${PARTIAL_REPLY_NOTE}`
                  : text,
              };
            }),
            summary: thread.historyCompactionSummary,
            historyCompactedUpToSeq: thread.historyCompactedUpToSeq,
          },
          nonOwnerChatRun,
          run.sourceMessageId,
        );
        const compactedHistory = selectCompactedHistory({
          messages: threadContext.messages,
          summary: threadContext.summary,
          historyCompactedUpToSeq: threadContext.historyCompactedUpToSeq,
        });
        let history = compactedHistory.history.map(({ id, role, content, createdAt, speaker }) => ({
          id,
          createdAt,
          role,
          content,
          ...(speaker ? { speaker } : {}),
        }));
        const historyMessages = messages
          .filter((message) => message.steeringMessages.length === 0)
          .map((message) => ({
            id: message.id,
            role: message.role,
            runId: message.runId,
            blocks: message.blocks as MessageBlock[],
          }));
        const currentTurnMessage = userTurnMessageForRun(
          run.trigger,
          runId,
          historyMessages,
          run.sourceMessageId,
        );
        const turnBlocks = currentTurnMessage?.blocks;
        // A run owns its source message and steering bound to it, including waiting-input
        // replies. message.runId alone is display linkage: a send during background work
        // points at that run but waits for its continuation. Read independently of history.
        const currentRunImageMessages = await deps.prisma.message.findMany({
          where: {
            threadId: thread.id,
            OR: [
              ...(run.sourceMessageId ? [{ id: run.sourceMessageId }] : []),
              { steeringMessages: { some: { runId, botId: run.botId } } },
            ],
            role: "user",
            blocks: { array_contains: [{ kind: "image" }] },
          },
          select: { id: true, blocks: true },
          orderBy: { seq: "asc" },
        });
        // The content extension decrypts imageHandling after filtering on plain kind.
        const confirmedRunImages = currentRunImageMessages.flatMap((message) =>
          (message.blocks as MessageBlock[]).filter(
            (block) => block.kind === "image" && block.imageHandling === "confirm",
          ),
        );
        const currentRunRequiresImageInput = confirmedRunImages.length > 0;
        // The send decided whether the message named this member; one it named nobody for
        // reached every member, and each may end its turn without a reply.
        const groupReplyOptional =
          Boolean(thread.groupId) && run.trigger === "user" && run.groupReplyOptional;
        const allowSilentPeerMessage = botMessageAllowsSilence(
          peerMessage?.intent,
          peerMessage?.repliesToRequest,
        );
        const allowSilentEmptyRun =
          allowSilentPeerMessage || messagingChannelRun || runAllowsSilentEmpty(run.trigger);
        const emptyResponseText = peerMessage
          ? peerMessage.intent === "result" ||
            peerMessage.intent === "status" ||
            peerMessage.intent === "question" ||
            peerMessage.repliesToRequest
            ? `Update from ${peerMessage.fromBotName}: ${peerMessage.text}`
            : DELEGATED_EMPTY_NOTICE
          : undefined;
        const recallPromise =
          threadContext.includeSemanticRecall &&
          semanticMemory &&
          memoryScope &&
          thread.historyCompactedUpToSeq != null
            ? semanticMemory.recall(
                {
                  query: task.prompt,
                  scope: memoryScope,
                  botId: bot.id,
                  historyGeneration: thread.historyCompactionGeneration,
                  limit: MAX_RECALLED_MEMORIES,
                },
                context,
              )
            : Promise.resolve(null);
        const [
          discovered,
          currentTurnImages,
          memoryContext,
          scratchpadContext,
          ticketContext,
          recalled,
        ] = await Promise.all([
          discoveredPromise,
          loadCurrentTurnImages(deps, turnBlocks, context),
          // Others can read a shared conversation, the owner's turns there included, so
          // nothing the bot keeps from the owner's private chats is loaded into it.
          sharedConversation
            ? Promise.resolve("")
            : loadAgentMemoryContext(deps.memory, bot.id, context),
          sharedConversation
            ? Promise.resolve("")
            : loadAgentScratchpadContext(deps, {
                spaceId: run.spaceId,
                botId: bot.id,
              }),
          sharedConversation || !deps.ticketBoardEnabled
            ? Promise.resolve(undefined)
            : loadAgentTicketContext(deps, {
                spaceId: run.spaceId,
                text: task.prompt,
              }),
          recallPromise,
        ]);
        const semanticMemoryEnabled = Boolean(semanticMemory) && !sharedConversation;
        let recalledMemory = "";
        let recallSucceeded = false;
        if (recalled) {
          if (recalled.ok && recalled.value.length > 0) {
            recallSucceeded = true;
            recalledMemory = formatRecalledMemory(recalled.value);
          } else if (!recalled.ok) {
            getLogger().error("semantic memory recall failed", recalled.error);
          }
        }
        if (!compactedHistory.usedLocalSummary) {
          history = history.slice(
            -historyWindowSize({
              semanticMemoryEnabled: semanticMemoryEnabled && !thread.historyCompactionSummary,
              compacted: thread.historyCompactedUpToSeq != null,
              recallSucceeded,
            }),
          );
        }
        const runDeployment = liveDeploymentModelConfigured(deps.deploymentModelConfigured)
          ? resolveDeploymentModel()
          : null;
        const runtimeFallback = runtimeFallbackModel(deps.runtime);
        const companyProviders = new Set(companyProviderIds());
        const pinError =
          !pinnedComputerModels &&
          modelPinned &&
          !(
            (modelChoice.modelProvider &&
              companyProviders.has(canonicalPiProviderId(modelChoice.modelProvider))) ||
            ((await modelCreditBillingEnabled(deps)) &&
              modelChoice.modelProvider === runDeployment?.provider)
          )
            ? pinnedModelCredentialError(modelChoice, overrideCredential)
            : undefined;
        const selected = pinnedComputerModels
          ? {
              provider: pinnedComputerModels.main.provider,
              id: pinnedComputerModels.main.id,
              thinkingLevel: pinnedComputerModels.main.thinkingLevel,
              credential: null,
            }
          : selectConfiguredModel({
              override: modelChoice,
              overrideCredential,
              main: companyChoosesModel ? null : main,
              companyProviders,
              hostedProvider: (await modelCreditBillingEnabled(deps))
                ? resolveDeploymentModel().provider
                : undefined,
              defaults: { settings: modelSettings, deployment: runDeployment },
            });
        const selectedProvider = selected.provider ?? runtimeFallback?.provider;
        const selectedModelId = selected.id ?? runtimeFallback?.id;
        // A missing or refused connection of the user's own fails every scheduled run alike.
        const failRunBeforeModel = async (message: string, accountFailure = false) => {
          const failed = await failRunBeforeTurn(
            deps,
            run,
            bot.name,
            { attemptId: attempt.id, workerId, fence },
            message,
          );
          if (failed && accountFailure && run.trigger === "routine" && run.routineId) {
            await backOffRoutineAfterAccountError(deps, run.routineId);
          }
        };
        if (pinnedComputerFailure) {
          await failRunBeforeModel(pinnedComputerFailure, true);
          return;
        }
        // A limit that cannot be read never stops work; it only exists to end a runaway.
        const overDailyLimit = await dailyLimitRefusal(deps.prisma, run, dailyRunLimits).catch(
          () => null,
        );
        if (overDailyLimit) {
          await failRunBeforeModel(overDailyLimit, true);
          return;
        }
        // Covers chats and automatic work alike; an unreadable budget never stops work.
        const overBudget = await monthlyBudgetRefusal(deps.prisma, run.userId).catch(() => null);
        if (overBudget) {
          await failRunBeforeModel(overBudget, true);
          return;
        }
        if (bot.evolveAssistantId) {
          const people = await deps.prisma.user.findMany({
            where: { id: { in: [...new Set([bot.userId, run.userId])] } },
            select: { email: true, emailVerified: true, isolated: true },
          });
          for (const person of people) {
            if (person.isolated) {
              await failRunBeforeModel(
                "That Evolve assistant is not available for this account.",
                true,
              );
              return;
            }
            const denied = await evolveAssistantAccessError(
              deps.evolvePlugins,
              provenEmail(person),
              bot.evolveAssistantId,
            );
            if (denied) {
              await failRunBeforeModel(denied, true);
              return;
            }
          }
        }
        if (pinError) {
          await failRunBeforeModel(pinError, pinError === PINNED_PROVIDER_NOT_CONNECTED);
          return;
        }
        if (
          !pinnedComputerModels &&
          modelPinned &&
          (selected.provider !== modelChoice.modelProvider || selected.id !== modelChoice.modelId)
        ) {
          await failRunBeforeModel(PINNED_PROVIDER_NOT_CONNECTED, true);
          return;
        }
        const modelAccessDenied = async () =>
          (await modelCreditBillingEnabled(deps)) &&
          !(await spaceHasModelAccess(deps.prisma, run.spaceId));
        const scripted = deps.runtime.describe().capabilities.scripted;
        let backupChoices: Promise<ModelRoleChoice[]> | undefined;
        // Someone on the company key with no backups of their own falls back on the company's.
        const companyBackups = new Set<ModelRoleChoice>(
          modelPinned || selected.credential ? [] : deploymentBackupModels(),
        );
        const loadBackups = () =>
          (backupChoices ??= scripted
            ? Promise.resolve([])
            : effectiveModelRole(deps.prisma, run, "main", {
                settings,
                deployment: runDeployment,
              }).then(
                (role) => (role.backups.length ? role.backups : [...companyBackups]),
                (error: unknown) => {
                  getLogger().warn("Backup models could not be loaded", { runId, error });
                  return [...companyBackups];
                },
              ));
        const resolveCompanyBackup = (choice: ModelRoleChoice) =>
          resolveModelKey(
            deps,
            run.userId,
            run.spaceId,
            null,
            choice.provider,
            choice.modelId,
            (values) => runSecrets.push(...values),
          );
        // Backups that could not start here are not offered again once the model runs.
        const backupsUnavailable = new Set<ModelRoleChoice>();
        // A main model with no connection, or whose provider refused its sign-in, runs on the
        // first backup that starts. A pinned run asked for its model and keeps it.
        const startOnBackup = async () => {
          if (modelPinned || companyChoosesModel) return undefined;
          for (const choice of await loadBackups()) {
            try {
              const backup = companyBackups.has(choice)
                ? { credential: null, resolved: await resolveCompanyBackup(choice) }
                : await resolveConnectedModelKey(
                    deps,
                    run,
                    choice.provider,
                    choice.modelId,
                    (values) => runSecrets.push(...values),
                    true,
                    choice.credentialId,
                  );
              getLogger().warn("model.primary_unavailable.backup_used", {
                runId,
                "model.provider": choice.provider,
                "model.id": choice.modelId,
              });
              return {
                provider: choice.provider,
                id: choice.modelId,
                credential: backup.credential,
                thinkingLevel: (choice.thinkingLevel ??
                  null) as AgentRunRequest["model"]["thinkingLevel"],
                resolved: backup.resolved,
              };
            } catch {
              // Resolver errors can carry credential details, so only the outcome is kept.
              backupsUnavailable.add(choice);
            }
          }
          return undefined;
        };
        let start: Awaited<ReturnType<typeof startOnBackup>>;
        let primaryFailure = { message: MISSING_MODEL_RUN_ERROR, accountFailure: true };
        let retryPrimary: unknown;
        if (selectedProvider && selectedModelId) {
          if (await modelAccessDenied()) {
            await failRunBeforeModel(MODEL_ACCESS_REQUIRED_RUN_ERROR, true);
            return;
          }
          try {
            start = {
              provider: selectedProvider,
              id: selectedModelId,
              credential: selected.credential,
              thinkingLevel: selected.thinkingLevel,
              resolved: pinnedComputerModels
                ? {
                    ...pinnedComputerModels.main,
                    apiKey: pinnedComputerModels.main.apiKey,
                    callObserver: pinnedComputerModels.main.callObserver,
                    oauth: pinnedComputerModels.main.oauth?.credential,
                    persistOAuth: pinnedComputerModels.main.oauth?.persist,
                    retireOAuth: pinnedComputerModels.main.oauth?.retire,
                    redact: [],
                  }
                : await resolveModelKey(
                    deps,
                    run.userId,
                    run.spaceId,
                    selected.credential,
                    selectedProvider,
                    selectedModelId,
                    (values) => runSecrets.push(...values),
                  ),
            };
          } catch (error) {
            // An incompatible saved model or a dead (already retired) credential is a
            // configuration error: record it on the run rather than retrying setup.
            const terminal = isTerminalModelSetupError(error);
            if (!terminal && !isModelCredentialRejected(error)) throw error;
            primaryFailure = {
              message: error instanceof Error ? error.message : "Connect the provider again.",
              accountFailure:
                error instanceof HostedModelCreditsRequiredError ||
                isRetiredModelCredentialError(error),
            };
            if (!terminal) retryPrimary = error;
          }
        } else if (await modelAccessDenied()) {
          await failRunBeforeModel(MISSING_MODEL_RUN_ERROR, true);
          return;
        }
        start ??= await startOnBackup();
        if (!start) {
          if (retryPrimary) throw retryPrimary;
          await failRunBeforeModel(primaryFailure.message, primaryFailure.accountFailure);
          return;
        }
        const {
          provider: runModelProvider,
          id: runModelId,
          credential,
          thinkingLevel,
          resolved,
        } = start;
        runSecrets.push(...resolved.redact);
        // A pin stays as it was created. Unpinned runs still record the model they
        // used; modelPinned is what keeps that record from becoming the next choice.
        if (!run.modelPinned) {
          await deps.prisma.run.updateMany({
            where: { id: runId, status: "running", leaseOwner: workerId, leaseFence: fence },
            data: { modelProvider: runModelProvider, modelId: runModelId },
          });
        }

        if (!bot.computer) throw new Error("Agent has no computer");
        const storedComputer = bot.computer;
        const computerMode = parseComputerMode(storedComputer.scope);
        const artifacts = deps.artifacts;
        const recentFilesInput = {
          context,
          computerMode,
          folder: runFolder,
          skipMessageId: currentTurnMessage?.id,
          maxTurns: RECENT_TURN_IMAGE_TURNS,
        };
        const runComputer = lazyRunComputer(
          async () => {
            getLogger().info("computer.requested");
            const computer = await provisionComputer(deps, storedComputer.id, context, "bot");
            computerUse.screenRelease = { computer, context, keepWarm: false };
            recordComputerDisk(deps, storedComputer.id, computer, context);
            scheduleComputerSleep(deps.jobs, storedComputer.id);
            // Earlier attachments wait for the computer's first use; every start copies them
            // again, so they need no checkpoint, and each copy logs and skips its own failure.
            if (artifacts) {
              await materializeRecentThreadFiles({ ...deps, artifacts }, history, historyMessages, {
                ...recentFilesInput,
                computer: async () => computer,
              });
            }
            return computer;
          },
          () => runAbortController?.abort(),
        );
        const computerKind =
          (await deps.sandbox.provisionKind?.(storedComputer.homeKey)) ?? storedComputer.kind;
        const workspaceCheckpoint = createRunWorkspaceCheckpoint(
          async () => {
            if (!runComputer.ready) return;
            await checkpointRunComputerWorkspace(deps, storedComputer, runComputer.ready, context);
          },
          { id: storedComputer.id, kind: computerKind },
          context.signal,
        );
        const pendingTurnFiles: MessageBlock[][] = [turnBlocks ?? []];
        let copyingTurnFiles = Promise.resolve();
        // Serialize copies before each tool, including attachments received while a boot is in flight.
        const getRunComputer = async (reason: "tool" | "takeover" | "script", tool?: string) => {
          if (computerUse.reason === "none") {
            computerUse.reason = reason;
            computerUse.tool = tool && BUILTIN_AGENT_TOOL_NAMES.has(tool) ? tool : undefined;
          }
          return getLogger().withContext(
            {
              reason: computerUse.reason,
              tool: computerUse.tool,
              trigger: run.trigger,
              "run.id": runId,
              "computer.id": storedComputer.id,
            },
            async () => {
              const computer = await runComputer.get();
              copyingTurnFiles = copyingTurnFiles
                .catch(() => undefined)
                .then(async () => {
                  while (artifacts && pendingTurnFiles.length) {
                    const files = await materializeCurrentTurnFiles(
                      { ...deps, artifacts },
                      pendingTurnFiles[0],
                      {
                        context,
                        computer: async () => computer,
                        computerMode,
                        folder: runFolder,
                        markWorkspaceDirty: workspaceCheckpoint.markDirty,
                      },
                    );
                    workspaceCheckpoint.markFiles(files);
                    pendingTurnFiles.shift();
                  }
                });
              await copyingTurnFiles;
              return computer;
            },
          );
        };
        // A computer that keeps its own copy of the home would wipe what a runner wrote there,
        // so its owner's documents and file tools use a document home apart from the computer.
        const runnerSharesHome = toolRunnersShareHome(
          ownerAccess,
          deps.sandbox.describe().capabilities.persistentHome !== false,
        );
        const documentsApart = !runnerSharesHome && !runFolder;
        const runnerWorkspace =
          deps.toolRunner && deps.dataDir
            ? toolRunnerWorkspace({
                dataDir: deps.dataDir,
                homePath: runnerHomePath({
                  home: deps.home,
                  dataDir: deps.dataDir,
                  homeKey: storedComputer.homeKey,
                  sharesHome: runnerSharesHome,
                }),
                mode: computerMode,
                botId: bot.id,
                folder: runFolder,
              })
            : undefined;
        // With computers off, the runners still give people the document commands and their files.
        const computerAccess: ComputerAccess =
          personAccess === "none" && runnerWorkspace ? "tools" : personAccess;
        let runToolRunner: RunToolRunner | undefined;
        // Filled once the open studio document is known, before any tool runs.
        const studioRunnerBlocks: MessageBlock[] = [];
        if (runnerWorkspace) {
          const files = folderFiles(runnerWorkspace.base);
          const copied = new WeakSet<MessageBlock[]>();
          let recentCopied = false;
          let studioCopied = false;
          let copying = Promise.resolve();
          const runnerComputer = async () => TOOL_RUNNER_COMPUTER;
          runToolRunner = {
            workspace: runnerWorkspace,
            files,
            // Turn attachments go into the folder the first time a tool needs it, like a computer's first use.
            prepare: () => {
              copying = copying
                .catch(() => undefined)
                .then(async () => {
                  await ensureToolRunnerFolder(runnerWorkspace);
                  if (!artifacts) return;
                  const fileDeps = { ...deps, artifacts, sandbox: files };
                  if (!recentCopied) {
                    recentCopied = true;
                    await materializeRecentThreadFiles(fileDeps, history, historyMessages, {
                      ...recentFilesInput,
                      computer: runnerComputer,
                    });
                  }
                  for (const blocks of pendingTurnFiles) {
                    if (copied.has(blocks)) continue;
                    await materializeCurrentTurnFiles(fileDeps, blocks, {
                      context,
                      computer: runnerComputer,
                      computerMode,
                      folder: runFolder,
                    });
                    copied.add(blocks);
                  }
                  // The open studio file lives here, not on the computer, so ocsc can edit it
                  // without a separate fetch. A copy failure leaves fetch_file as the fallback.
                  if (!studioCopied && studioRunnerBlocks.length > 0) {
                    studioCopied = true;
                    try {
                      await materializeCurrentTurnFiles(fileDeps, studioRunnerBlocks, {
                        context,
                        computer: runnerComputer,
                        computerMode,
                        folder: runFolder,
                      });
                    } catch (error) {
                      studioCopied = false;
                      if (context.signal.aborted) throw error;
                      getLogger().warn("studio document was not copied to the document runner", {
                        reason: error instanceof Error ? error.message : String(error),
                      });
                    }
                  }
                });
              return copying;
            },
          };
        }
        let currentTurnFiles: Awaited<ReturnType<typeof listCurrentTurnFiles>> = [];
        let recentThreadFiles: Awaited<ReturnType<typeof listRecentThreadFiles>> = [];
        try {
          if (artifacts) {
            currentTurnFiles = await listCurrentTurnFiles(deps, turnBlocks, context);
            recentThreadFiles = await listRecentThreadFiles(
              deps,
              history,
              historyMessages,
              recentFilesInput,
            );
          }
        } catch (error) {
          await workspaceCheckpoint.flush().catch(() => undefined);
          throw error;
        }
        // Earlier files and notes only add to what the run is told; a failure leaves them out.
        let allConversationFiles: EarlierThreadFile[] = [];
        let earlierThreadFiles: EarlierThreadFile[] = [];
        let earlierThreadFileCount = 0;
        if (artifacts) {
          try {
            allConversationFiles = await listConversationFiles(deps, {
              threadId: thread.id,
              channelId,
              context,
            });
            const earlier = selectEarlierThreadFiles(
              allConversationFiles,
              new Set([...currentTurnFiles, ...recentThreadFiles].map((file) => file.path)),
            );
            earlierThreadFiles = earlier.shown;
            earlierThreadFileCount = earlier.total;
            const notes = await threadFileNotes(
              deps.prisma,
              thread.id,
              [...currentTurnFiles, ...recentThreadFiles, ...earlierThreadFiles].flatMap(
                (file) => artifactIdFromAttachmentPath(file.path) ?? [],
              ),
            );
            currentTurnFiles = withFileNotes(currentTurnFiles, notes);
            recentThreadFiles = withFileNotes(recentThreadFiles, notes);
            earlierThreadFiles = withFileNotes(earlierThreadFiles, notes);
          } catch (error) {
            if (context.signal.aborted) throw error;
            getLogger().warn("earlier conversation files were not listed", {
              reason: error instanceof Error ? error.message : String(error),
            });
          }
        }
        const conversationFiles = new Map<string, EarlierThreadFile>();
        for (const file of [...currentTurnFiles, ...recentThreadFiles, ...allConversationFiles]) {
          const artifactId = artifactIdFromAttachmentPath(file.path);
          if (artifactId && !conversationFiles.has(file.path)) {
            conversationFiles.set(file.path, { ...file, artifactId });
          }
        }
        // The document open in the person's studio is theirs to edit here even when another
        // agent or group made it; never on a turn someone else in the conversation sent.
        let studioDocument: StudioDocument | undefined;
        if (artifacts && !nonOwnerChatRun) {
          try {
            studioDocument = await studioDocumentForTurn(
              deps.prisma,
              { spaceId: run.spaceId, userId: context.userId },
              turnBlocks,
            );
          } catch (error) {
            if (context.signal.aborted) throw error;
            getLogger().warn("studio document was not resolved", {
              reason: error instanceof Error ? error.message : String(error),
            });
          }
          for (const file of studioDocumentFiles(studioDocument)) {
            if (!conversationFiles.has(file.path)) conversationFiles.set(file.path, file);
            studioRunnerBlocks.push({
              kind: "file",
              artifactId: file.artifactId,
              mimeType: file.mimeType,
              name: file.name,
              size: file.size,
            });
          }
        }
        let conversationFileSearch = false;
        if (conversationFiles.size && deps.artifacts && chatFileSearchKey()) {
          const artifactIds = [...conversationFiles.values()].map((file) => file.artifactId);
          // Usually already running since upload; this picks up anything not yet indexed.
          startChatFileIndexing(
            { prisma: deps.prisma, artifacts: deps.artifacts },
            {
              spaceId: run.spaceId,
              userId: context.userId,
              threadId: thread.id,
              files: conversationFiles.values(),
              context,
            },
          );
          const sentNow = currentTurnFiles.flatMap((file) => {
            const indexed = conversationFiles.get(file.path);
            return indexed && !unsearchableReason(indexed) ? [indexed.artifactId] : [];
          });
          // A batch of new documents is quicker to search than to read one by one, so the
          // turn waits briefly for them; one or two files are read directly without waiting.
          if (sentNow.length >= FIRST_TURN_INDEX_WAIT_MIN_FILES) {
            await waitForChatFileIndex(deps.prisma, thread.id, sentNow, {
              signal: context.signal,
            }).catch(() => undefined);
          }
          conversationFileSearch = await searchableChatFileCount(
            deps.prisma,
            thread.id,
            artifactIds,
          )
            .then((count) => count > 0)
            .catch(() => false);
        }
        const attachedFilesPrompt = [
          currentTurnFilesInstruction(currentTurnFiles),
          recentThreadFilesInstruction(recentThreadFiles),
        ]
          .filter(Boolean)
          .join("\n\n");
        const graphical =
          computerKind !== "desktop" && deps.sandbox.describe().capabilities.graphical;
        // Gate on the pair written to the run row above; re-deriving it would drop the
        // deployment fallback and gate a vision-capable default as text-only.
        const modelSeesImages = modelAcceptsImageInput(
          runModelProvider,
          runModelId,
          resolved.acceptsImages,
        );

        const groupContext = thread.groupId
          ? await loadGroupContext(deps.prisma, thread.groupId, {
              id: bot.id,
              name: bot.name,
            })
          : undefined;
        const hasMessagingIdentity = deps.messaging
          ? await deps.messaging.hasIdentity(bot.id)
          : false;
        const paymentWallet = deps.paymentWallet;
        const paymentWalletEnabled = paymentWallet
          ? await paymentWalletConnected(
              { prisma: deps.prisma, secretStore: deps.secretStore, paymentWallet },
              run.userId,
            )
          : false;
        const messagingContext =
          [
            hasMessagingIdentity ? messagingDmSurfaceNote() : null,
            messagingChannelRun
              ? messagingChannelPrivacyBlock()
              : nonOwnerChatRun
                ? nonOwnerChatPrivacyBlock()
                : null,
          ]
            .filter(Boolean)
            .join("\n\n") || undefined;
        if (heldForTakeover) {
          const held = await deps.prisma.run.findUnique({
            where: { id: runId },
            select: { status: true, checkpoint: true },
          });
          if (held) {
            ({ resumeCheckpoint, heldForTakeover, takeoverResume } = refreshTakeoverContinuePlan(
              { resumeCheckpoint, heldForTakeover, takeoverResume },
              held,
            ));
          }
        }
        const mainRunModel: AgentRunRequest["model"] = pinnedComputerModels?.main ?? {
          provider: runModelProvider,
          id: runModelId,
          ...(credential ? { connectionId: credential.id } : {}),
          ...resolvedModelRunFields(resolved),
          ...(assistantConfig?.maxTokens != null ? { maxTokens: assistantConfig.maxTokens } : {}),
          ...(assistantConfig?.temperature != null
            ? { temperature: assistantConfig.temperature }
            : {}),
          thinkingLevel: thinkingLevel ?? resolved.thinkingLevel ?? null,
        };
        // Saved identities win on resume, including when the setting was cleared meanwhile.
        const computerModel =
          pinnedComputerModels?.computer ??
          // A paused turn resumes with the models it started with, even one saved before this setting.
          (scripted || storedTurnCheckpoint || !graphical
            ? undefined
            : await resolveComputerRunModel(
                {
                  prisma: deps.prisma,
                  resolve: resolveCheckpointModel,
                  connectionFor: async (provider, modelId) =>
                    (
                      await findConnectedModelCredential(
                        deps.prisma,
                        deps.secretStore,
                        run,
                        provider,
                        modelId,
                      )
                    )?.id,
                },
                { userId: run.userId, spaceId: run.spaceId },
                mainRunModel,
              ));
        const sourceMessage =
          (run.trigger === "user" || run.trigger === "follow_up") && run.sourceMessageId
            ? await deps.prisma.message.findUnique({
                where: { id: run.sourceMessageId },
                select: { clientNonce: true, role: true, blocks: true, threadId: true },
              })
            : null;
        // Calls carry no schema flag: the sending client encodes them in the clientNonce.
        const sourceClientNonce = sourceMessage?.clientNonce ?? null;
        // A follow-up can be queued by a bot (group handoffs); only the user's own counts.
        const ownerStartedRun =
          !colleagueGroupRun && isOwnerStartedRun(run.trigger, sourceMessage?.role === "user");
        // A hang-up run has no source message: its own nonce carries the call it closes.
        const callEndRun = run.trigger === "call_end";
        const callClientNonceForRun = callEndRun ? run.clientNonce : sourceClientNonce;
        const voiceCall = callEndRun || isCallClientNonce(sourceClientNonce);
        const acceptsImages =
          deps.runtime.describe().capabilities.scripted ||
          modelSeesImages ||
          Boolean(computerModel || checkpointModelResolver);
        const graphicalToolsAllowed = graphical && acceptsImages && !heldForTakeover;
        const pageBrowserAllowed =
          graphical && browser.describe().capabilities.page && !heldForTakeover;
        const effectiveBotDisabledBuiltinTools = [
          ...(bot.disabledBuiltinTools ?? []),
          ...(assistantConfig?.disabledBuiltinTools ?? []),
        ];
        const disabledBuiltinTools = disabledBuiltinToolSet(effectiveBotDisabledBuiltinTools);
        const userComputerOwnerId = userComputerOwner({
          trigger: run.trigger,
          sourceRole: sourceMessage?.role,
          messagingChannelRun: nonOwnerChatRun,
          runUserId: run.userId,
          botUserId: bot.userId,
        });
        let userComputer: UserComputerState;
        let userComputerScreen = false;
        if (
          userComputerOwnerId &&
          computerAccess === "full" &&
          deps.userDevices &&
          !disabledBuiltinTools.has(USER_COMPUTER_SHELL_TOOL)
        ) {
          const device = await deps.userDevices.connected(userComputerOwnerId).catch(() => null);
          if (device) {
            userComputer = "connected";
            // The macOS and Windows desktops fetch a screen driver; Linux has none yet.
            userComputerScreen = device.platform === "darwin" || device.platform === "win32";
          } else if (await deps.userDevices.pairedSince(userComputerOwnerId).catch(() => null)) {
            // Only someone who has paired a desktop is told it is offline; for everyone
            // else the line only invites the bot to ask for an app they never use.
            userComputer = "offline";
          }
        }
        const outlookConnected = Boolean(
          context.connectedConnections?.some(
            (connection) =>
              connection.connectorId === "microsoft" && connection.externalId === OUTLOOK_PROVIDER,
          ),
        );
        const outlookFiling =
          ownerFeatures.outlookFiling &&
          ownersPrivateChat &&
          !nonOwnerChatRun &&
          outlookConnected &&
          (await loadFilingProfile(deps.prisma, { spaceId: run.spaceId, userId: run.userId })
            .then((profile) => profile.settings.enabled)
            .catch(() => false));
        const builtins = [
          ...selectBuiltinToolsForRun({
            ticketBoardEnabled: deps.ticketBoardEnabled,
            personalTodos: ownersPrivateChat,
            phoneCallsEnabled: deps.phoneCallsEnabled,
            historyRetrievalEnabled: contextStrategy !== "current",
            graphicalToolsAllowed,
            pageBrowserAllowed,
            groupId: thread.groupId,
            trigger: run.trigger,
            semanticMemoryEnabled,
            semanticMemoryForgets: Boolean(semanticMemory?.forget),
            mediaImagesEnabled: Boolean(deps.artifacts && mediaGeneration?.capabilities.images),
            cloudAgentEnabled: cloudAgentsEnabled(
              cloudAgent,
              run.spaceId,
              ownerFeatures.cursorAgents,
            ),
            paymentWalletEnabled,
            messagingChannelRun: nonOwnerChatRun,
            sharedConversation,
            voiceCall,
            // Every member already got a message that names nobody, so a handoff only repeats it.
            disabledBuiltinTools: groupReplyOptional
              ? [...effectiveBotDisabledBuiltinTools, "handoff_to_bot"]
              : effectiveBotDisabledBuiltinTools,
            fleetManagement: bot.fleetManagement,
            followUpFromUser: sourceMessage?.role === "user",
            userComputer: userComputer === "connected",
            userComputerScreen,
            // The document runners keep the file tools and ocsc when company computers are off.
            computersEnabled:
              !ownerIsolated && (companyFeatures().computers || computerAccess !== "none"),
            computerAccess,
            documentsApart: documentsApart && Boolean(runToolRunner),
            conversationFiles: conversationFiles.size > 0,
            myDocuments: Boolean(artifacts) && !nonOwnerChatRun && !runFolder,
            conversationFileSearch,
            connectedAppsEnabled: ownerFeatures.connectedApps,
            mcpServersEnabled: ownerFeatures.mcpServers,
            routinesEnabled: ownerFeatures.routines,
            evolvePluginsEnabled:
              !ownerIsolated && Boolean(deps.evolvePlugins) && ownerFeatures.evolvePlugins,
            evolveKnowledgeEnabled:
              !ownerIsolated && Boolean(deps.evolvePlugins && bot.evolveAssistantId),
            evolveInfographicsEnabled: !ownerIsolated && Boolean(deps.evolvePlugins),
            evolveProfileEnabled: !ownerIsolated && Boolean(deps.evolvePlugins),
            pluginBranchImportEnabled:
              !ownerIsolated &&
              Boolean(deps.evolvePlugins?.repo) &&
              ownerFeatures.cursorAgents &&
              cloudAgentsEnabled(cloudAgent, run.spaceId, ownerFeatures.cursorAgents),
            outlookDrafts:
              ownerFeatures.outlookSend &&
              ownersPrivateChat &&
              !nonOwnerChatRun &&
              outlookConnected,
            outlookFiling,
          }),
          // Cross-owner agent connections only exist for chat-linked bots.
          ...(hasMessagingIdentity &&
          bot.crossSpaceCommunication === true &&
          !isBackgroundRunTrigger(run.trigger) &&
          run.trigger !== "created"
            ? agentConnectionTools.filter((tool) => !disabledBuiltinTools.has(tool.name))
            : []),
        ];
        // Anyone besides the owner in the conversation (a colleague, a channel, team chat) sees the
        // reply, so none of those turns reaches the owner's tools or connected apps.
        const strategicBuiltins = filterStrategicInitiativeTools(
          nonOwnerChatRun
            ? builtins.filter((tool) => !COLLEAGUE_BLOCKED_TOOLS.has(tool.name))
            : builtins,
          { trigger: run.trigger, clientNonce: run.clientNonce },
        );
        const offersBuiltin = (name: string) =>
          strategicBuiltins.some((tool) => tool.name === name) && !disabledBuiltinTools.has(name);
        const conversationFilesPrompt = [
          offersBuiltin("fetch_file")
            ? earlierThreadFilesInstruction(earlierThreadFiles, earlierThreadFileCount, {
                canList: offersBuiltin("list_conversation_files"),
              })
            : "",
          offersBuiltin("note_file") && conversationFiles.size ? FILE_NOTES_INSTRUCTION : "",
          offersBuiltin("search_conversation_files") ? CHAT_FILE_SEARCH_INSTRUCTION : "",
        ]
          .filter(Boolean)
          .join("\n\n");
        const agentDisabledEvolveTools = new Set(assistantConfig?.disabledEvolveTools ?? []);
        const exposedConnectorTools = nonOwnerChatRun
          ? []
          : discovered.filter(
              (tool) =>
                !builtinAgentTools.some((builtin) => builtin.name === tool.name) &&
                !sendsOutlookMail(tool.name) &&
                !(
                  tool.name.startsWith("mcp__evolve__") &&
                  agentDisabledEvolveTools.has(tool.name.slice("mcp__evolve__".length))
                ),
            );
        const strategicConnectorTools = filterStrategicInitiativeTools(exposedConnectorTools, {
          trigger: run.trigger,
          clientNonce: run.clientNonce,
        });
        const connectorTools = new Map(
          strategicConnectorTools.map((tool) => [tool.name, tool] as const),
        );
        const trustLoaders = createRunTrustLoaders(deps, {
          run,
          runId,
          botId: bot.id,
          taskPrompt: task.prompt,
          ownerStartedRun,
          messagingChannelRun: nonOwnerChatRun,
          sourceMessage,
          connectedPlugins,
        });
        // Outbound destinations this run may reach without asking. See outboundSiteGate and
        // connectorReadRequiresApproval; approvals from earlier attempts are read back from effects.
        const searchResultUrls = new Set<string>();
        const initiallyTainted =
          !ownerStartedRun || Boolean(turnCheckpoint) || Boolean(checkpointLoadError);
        // The creation intro asks what the bot is for and may show a connect card
        // (see selectBuiltinToolsForRun). It gets no connector tools until the app is connected.
        const tools =
          run.trigger === "created"
            ? strategicBuiltins
            : [...strategicBuiltins, ...strategicConnectorTools];
        const taskCatalogInstruction = tools.some((tool) => tool.name === "task_catalog")
          ? TASK_CATALOG_GUIDANCE
          : undefined;
        const approvedEffects = await deps.prisma.externalEffect.findMany({
          where: { runId, status: "approved" },
          orderBy: APPROVED_EFFECT_REPLAY_ORDER,
          select: { kind: true, request: true, idempotencyKey: true },
        });
        const approvedEffectReplays = createApprovedEffectReplayQueue(approvedEffects);
        // Instructions name only the tools this person's computer access allows.
        const instructionDisabledTools = new Set([
          ...disabledBuiltinTools,
          ...[...BUILTIN_AGENT_TOOL_NAMES].filter((name) =>
            computerAccessRefusal(name, computerAccess),
          ),
        ]);
        const baseComputerInstruction = persistentComputerInstruction({
          heldForTakeover,
          graphicalToolsAllowed,
          graphical,
          disabled: instructionDisabledTools,
        });
        const dockerToolInstruction = dockerComputerToolInstruction(
          computerKind,
          instructionDisabledTools,
        );
        const hostEnvironment =
          computerKind && usesNativeShell(computerKind)
            ? await deps.sandbox
                .environment?.(
                  {
                    id: storedComputer.providerRef ?? storedComputer.id,
                    botId: storedComputer.homeKey,
                    kind: computerKind as ComputerRef["kind"],
                    providerRef: storedComputer.providerRef ?? "",
                  },
                  {
                    ...context,
                    signal: AbortSignal.any([context.signal, AbortSignal.timeout(2000)]),
                  },
                )
                .catch(() => undefined)
            : undefined;
        const hostShell = hostEnvironment
          ? `Home: ${JSON.stringify(hostEnvironment.home)}. Shell: ${JSON.stringify(hostEnvironment.shell)}. The shell tool executes commands with that shell. Use its native syntax, paths and installed tools; do not assume Linux or bash.`
          : undefined;
        const hostInstruction = !hostEnvironment
          ? undefined
          : computerKind === "wuying"
            ? `Commands run on a Windows cloud computer. ${hostShell} Files outside the agent workspace can be accessed through commands. The screen shows the Windows desktop; use the graphical tools for apps without a command line.`
            : `Commands run on the user's ${hostEnvironment.platform} computer with their account permissions. ${hostShell} Local files outside the agent workspace can be accessed through commands. App launching is available through OS commands; graphical screen control is unavailable.`;
        const computerInstruction =
          computerAccess !== "full"
            ? limitedComputerInstruction(
                computerAccess,
                runFolder ? (nonOwnerChatRun ? "colleague" : "owner") : undefined,
                personAccess === "none",
              )
            : [
                "Use the computer only when the task needs files, commands, a browser, or an installed application. Answer directly from the conversation when sufficient; use connected tools for app data. A website with no connected app is still yours to use in the computer's browser, now and in scheduled routines, so a missing connection alone is never a reason to decline. Do not inspect the computer just to prepare for an unrelated task. If what you are about to buy, send or submit differs from what the user confirmed, such as a changed item or total, show the difference and confirm again first.",
                hostInstruction
                  ? `${baseComputerInstruction} ${hostInstruction}`
                  : dockerToolInstruction
                    ? `${baseComputerInstruction} ${dockerToolInstruction}`
                    : baseComputerInstruction,
                diskNoteInstruction(storedComputer),
                documentsApart && runToolRunner ? DOCUMENTS_APART_INSTRUCTION : undefined,
              ]
                .filter(Boolean)
                .join(" ");
        const workspaceInstruction = runFolder
          ? "Relative file paths start in this conversation's own folder."
          : computerAccess === "none"
            ? ""
            : computerMode === "team"
              ? `Your Team Computer home is ${teamBotWorkspaceDirectory(bot.id)}. Relative file paths and shell working directories start there. Put intentionally shared work under shared/. Other agents' folders are visible under agents/; treat them as their working areas.`
              : "This entire computer workspace is your private home. Relative file paths and shell working directories start at its root.";

        const reply = await createReplyState(deps, run, runSecrets);
        const script = scripted ? inferScript(task.prompt, takeoverResume?.checkpoint) : undefined;
        const state: RunState = {
          lease,
          computerUse,
          runningHelpers,
          reply,
          approval: { pausePending: false, request: undefined },
          effects: {
            counts: new Map(),
            occurrences: [],
            restoredPending: undefined,
            consumedIds: new Set(),
            pendingTurnCheckpoints: new Map(),
            storedTurnCheckpoint,
          },
          screen: { lastFrameId: undefined, unchangedVisualStreak: { count: 0 } },
          toolCallStreak: { key: undefined, count: 0 },
          overLimitActionCalls: 0,
          toolResults: new Map(),
          tainted: initiallyTainted,
          ownerSettingsRefused: false,
          // A resumed turn replaces this with the baseline its saved prompt was built from.
          ownInstructionsBaseline: bot.instructions ?? "",
          earlierAttempt: undefined,
          walletHosts: new Set(),
          handedOff: false,
          terminalCheckpointComplete: false,
          documents: { made: [], attached: false },
        };
        const { effects } = state;
        /** Fleet tools take every scope from the run, never from arguments. */
        const fleetRun: FleetRun = {
          spaceId: run.spaceId,
          userId: run.userId,
          botId: bot.id,
          groupId: thread.groupId ?? null,
          threadId: thread.id,
          runId,
        };

        const ctx: RunContext = {
          deps,
          providers: { web, mediaGeneration, browser, cloudAgent },
          run,
          runId,
          ownerIsolated,
          workerId,
          fence,
          attempt,
          bot,
          thread,
          task,
          context,
          abortController: runAbortController,
          fleetRun,
          secrets: runSecrets,
          source: {
            ownerStartedRun,
            messagingChannelRun: nonOwnerChatRun,
            channelId,
            historySearchBeforeSeq,
            myChatsAllowed: historyMyChatsAllowed(
              run,
              sourceMessage,
              sharedConversation ||
                Boolean(
                  channelId ||
                    thread.externalConversationId ||
                    messagingChannelId(sourceMessage?.blocks as MessageBlock[] | undefined),
                ),
            ),
            voiceCall,
            callEndRun,
            callClientNonce: callClientNonceForRun,
            peerMessage,
            peerBotUserId,
            userComputerOwner: userComputerOwnerId,
          },
          computer: {
            stored: storedComputer,
            kind: computerKind,
            mode: computerMode,
            lease: computerLease,
            lazy: runComputer,
            get: getRunComputer,
            checkpoint: workspaceCheckpoint,
            hostEnvironment,
            graphical,
            graphicalToolsAllowed,
            pageBrowserAllowed,
            acceptsImages,
            heldForTakeover,
            access: computerAccess,
            computerOff: personAccess === "none",
            folder: runFolder,
            runner:
              computerAccess === "full" && !runFolder && !documentsApart
                ? undefined
                : runToolRunner,
            documents: runToolRunner,
            documentsApart: !runnerSharesHome,
            officeDocuments: [
              ...new Map(
                [...currentTurnFiles, ...recentThreadFiles, ...conversationFiles.values()].map(
                  (file) => [file.path, file],
                ),
              ).values(),
            ].flatMap(({ name, path, mimeType }) => {
              const program = officeProgram(name, mimeType);
              return program ? [{ name, path, program }] : [];
            }),
            conversationFiles,
            studioDocument,
          },
          tools: {
            offered: tools,
            builtins: strategicBuiltins,
            connector: connectorTools,
            disabled: disabledBuiltinTools,
            connectedPlugins,
            approvedReplays: approvedEffectReplays,
          },
          trust: { ...trustLoaders, searchResultUrls },
          memory: { semantic: semanticMemory, scope: memoryScope },
          scripted,
          script,
          allowSilentEmptyRun,
          groupReplyOptional,
          emptyResponseText,
          state,
          settleRunningHelpers: settleHelpers,
          stopHeartbeatAfterCompletion,
        };
        const pluginLine =
          connectedPlugins.length > 0
            ? `Connected plugins: ${connectedPlugins.map((row) => `${row.displayName} (${row.connectorId}:${row.provider})`).join(", ")}. Prefer those plugin tools over the computer browser or web search when reading app data (repos, releases, mail, calendar, and similar).`
            : "No plugins are connected yet.";
        const runSavedSkills = nonOwnerChatRun ? [] : savedSkills;
        const runAgentSkills = nonOwnerChatRun
          ? sharedAgentSkillRecords(bot.evolveAssistantId, { isolated: ownerIsolated })
          : applyAssistantSkillPolicy(agentSkills, bot.evolveAssistantId, {
              isolated: ownerIsolated,
            });
        const requiredSkillsInstruction = formatRequiredSkillsInstruction(
          resolveAssistantRequiredSkills(bot.evolveAssistantId, { isolated: ownerIsolated }),
        );
        const assistantStandingInstructions = ownerIsolated
          ? undefined
          : assistantConfig?.standingInstructions?.trim() || undefined;
        const taughtSkillIndex = runSavedSkills.slice(0, 20);
        const taughtSkillsLine =
          taughtSkillIndex.length > 0
            ? `Saved taught skills:\n${taughtSkillIndex
                .map((skill) => {
                  const playbook = parsePlaybook(skill.playbook);
                  const name = skill.name || skill.goal.slice(0, 80);
                  return `- ${name}: ${playbook.whenToUse || skill.goal}`;
                })
                .join(
                  "\n",
                )}\nWhen the user asks to run a taught skill by name, follow that skill's playbook exactly. The full playbook is included in the user task when they invoke it.`
            : undefined;
        const agentSkillsLine = formatSkillsCatalogInstruction(runAgentSkills);
        const missingImagesInstruction = missingTurnImagesInstruction(
          turnBlocks,
          currentTurnImages,
        );
        const taskPrompt = expandSkillReferencesInPrompt(
          [task.prompt, attachedFilesPrompt, conversationFilesPrompt, missingImagesInstruction]
            .filter(Boolean)
            .join("\n\n"),
          runAgentSkills,
        );
        const invokedSkill = runSavedSkills.find((skill) =>
          promptInvokesSkill(taskPrompt, skill.name || skill.goal),
        );
        const basePrompt = invokedSkill
          ? `${formatSkillRunPrompt(
              invokedSkill.name || invokedSkill.goal.slice(0, 80),
              parsePlaybook(invokedSkill.playbook),
            )}\n\n${taskPrompt}`
          : taskPrompt;
        if (turnCheckpoint) {
          turnCheckpoint = restoreTurnCheckpointEffects(
            ctx,
            turnCheckpoint,
            {
              provider: runModelProvider,
              id: runModelId,
            },
            savedComputerMode?.mode,
          );
          if (checkpointModelResolver && !turnCheckpoint)
            throw new Error(
              "Pinned computer mode checkpoint cannot resume with the available tools",
            );
        }
        const approvalContinuation = turnCheckpoint
          ? undefined
          : buildApprovalContinuation(
              approvedEffects,
              (request) => redactSecrets(JSON.stringify(request), runSecrets),
              { exposedToolNames: new Set(partitionTools(tools).listed.map((tool) => tool.name)) },
            );
        const replyContext = await loadReplyContext(deps.prisma, thread.id, run.sourceMessageId);
        let userTimeZone: string | null | undefined;
        let ownerEmail: string | undefined;
        try {
          const owner = await deps.prisma.user.findUnique({
            where: { id: run.userId },
            select: { timezone: true, email: true, emailVerified: true, isolated: true },
          });
          userTimeZone = owner?.timezone;
          ownerEmail =
            ownerIsolated || owner?.isolated ? undefined : (provenEmail(owner) ?? undefined);
        } catch {
          // Timezone is optional context; a lookup failure must not prevent a run.
        }
        // The owner's Evolve CV; a colleague's, outside chat's, or isolated turn must not see it.
        const personContext =
          nonOwnerChatRun || ownerIsolated || !ownerEmail
            ? undefined
            : await evolvePersonContext(deps.evolvePlugins, ownerEmail);
        let lateRoutineNote: string | undefined;
        const lateSince = current.lateSince ?? firstLateSince;
        if (lateSince && run.routineId) {
          try {
            const routine = await deps.prisma.routine.findUnique({
              where: { id: run.routineId },
              select: { timezone: true },
            });
            if (routine)
              lateRoutineNote = lateRoutineRunInstruction(
                lateSince,
                executionStartedAt,
                routine.timezone,
              );
          } catch {
            // Lateness is optional context; a lookup failure must not prevent a run.
          }
        }
        const prompt = [
          replyContext,
          run.trigger === "reaction" && replyContext ? undefined : basePrompt,
          takeoverResume?.promptNote,
          approvalContinuation,
          // A hang-up turn is read, not heard: no spoken-reply constraint.
          voiceCall && !callEndRun ? voiceCallInstruction(disabledBuiltinTools) : undefined,
          // Per-turn, not in the system prompt: the timestamp changes every call and would break the cacheable prefix.
          formatCurrentTimeInstruction(new Date(), userTimeZone),
          lateRoutineNote,
        ]
          .filter(Boolean)
          .join("\n\n");
        const historicalContext: AgentRunRequest["history"] = [];
        if (compactedHistory.usedLocalSummary && compactedHistory.summary) {
          historicalContext.push({
            role: "user",
            content: redactSecrets(
              formatCompactedSummary(compactedHistory.summary, thread.historyCompactedUpToSeq!),
              runSecrets,
            ),
          });
        }
        if (recalledMemory) {
          historicalContext.push({
            role: "user",
            content: redactSecrets(recalledMemory, runSecrets),
          });
        }
        const modelImageBudget =
          resolved.maxImagesPerPrompt === undefined
            ? undefined
            : Math.max(0, resolved.maxImagesPerPrompt - (currentTurnImages?.length ?? 0));
        // A text-only model keeps the [image:] marker. Putting image parts in
        // history makes the provider reject a follow-up that used to be text.
        const historyWithImages = modelSeesImages
          ? await withRecentTurnImages(deps, history, historyMessages, context, {
              skipMessageId: currentTurnMessage?.id,
              maxImages: modelImageBudget,
            })
          : history;
        const runtimeHistory = [...historicalContext, ...historyWithImages];
        // Without a roster a bot only knows the bots it spawned itself.
        const [teammates, groupDirectory] = await Promise.all([
          thread.groupId
            ? []
            : deps.prisma.bot.findMany({
                where: {
                  spaceId: run.spaceId,
                  userId: run.userId,
                  archivedAt: null,
                  id: { not: bot.id },
                  thread: { isNot: null },
                },
                select: { id: true, name: true, description: true },
                orderBy: { createdAt: "asc" },
                take: BOT_DIRECTORY_LIMIT,
              }),
          !thread.groupId ? loadBotGroupDirectory(deps.prisma, run) : undefined,
        ]);
        const botDirectory =
          [renderBotDirectory(teammates), groupDirectory].filter(Boolean).join("\n\n") || undefined;

        if (heldForTakeover) {
          const releasedCheckpoint = takeoverCheckpointOf(
            (
              await deps.prisma.run.findUnique({
                where: { id: runId },
                select: { checkpoint: true },
              })
            )?.checkpoint,
          );
          if (releasedCheckpoint) {
            await requeueComputerRun(deps, runId, workerId, fence, releasedCheckpoint, false);
            return;
          }
        }

        // Stop during setup must not still open the model. A reclaimed lease can
        // leave status "running" under a new owner, and the stream loop only
        // notices cancellation after the provider request has started.
        const beforeModel = await deps.prisma.run.findUnique({
          where: { id: runId },
          select: { status: true, leaseOwner: true, leaseFence: true },
        });
        if (
          !mayOpenModelStream(
            beforeModel,
            workerId,
            fence,
            !lease.valid || Boolean(runAbortController?.signal.aborted),
          )
        ) {
          return;
        }

        const verbatimMcpServers = await verbatimMcpServersForRun(deps.prisma, {
          botId: bot.id,
          spaceId: run.spaceId,
          userId: run.userId,
        });
        // The running model is not its own backup, unless another account serves it.
        const fallbackModels = (await loadBackups()).filter(
          (candidate) =>
            !backupsUnavailable.has(candidate) &&
            (candidate.provider !== runModelProvider ||
              candidate.modelId !== runModelId ||
              (candidate.credentialId !== undefined &&
                candidate.credentialId !== mainRunModel.connectionId)),
        );
        const fallbackKey = (provider: string, modelId: string, credentialId?: string | null) =>
          JSON.stringify([provider, modelId, credentialId ?? null]);
        const fallbackModelKeys = new Set(
          fallbackModels.map((candidate) =>
            fallbackKey(candidate.provider, candidate.modelId, candidate.credentialId),
          ),
        );
        const fallbackModelIds = new Set(
          fallbackModels.map((candidate) => fallbackKey(candidate.provider, candidate.modelId)),
        );
        // Provider kind and model id only: custom endpoints are identified by kind, never host.
        const activeModel = { "model.provider": runModelProvider, "model.id": runModelId };
        // Shutdown must not finalize the attempt. The finally block queues the run
        // when this worker still owns it.
        const interruptedByShutdown = async () => {
          if (!deps.shutdownSignal?.aborted) return false;
          if (!ctx.state.terminalCheckpointComplete) {
            await ctx.computer.checkpoint.flush().catch(() => undefined);
          }
          return true;
        };

        try {
          if (checkpointLoadError) throw checkpointLoadError;
          const runtimeEvents = deps.runtime.run(
            {
              botId: bot.id,
              verbatimMcpServers,
              threadId: thread.id,
              runId,
              routineId: run.routineId,
              sourceMessageId: run.sourceMessageId,
              onUsage: async (event) => {
                await recordUsage(deps.prisma, event, {
                  spaceId: run.spaceId,
                  botId: bot.id,
                  userId: run.userId,
                  runId,
                  parentRunId: runId,
                  operationId: runId,
                });
              },
              prompt,
              ...(speakers &&
              (run.trigger === "user" ||
                (run.trigger === "follow_up" && sourceMessage?.role === "user"))
                ? { promptSpeaker: USER_SPEAKER }
                : {}),
              // Keep an explicit executor override, but let the runtime select
              // cache-aware context for connections declaring a cache window.
              contextStrategy: deps.contextStrategy,
              instructions: userTurnInstructions({
                botInstructions: runIdentityInstruction(bot, run.trigger),
                assistantStandingInstructions,
                requiredSkillsInstruction,
                personContext,
                groupContext: groupReplyOptional
                  ? [groupContext, GROUP_UNADDRESSED_REPLY_GUIDANCE].filter(Boolean).join("\n")
                  : groupContext,
                messagingContext,
                redactedMemoryContext: memoryContext
                  ? redactSecrets(memoryContext, runSecrets)
                  : undefined,
                redactedScratchpadContext: scratchpadContext
                  ? redactSecrets(scratchpadContext, runSecrets)
                  : undefined,
                redactedTicketContext: ticketContext
                  ? redactSecrets(ticketContext, runSecrets)
                  : undefined,
                hasHistoricalContext: historicalContext.length > 0,
                historyRetrievalEnabled: contextStrategy !== "current",
                computerInstruction,
                pageBrowserAllowed,
                taskCatalogInstruction,
                workspaceInstruction,
                agentEnvironmentInstruction,
                botDirectory,
                pluginLine,
                agentSkillsLine,
                taughtSkillsLine,
                replyGuidance: runReplyGuidance(run.trigger),
                disabledBuiltinTools: isStrategicInitiativeRun(run)
                  ? new Set(
                      builtinAgentTools
                        .map((tool) => tool.name)
                        .filter((name) => !strategicBuiltins.some((tool) => tool.name === name)),
                    )
                  : instructionDisabledTools,
                offeredFleetTools: offeredFleetTools(strategicBuiltins),
                followUpsOffered: followUpsOffered(strategicBuiltins, ownerStartedRun),
                evolvePluginsOffered: evolvePluginsOffered(strategicBuiltins),
                freshDirectConversation:
                  !sharedConversation &&
                  !thread.groupId &&
                  run.trigger === "user" &&
                  historicalContext.length === 0 &&
                  !history.some((entry) => entry.id !== run.sourceMessageId),
                userComputer,
              })
                .filter((instruction): instruction is string => Boolean(instruction))
                .join("\n\n"),
              history: runtimeHistory,
              currentTurnImages,
              currentRunRequiresImageInput,
              currentTurnImageFileFallback: Boolean(
                currentTurnImages?.length &&
                  currentTurnFiles.length &&
                  !turnBlocks?.some(
                    (block) => block.kind === "image" && block.imageHandling === "confirm",
                  ),
              ),
              tools,
              model: mainRunModel,
              computerModel,
              fallbackModels: fallbackModels.map(({ provider, modelId, credentialId }) => ({
                provider,
                id: modelId,
                ...(credentialId ? { connectionId: credentialId } : {}),
              })),
              resolveFallbackModel:
                checkpointModelResolver || fallbackModelKeys.size
                  ? async (provider, modelId, connectionId) => {
                      if (checkpointModelResolver?.has(provider, modelId, connectionId))
                        return checkpointModelResolver(provider, modelId, connectionId);
                      const key = fallbackKey(provider, modelId, connectionId);
                      if (!fallbackModelKeys.has(key))
                        throw new Error("Backup model is not selected");
                      const choice = fallbackModels.find(
                        (candidate) =>
                          fallbackKey(
                            candidate.provider,
                            candidate.modelId,
                            candidate.credentialId,
                          ) === key,
                      );
                      if (choice && companyBackups.has(choice)) {
                        return {
                          provider,
                          id: modelId,
                          ...resolvedModelRunFields(await resolveCompanyBackup(choice)),
                          thinkingLevel: (choice.thinkingLevel ??
                            null) as AgentRunRequest["model"]["thinkingLevel"],
                        };
                      }
                      return resolveConnectedModel(
                        { userId: run.userId, spaceId: run.spaceId },
                        provider,
                        modelId,
                        (values) => runSecrets.push(...values),
                        true,
                        choice?.thinkingLevel ?? null,
                        connectionId,
                      );
                    }
                  : undefined,
              onModelChange: async (provider, modelId, computerMode) => {
                const roleModel =
                  [mainRunModel, computerModel].some(
                    (model) => model?.provider === provider && model.id === modelId,
                  ) || checkpointModelResolver?.hasModel(provider, modelId);
                if (!roleModel && !fallbackModelIds.has(fallbackKey(provider, modelId))) {
                  throw new Error("Model is not selected");
                }
                // The run's model is what retries and pins rerun; computer mode is a detour from it.
                if (!computerMode) {
                  const updated = await deps.prisma.run.updateMany({
                    where: {
                      id: runId,
                      status: "running",
                      leaseOwner: workerId,
                      leaseFence: fence,
                    },
                    data: { modelProvider: provider, modelId },
                  });
                  if (updated.count !== 1) {
                    throw new Error("Run lease was lost before the backup model could be used");
                  }
                }
                activeModel["model.provider"] = provider;
                activeModel["model.id"] = modelId;
              },
              resumeFromCheckpoint: takeoverResume?.checkpoint,
              turnCheckpoint,
              onCheckpoint: async (capture, executionId) => {
                effects.pendingTurnCheckpoints.set(executionId, capture);
              },
              resumeToolResult: {
                content: [{ type: "text", text: takeoverResume?.promptNote ?? taskPrompt }],
              },
              script,
              allowSilentEmpty: allowSilentEmptyRun,
              emptyResponseText,
              executeTool: scripted
                ? undefined
                : (name, args, executionId, route, observer) =>
                    applyTool(ctx, name, args, executionId, route, observer),
              resolveModel: scripted
                ? undefined
                : (provider, modelId) =>
                    resolveConnectedModel(run, provider, modelId, (values) =>
                      runSecrets.push(...values),
                    ),
              onToolCompleted: (completion) => {
                if (effects.restoredPending?.executionId === completion.executionId)
                  effects.restoredPending = undefined;
                if (!completion.paused)
                  effects.pendingTurnCheckpoints.delete(completion.executionId);
                const audited = appendToolCompletionAudit(
                  deps,
                  {
                    spaceId: run.spaceId,
                    threadId: thread.id,
                    botId: bot.id,
                    runId,
                  },
                  completion,
                  runSecrets,
                );
                state.toolResults.set(
                  completion.executionId,
                  toolResultFingerprint(completion.result, completion.error),
                );
                return audited;
              },
              claimSteering: (seenIds) =>
                claimRunSteering(
                  deps,
                  {
                    threadId: thread.id,
                    botId: bot.id,
                    runId,
                    leaseOwner: workerId,
                    leaseFence: fence,
                  },
                  seenIds,
                  context,
                  pendingTurnFiles,
                  {
                    messageId: currentTurnMessage?.id,
                    hasImages: Boolean(currentTurnImages?.length),
                  },
                ),
              unsentDocuments: () => (state.documents.attached ? [] : state.documents.made),
            },
            context,
          );
          if (await consumeRunEvents(ctx, runtimeEvents)) return;
          if (await interruptedByShutdown()) return;
          await completeRun(ctx);
        } catch (turnError) {
          if (await interruptedByShutdown()) return;
          let caughtError = turnError;
          if (handoffEndedTurn(state, caughtError)) {
            try {
              await completeRun(ctx);
              return;
            } catch (completionError) {
              caughtError = completionError;
            }
          }
          await failRun(ctx, caughtError, {
            ownCredential: resolved.ownCredential,
            active: activeModel,
          });
        }
      } catch (setupError) {
        // An abort while stopping is not a setup failure, and must not spend the
        // retry budget that eventually fails the run.
        if (deps.shutdownSignal?.aborted) return;
        const computerBusy = setupError instanceof ComputerBusyError;
        const retryForever = computerBusy || isTooManyDatabaseConnections(setupError);
        const setupMessage = redactSecrets(userRunError(setupError), runSecrets);
        const reportedSetupError = sanitizedError(setupError, (text) =>
          redactSecrets(text, runSecrets),
        );
        // An outage at the computer provider is retried like any setup failure, but is not a
        // Rakazo bug to report.
        const providerOutage =
          setupError instanceof SandboxUnavailableError ||
          setupError instanceof SandboxUnresponsiveError;
        // A lost lease aborted setup on purpose; whatever that interrupted is not a failure.
        if (providerOutage || !lease.valid) {
          getLogger().warn("run setup failed", { error: reportedSetupError });
        } else if (!computerBusy) {
          getLogger().error("run setup failed", reportedSetupError);
        }
        const priorFailures = retryForever ? 0 : await setupFailureStreak(deps.prisma, runId);
        // The job reconciler re-enqueues a queued run whose job ran out of attempts, so a
        // setup that fails every time would retry forever. End the run instead.
        if (!retryForever && priorFailures >= RUN_SETUP_FAILURE_LIMIT - 1) {
          const bot = await deps.prisma.bot.findUnique({
            where: { id: run.botId },
            select: { name: true },
          });
          await failRunBeforeTurn(
            deps,
            run,
            bot?.name ?? "",
            { attemptId: attempt.id, workerId, fence },
            setupMessage,
          );
          return;
        }
        const retryDelay = providerOutage
          ? providerOutageRetryDelay(priorFailures)
          : computerRetryDelay(fence);
        // One instant for the run and its wake-up job, so neither runs before the other.
        const retryAt = new Date(Date.now() + retryDelay);
        const released = await writeComputerRunRequeue(
          deps,
          runId,
          workerId,
          fence,
          resumeCheckpoint,
          heldForTakeover,
          retryForever ? null : "Run setup failed; retrying",
          retryAt,
        );
        if (released) {
          await deps.prisma.attempt.update({
            where: { id: attempt.id },
            data: {
              status: "setup_failed",
              error: retryForever ? null : "Run setup failed; retrying",
              finishedAt: new Date(),
            },
          });
          if (retryForever || dispatchHandedOff) {
            await deps.jobs.enqueue({
              ...runContinueJob(runId),
              availableAt: retryAt,
            });
            return;
          }
          throw new Error("Run setup failed; retrying", { cause: reportedSetupError });
        }
      } finally {
        getLogger().info("run.computer", {
          "run.id": runId,
          trigger: run.trigger,
          reason: computerUse.reason,
          tool: computerUse.tool,
          ready: Boolean(computerUse.screenRelease),
        });
        detachShutdown?.();
        clearInterval(heartbeat);
        // This attempt stopped working on the run. Whether it paused, lost the
        // lease, was invalidated by the heartbeat or never finalised, the run
        // row decides whether this worker's run-scoped state may end: a
        // terminal run, or one another worker owns, never resumes here, while a
        // paused or requeued run keeps its sessions for its next attempt. A
        // successful finalisation already ended the state, and the terminal row
        // this reads then only repeats that.
        if (await runEndedForThisWorker(deps.prisma, { runId, leaseOwner: workerId })) {
          endRunConnectorState(runId);
        }
        if (!lease.retainComputer) {
          if (computerUse.screenRelease) {
            const releaseContext = computerUse.screenRelease.keepWarm
              ? { ...computerUse.screenRelease.context, keepScreenWarm: true }
              : computerUse.screenRelease.context;
            await deps.sandbox
              .releaseScreen?.(computerUse.screenRelease.computer, releaseContext)
              .catch(() => undefined);
          }
          await releaseComputerExecutionLease(deps.prisma, computerLease).catch(() => undefined);
          // A stopping process requeues this run instead, which must keep its turn.
          if (!deps.shutdownSignal?.aborted) {
            await startNextWaitingRun(deps, run.botId, runId).catch((error) =>
              getLogger().error("start next waiting run", error),
            );
          }
        }
        if (deps.shutdownSignal?.aborted) {
          // A renewal still in flight must not treat this release as a lost lease.
          lease.completed = true;
          await requeueRunAfterShutdown(deps, runId, workerId, fence).catch((error) =>
            getLogger().error("shutdown run requeue", error),
          );
        }
        await deps.prisma.attempt
          .updateMany({
            where: { id: attempt.id, status: "running" },
            data: { status: "interrupted", finishedAt: new Date() },
          })
          .catch(() => undefined);
        await settleHelpers();
      }
    },
  };
}

/** Whether a run this attempt could not finalize is over for this worker: it
 * reached a terminal state or another worker owns it, so its run-scoped state
 * may end. A run re-claimed by this worker under a newer fence — recovered, or
 * requeued after a pause — keeps its state for its next attempt. */
async function runEndedForThisWorker(
  prisma: ExecutorDeps["prisma"],
  input: { runId: string; leaseOwner: string },
): Promise<boolean> {
  try {
    const run = await prisma.run.findUnique({
      where: { id: input.runId },
      select: { status: true, leaseOwner: true },
    });
    if (!run) return true;
    if (isTerminal(run.status as RunStatus)) return true;
    return run.leaseOwner !== null && run.leaseOwner !== input.leaseOwner;
  } catch {
    // Unknown keeps the state; the connector's idle bound still ends it.
    return false;
  }
}
