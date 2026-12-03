import { ORPCError } from "@orpc/server";
import {
  changeUserTimezone,
  effectiveModelRole,
  hasHostedModelCredits,
  isAutoReviewCheckerConfigured,
  loadUserIncomingCalls,
  PushSessionEndedError,
  settleCallRequest,
} from "@rakazo/adapters";
import type { ActionApprovalRule, Actor, ChatAlert, Me, SettingsScope } from "@rakazo/contracts";
import {
  approvalModeFromPreference,
  approvalPreferenceFromMode,
  callRequestClientNonce,
} from "@rakazo/core";
import { urlSite } from "@rakazo/core/egress";
import {
  auditLogOrganization,
  commitBotUpdate,
  findAutoReviewPreference,
  findDefaultVoiceCredential,
  findModelCredential,
  findModelCredentialById,
  getOrCreateNotificationPreferences,
  isIsolatedUser,
  listApprovalRules,
  listAuditEvents,
  listVoicePreferences,
  lockSpaceSettings,
  newestVoiceCredentialOrder,
  Prisma,
  removeApprovalRule,
  runAsSystem,
  runAsTenant,
  saveApprovalRule,
  saveAutoReviewPreference,
  selectVoicePreference,
  updateNotificationPreferences,
  voicePreferenceTarget,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { createAccessGrant, listAccessGrants, revokeAccessGrant } from "../access-grants.js";
import { isAdmin, requireAdmin } from "../admins.js";
import { aiConsentStatus, allowAiConsent } from "../ai-consent.js";
import {
  dismissAnnouncement,
  listAnnouncements,
  pendingAnnouncements,
  sendAnnouncement,
  withdrawAnnouncement,
} from "../announcements.js";
import type { BillingService } from "../billing.js";
import {
  checkCompanyTools,
  clearCompanyModel,
  companyAdminState,
  listCompanyVault,
  putCompanyVaultItem,
  removeCompanyProviderKey,
  removeCompanyVault,
  requestFileCleanup,
  setCompanyFeatures,
  setCompanyModel,
  setCompanyProviderKey,
  setCompanyThinkingLevel,
  setCompanyTools,
  setComputerAccess,
  setStorageLimit,
  shareCompanyVoice,
} from "../company-admin.js";
import {
  createCompanySkill,
  createDefaultAgent,
  createVectorStore,
  listCompanySkills,
  listDefaultAgents,
  listVectorStoreFiles,
  listVectorStores,
  removeCompanySkill,
  removeDefaultAgent,
  removeVectorStoreFile,
  updateCompanySkill,
  updateDefaultAgent,
  uploadVectorStoreFile,
} from "../company-default-agents.js";
import {
  listLibraryDocuments,
  setDefaultLibraryTemplate,
  setLibraryDocumentAccess,
} from "../company-document-library.js";
import { getEvolveSafeguards, setEvolveSafeguards } from "../company-evolve-safeguards.js";
import { listSharedApps, setSharedAppFrozen } from "../company-shared-apps.js";
import { infrastructure } from "../infrastructure-admin.js";
import { firstModelConnectAnalytics } from "../model-connect-analytics.js";
import { replyFailures } from "../reply-failures-admin.js";
import type { RouterDeps } from "../router.js";
import { withSerializableRetry } from "../serializable-retry.js";
import {
  routineActivity,
  setStaffLimitDefaults,
  setStaffPersonLimits,
  staffLimitsState,
} from "../staff-limits-admin.js";
import { staffSpending } from "../staff-spending.js";
import {
  disconnectVoiceCredential,
  effectiveVoiceCredential,
  listVoiceCatalog,
  loadDefaultVoiceCredential,
  loadVoiceCredential,
  persistVoiceCredential,
  prepareVoice,
  toVoiceCredential,
  toVoiceStatus,
  updateVoiceSpeechModel,
  voiceContext,
  voiceCredentialServer,
  voiceProviderFor,
} from "../voice.js";
import type { RouterContext } from "./context.js";
import { HEARTBEAT_MS, meDto, SESSION_RECHECK_MS } from "./shared.js";

export function accountRoutes(ctx: RouterContext) {
  const { deps, os, authed } = ctx;
  return {
    aiConsent: {
      status: authed.aiConsent.status.handler(({ context, input }) =>
        aiConsentStatus(deps, context.actor, input),
      ),
      allow: authed.aiConsent.allow.handler(({ context, input }) =>
        allowAiConsent(deps, context.actor, input),
      ),
      revoke: authed.aiConsent.revoke.handler(async ({ context, input }) => {
        await deps.prisma.aiDataConsent.deleteMany({
          where: {
            userId: context.actor.userId,
            spaceId: context.actor.spaceId,
            recipientKey: input.key ?? undefined,
          },
        });
        return aiConsentStatus(deps, context.actor);
      }),
    },
    analytics: {
      screen: authed.analytics.screen.handler(async ({ context, input }) => {
        deps.analytics?.capture(context.actor.userId, { name: "screen_viewed", ...input });
        return { ok: true as const };
      }),
    },
    health: os.health.handler(async () => ({ ok: true as const, version: "0.1.0" })),
    me: authed.me.handler(async ({ context }): Promise<Me> => meDto(deps, context.actor)),
    billing: {
      selectFunding: authed.billing.selectFunding.handler(async ({ context, input }) => {
        const billing = requireBilling(deps);
        if (input.funding === "credits") {
          const record = await firstModelConnectAnalytics(deps, context.actor, "credits");
          record(undefined, { name: "model_connect_started" });
        }
        return billing.selectFunding(context.actor, input.funding, input.client, input.interval);
      }),
      purchaseCredits: authed.billing.purchaseCredits.handler(async ({ context, input }) =>
        requireBilling(deps).purchaseCredits(context.actor, input),
      ),
      setMonthlyCredits: authed.billing.setMonthlyCredits.handler(async ({ context, input }) =>
        requireBilling(deps).setMonthlyCredits(context.actor, input.amountCents),
      ),
      status: authed.billing.status.handler(async ({ context, input }) => {
        const billing = requireBilling(deps);
        // A failed claim fails the request, so the client keeps the code and sends it again.
        if (input?.referralCode) await billing.claimReferral(context.actor, input.referralCode);
        return billing.status(context.actor);
      }),
      refresh: authed.billing.refresh.handler(async ({ context }) => {
        const billing = requireBilling(deps);
        await billing.syncForActor(context.actor);
        return billing.status(context.actor);
      }),
      checkout: authed.billing.checkout.handler(async ({ context, input }) =>
        requireBilling(deps).checkout(context.actor, input?.client, input?.interval, input?.tier),
      ),
      portal: authed.billing.portal.handler(async ({ context, input }) =>
        requireBilling(deps).portal(context.actor, input?.client),
      ),
      endTrial: authed.billing.endTrial.handler(async ({ context }) => {
        const billing = requireBilling(deps);
        await billing.endTrial(context.actor);
        return billing.status(context.actor);
      }),
      switchToYearly: authed.billing.switchToYearly.handler(async ({ context }) => {
        const billing = requireBilling(deps);
        await billing.switchToYearly(context.actor);
        return billing.status(context.actor);
      }),
      changeTier: authed.billing.changeTier.handler(async ({ context, input }) => {
        const billing = requireBilling(deps);
        await billing.changeTier(context.actor, input.tier);
        return billing.status(context.actor);
      }),
      claimReferral: authed.billing.claimReferral.handler(async ({ context, input }) => {
        await requireBilling(deps).claimReferral(context.actor, input.code);
        return { ok: true as const };
      }),
    },
    companyAdmin: {
      get: authed.companyAdmin.get.handler(({ context }) => companyAdminState(deps, context.actor)),
      setModel: authed.companyAdmin.setModel.handler(({ context, input }) =>
        setCompanyModel(deps, context.actor, input),
      ),
      clearModel: authed.companyAdmin.clearModel.handler(({ context }) =>
        clearCompanyModel(deps, context.actor),
      ),
      setProviderKey: authed.companyAdmin.setProviderKey.handler(({ context, input }) =>
        setCompanyProviderKey(deps, context.actor, input),
      ),
      removeProviderKey: authed.companyAdmin.removeProviderKey.handler(({ context, input }) =>
        removeCompanyProviderKey(deps, context.actor, input.provider),
      ),
      setThinkingLevel: authed.companyAdmin.setThinkingLevel.handler(({ context, input }) =>
        setCompanyThinkingLevel(deps, context.actor, input.thinkingLevel),
      ),
      setFeatures: authed.companyAdmin.setFeatures.handler(({ context, input }) =>
        setCompanyFeatures(deps, context.actor, input),
      ),
      setTools: authed.companyAdmin.setTools.handler(({ context, input }) =>
        setCompanyTools(deps, context.actor, input),
      ),
      checkTools: authed.companyAdmin.checkTools.handler(({ context }) =>
        checkCompanyTools(deps, context.actor),
      ),
      shareVoice: authed.companyAdmin.shareVoice.handler(({ context, input }) =>
        shareCompanyVoice(deps, context.actor, input),
      ),
      vault: {
        list: authed.companyAdmin.vault.list.handler(({ context }) =>
          listCompanyVault(deps, context.actor),
        ),
        put: authed.companyAdmin.vault.put.handler(({ context, input }) =>
          putCompanyVaultItem(deps, context.actor, input),
        ),
        remove: authed.companyAdmin.vault.remove.handler(({ context, input }) =>
          removeCompanyVault(deps, context.actor, input.name),
        ),
      },
      setComputerAccess: authed.companyAdmin.setComputerAccess.handler(({ context, input }) =>
        setComputerAccess(deps, context.actor, input),
      ),
      setStorageLimit: authed.companyAdmin.setStorageLimit.handler(({ context, input }) =>
        setStorageLimit(deps, context.actor, input),
      ),
      runFileCleanup: authed.companyAdmin.runFileCleanup.handler(({ context }) =>
        requestFileCleanup(deps, context.actor),
      ),
      spending: authed.companyAdmin.spending.handler(({ context, input }) =>
        staffSpending(deps, context.actor.userId, input.period),
      ),
      staffLimits: {
        get: authed.companyAdmin.staffLimits.get.handler(({ context }) =>
          staffLimitsState(deps, context.actor.userId),
        ),
        setDefaults: authed.companyAdmin.staffLimits.setDefaults.handler(({ context, input }) =>
          setStaffLimitDefaults(deps, context.actor.userId, input),
        ),
        setPerson: authed.companyAdmin.staffLimits.setPerson.handler(({ context, input }) =>
          setStaffPersonLimits(deps, context.actor.userId, input),
        ),
      },
      announcements: {
        list: authed.companyAdmin.announcements.list.handler(({ context }) =>
          listAnnouncements(deps, context.actor.userId),
        ),
        send: authed.companyAdmin.announcements.send.handler(({ context, input }) =>
          sendAnnouncement(deps, context.actor.userId, input),
        ),
        withdraw: authed.companyAdmin.announcements.withdraw.handler(({ context, input }) =>
          withdrawAnnouncement(deps, context.actor.userId, input.id),
        ),
      },
      routineActivity: authed.companyAdmin.routineActivity.handler(({ context, input }) =>
        routineActivity(deps, context.actor.userId, input.period),
      ),
      replyFailures: authed.companyAdmin.replyFailures.handler(({ context, input }) =>
        replyFailures(deps, context.actor.userId, input.period),
      ),
      infrastructure: authed.companyAdmin.infrastructure.handler(({ context, input }) =>
        infrastructure(deps, context.actor.userId, input.period),
      ),
      documentLibrary: {
        list: authed.companyAdmin.documentLibrary.list.handler(({ context }) =>
          listLibraryDocuments(deps, context.actor),
        ),
        setAccess: authed.companyAdmin.documentLibrary.setAccess.handler(({ context, input }) =>
          setLibraryDocumentAccess(deps, context.actor, input),
        ),
        setDefaultTemplate: authed.companyAdmin.documentLibrary.setDefaultTemplate.handler(
          ({ context, input }) => setDefaultLibraryTemplate(deps, context.actor, input),
        ),
      },
      evolveSafeguards: {
        get: authed.companyAdmin.evolveSafeguards.get.handler(({ context }) =>
          getEvolveSafeguards(deps, context.actor),
        ),
        set: authed.companyAdmin.evolveSafeguards.set.handler(({ context, input }) =>
          setEvolveSafeguards(deps, context.actor, input),
        ),
      },
      sharedApps: {
        list: authed.companyAdmin.sharedApps.list.handler(({ context }) =>
          listSharedApps(deps, context.actor),
        ),
        setFrozen: authed.companyAdmin.sharedApps.setFrozen.handler(({ context, input }) =>
          setSharedAppFrozen(deps, context.actor, input),
        ),
      },
      skills: {
        list: authed.companyAdmin.skills.list.handler(({ context }) =>
          listCompanySkills(deps, context.actor),
        ),
        create: authed.companyAdmin.skills.create.handler(({ context, input }) =>
          createCompanySkill(deps, context.actor, input),
        ),
        update: authed.companyAdmin.skills.update.handler(({ context, input }) =>
          updateCompanySkill(deps, context.actor, input),
        ),
        remove: authed.companyAdmin.skills.remove.handler(({ context, input }) =>
          removeCompanySkill(deps, context.actor, input.id),
        ),
      },
      defaultAgents: {
        list: authed.companyAdmin.defaultAgents.list.handler(({ context }) =>
          listDefaultAgents(deps, context.actor),
        ),
        create: authed.companyAdmin.defaultAgents.create.handler(({ context, input }) =>
          createDefaultAgent(deps, context.actor, input),
        ),
        update: authed.companyAdmin.defaultAgents.update.handler(({ context, input }) =>
          updateDefaultAgent(deps, context.actor, input),
        ),
        remove: authed.companyAdmin.defaultAgents.remove.handler(({ context, input }) =>
          removeDefaultAgent(deps, context.actor, input.id),
        ),
      },
      vectorStores: {
        list: authed.companyAdmin.vectorStores.list.handler(({ context }) =>
          listVectorStores(deps, context.actor),
        ),
        create: authed.companyAdmin.vectorStores.create.handler(({ context, input }) =>
          createVectorStore(deps, context.actor, input.name),
        ),
        files: authed.companyAdmin.vectorStores.files.handler(({ context, input }) =>
          listVectorStoreFiles(deps, context.actor, input.vectorStoreId),
        ),
        uploadFile: authed.companyAdmin.vectorStores.uploadFile.handler(({ context, input }) =>
          uploadVectorStoreFile(deps, context.actor, input),
        ),
        removeFile: authed.companyAdmin.vectorStores.removeFile.handler(({ context, input }) =>
          removeVectorStoreFile(deps, context.actor, input),
        ),
      },
    },
    accessGrants: {
      list: authed.accessGrants.list.handler(async ({ context }) => {
        await requireGrantAdmin(deps, context.actor);
        return listAccessGrants(deps.prisma);
      }),
      create: authed.accessGrants.create.handler(async ({ context, input }) => {
        await requireGrantAdmin(deps, context.actor);
        return createAccessGrant(deps.prisma, context.actor.userId, input);
      }),
      revoke: authed.accessGrants.revoke.handler(async ({ context, input }) => {
        await requireGrantAdmin(deps, context.actor);
        return revokeAccessGrant(deps.prisma, input.id);
      }),
    },
    preferences: {
      update: authed.preferences.update.handler(async ({ context, input }): Promise<Me> => {
        const userId = context.actor.userId;
        const botAvatarSet = input.botAvatarSet;
        if (input.timezone !== undefined) {
          // The routines that took the account zone keep their local schedule in the new
          // one, and the other fields commit in the same save. The move's row lock still
          // waits for any bot creation holding the user row, so no new bot is missed below.
          await changeUserTimezone(deps, userId, input.timezone, {
            ...(input.locale === undefined ? {} : { locale: input.locale }),
            ...(botAvatarSet === undefined ? {} : { botAvatarSet }),
          });
        } else {
          await deps.prisma.user.update({
            where: { id: userId },
            // An avatar style from an older app is accepted and ignored: there is only one.
            data: {
              ...(input.locale === undefined ? {} : { locale: input.locale }),
              ...(botAvatarSet === undefined ? {} : { botAvatarSet }),
            },
          });
        }
        if (botAvatarSet !== undefined) {
          // Every bot of this user not pinned to another set follows the new default, in every
          // space they own bots in, announced like any edit so other devices redraw it.
          const bots = await runAsSystem("restyle the user's own agents in all their spaces", () =>
            deps.prisma.bot.findMany({
              where: { userId, avatarSetPinned: false, avatarSet: { not: botAvatarSet } },
              select: { id: true, spaceId: true, thread: { select: { id: true } } },
            }),
          );
          for (const bot of bots) {
            const threadId = bot.thread?.id;
            if (!threadId) continue;
            // A newer save changed the default again: its own pass owns the remaining bots.
            const current = await deps.prisma.user.findUniqueOrThrow({
              where: { id: userId },
              select: { botAvatarSet: true },
            });
            if (current.botAvatarSet !== botAvatarSet) break;
            // The default is saved; a bot that fails here keeps its style until the next save.
            await runAsTenant({ spaceId: bot.spaceId, userId }, () =>
              commitBotUpdate({
                prisma: deps.prisma,
                notify: (thread, seq) => deps.events.notify(thread, seq),
                spaceId: bot.spaceId,
                threadId,
                botId: bot.id,
                emitBotUpdated: true,
                // Pinned since it was listed: leave the owner's choice alone.
                expectedSettings: { avatarSetPinned: false },
                data: { avatarSet: botAvatarSet },
              }),
            ).catch((error) => {
              if (
                !(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025")
              )
                getLogger().error("agent style restyle", error);
            });
          }
        }
        return meDto(deps, context.actor);
      }),
      adoptTimezone: authed.preferences.adoptTimezone.handler(
        async ({ context, input }): Promise<Me> => {
          // Conditional in one statement: a concurrent explicit save always wins.
          await deps.prisma.user.updateMany({
            where: { id: context.actor.userId, timezone: null },
            data: { timezone: input.timezone },
          });
          return meDto(deps, context.actor);
        },
      ),
    },
    // Retain wire compatibility for older clients, but app accounts have no server authority.
    deployment: {
      get: authed.deployment.get.handler(() => {
        throw new ORPCError("FORBIDDEN");
      }),
      update: authed.deployment.update.handler(() => {
        throw new ORPCError("FORBIDDEN");
      }),
    },
    security: {
      events: authed.security.events.handler(() => {
        throw new ORPCError("FORBIDDEN");
      }),
    },
    audit: {
      events: authed.audit.events.handler(async ({ context, input }) => {
        const organizationId = await auditLogOrganization(deps.prisma, context.actor);
        if (!organizationId) throw new ORPCError("FORBIDDEN");
        return runAsSystem("read the organization's audit log", () =>
          listAuditEvents(deps.prisma, organizationId, input),
        );
      }),
    },
    updater: {
      status: authed.updater.status.handler(() => {
        throw new ORPCError("FORBIDDEN");
      }),
      check: authed.updater.check.handler(() => {
        throw new ORPCError("FORBIDDEN");
      }),
      apply: authed.updater.apply.handler(() => {
        throw new ORPCError("FORBIDDEN");
      }),
    },
    approvalRules: {
      list: authed.approvalRules.list.handler(async ({ context, input }) => {
        const rows = await listApprovalRules(deps.prisma, context.actor, input?.scope);
        return rows.map(approvalRuleDto);
      }),
      set: authed.approvalRules.set.handler(async ({ context, input }) => {
        const { scope, ...rule } = input;
        return approvalRuleDto(
          await deps.prisma.$transaction((tx) => saveApprovalRule(tx, context.actor, rule, scope)),
        );
      }),
      remove: authed.approvalRules.remove.handler(async ({ context, input }) => {
        await deps.prisma.$transaction((tx) =>
          removeApprovalRule(tx, context.actor, input.id, input.scope),
        );
        return { ok: true as const };
      }),
    },
    // The user's own list for the external-link prompt, kept apart from approval rules: a
    // trusted link site never lets a bot fetch, and a site rule never skips the prompt.
    trustedLinkSites: {
      list: authed.trustedLinkSites.list.handler(async ({ context }) => {
        const rows = await deps.prisma.trustedLinkSite.findMany({
          where: { userId: context.actor.userId },
          orderBy: { site: "asc" },
        });
        return rows.map((row) => row.site);
      }),
      trust: authed.trustedLinkSites.trust.handler(async ({ context, input }) => {
        // The server names the site, so the list only ever holds sites.
        const site = urlSite(input.url);
        if (!site) throw new ORPCError("BAD_REQUEST", { message: "Not a web link." });
        await deps.prisma.trustedLinkSite.createMany({
          data: { userId: context.actor.userId, site },
          skipDuplicates: true,
        });
        return { site };
      }),
      remove: authed.trustedLinkSites.remove.handler(async ({ context, input }) => {
        await deps.prisma.trustedLinkSite.deleteMany({
          where: { userId: context.actor.userId, site: input.site },
        });
        return { ok: true as const };
      }),
    },
    autoReview: {
      get: authed.autoReview.get.handler(async ({ context, input }) => {
        return loadAutoReviewSettings(deps, context.actor, input?.scope);
      }),
      set: authed.autoReview.set.handler(async ({ context, input }) => {
        await deps.prisma.$transaction((tx) =>
          saveAutoReviewPreference(
            tx,
            context.actor,
            input.mode
              ? approvalPreferenceFromMode(input.mode)
              : { enabled: input.enabled, skipApprovals: input.skipApprovals },
            { enabled: true, skipApprovals: false },
            input.scope,
          ),
        );
        return loadAutoReviewSettings(deps, context.actor, input.scope);
      }),
    },
    announcements: {
      pending: authed.announcements.pending.handler(async ({ context }) => ({
        announcements: await pendingAnnouncements(deps, context.actor.userId),
      })),
      dismiss: authed.announcements.dismiss.handler(({ context, input }) =>
        dismissAnnouncement(deps, context.actor.userId, input.id),
      ),
    },
    notifications: {
      preferences: authed.notifications.preferences.handler(async ({ context }) =>
        getOrCreateNotificationPreferences(deps.prisma, {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
        }),
      ),
      updatePreferences: authed.notifications.updatePreferences.handler(
        async ({ context, input }) =>
          updateNotificationPreferences(
            deps.prisma,
            { spaceId: context.actor.spaceId, userId: context.actor.userId },
            input,
          ),
      ),
      subscribe: authed.notifications.subscribe.handler(async function* ({ context }) {
        if (!deps.events.followChatAlerts) throw new ORPCError("NOT_FOUND");
        const { spaceId, userId } = context.actor;
        const controller = new AbortController();
        const signal = context.signal
          ? AbortSignal.any([context.signal, controller.signal])
          : controller.signal;
        const alerts = deps.events.followChatAlerts(userId, spaceId, signal);
        const announcementFeed = deps.events.followAnnouncements?.(signal);
        let announcements = announcementFeed;
        let pendingAlert: Promise<{ alert: IteratorResult<ChatAlert> }> | undefined;
        let pendingAnnouncement: Promise<{ announcement: IteratorResult<string> }> | undefined;
        let authorizedAt = Date.now();
        try {
          while (!context.signal?.aborted) {
            pendingAlert ??= alerts.next().then((alert) => ({ alert }));
            if (announcements) {
              pendingAnnouncement ??= announcements
                .next()
                .then((announcement) => ({ announcement }));
            }
            let timer: ReturnType<typeof setTimeout> | undefined;
            const next = await Promise.race([
              pendingAlert,
              ...(pendingAnnouncement ? [pendingAnnouncement] : []),
              new Promise<"heartbeat">((resolve) => {
                timer = setTimeout(() => resolve("heartbeat"), HEARTBEAT_MS);
              }),
            ]).finally(() => clearTimeout(timer));
            if (context.stillAuthorized && Date.now() - authorizedAt >= SESSION_RECHECK_MS) {
              if (!(await context.stillAuthorized())) throw new ORPCError("UNAUTHORIZED");
              authorizedAt = Date.now();
            }
            if (next === "heartbeat") {
              yield { type: "heartbeat" as const };
              continue;
            }
            if ("announcement" in next) {
              pendingAnnouncement = undefined;
              if (next.announcement.done) {
                // A closed announcement feed leaves chat alerts running.
                announcements = undefined;
                continue;
              }
              yield { type: "announcement" as const, announcementId: next.announcement.value };
              continue;
            }
            pendingAlert = undefined;
            if (next.alert.done) return;
            if (next.alert.value.spaceId !== spaceId) continue;
            yield { type: "alert" as const, alert: next.alert.value };
          }
        } finally {
          controller.abort();
          await Promise.all([alerts.return(undefined), announcementFeed?.return(undefined)]);
        }
      }),
      subscribeCalls: authed.notifications.subscribeCalls.handler(async function* ({ context }) {
        if (!deps.env?.phoneCallsEnabled || !deps.events.followIncomingCalls)
          throw new ORPCError("NOT_FOUND");
        const controller = new AbortController();
        const signal = context.signal
          ? AbortSignal.any([context.signal, controller.signal])
          : controller.signal;
        const signals = deps.events.followIncomingCalls(context.actor.userId, signal);
        let pending: Promise<IteratorResult<void>> | undefined;
        let authorizedAt = Date.now();
        try {
          while (!context.signal?.aborted) {
            pending ??= signals.next();
            let timer: ReturnType<typeof setTimeout> | undefined;
            const next = await Promise.race([
              pending,
              new Promise<"heartbeat">((resolve) => {
                timer = setTimeout(() => resolve("heartbeat"), HEARTBEAT_MS);
              }),
            ]).finally(() => clearTimeout(timer));
            if (context.stillAuthorized && Date.now() - authorizedAt >= SESSION_RECHECK_MS) {
              if (!(await context.stillAuthorized())) throw new ORPCError("UNAUTHORIZED");
              authorizedAt = Date.now();
            }
            if (next === "heartbeat") {
              yield { type: "heartbeat" as const };
              continue;
            }
            pending = undefined;
            if (next.done) return;
            yield {
              type: "incoming.calls" as const,
              payload: { calls: await loadUserIncomingCalls(deps.prisma, context.actor.userId) },
            };
          }
        } finally {
          controller.abort();
          await signals.return(undefined);
        }
      }),
      declineIncomingCall: authed.notifications.declineIncomingCall.handler(
        async ({ context, input }) => {
          if (!deps.env?.phoneCallsEnabled) throw new ORPCError("NOT_FOUND");
          // A locked device has only the call id, and may be viewing a different Space.
          const settled = await runAsSystem(
            "decline the signed-in call owner's incoming call",
            async () => {
              const message = await deps.prisma.message.findFirst({
                where: {
                  clientNonce: callRequestClientNonce(input.callId),
                  role: "bot",
                  thread: {
                    userId: context.actor.userId,
                    groupId: null,
                    bot: { userId: context.actor.userId },
                  },
                },
                select: { threadId: true },
              });
              if (!message) throw new ORPCError("NOT_FOUND");
              return settleCallRequest(deps, {
                threadId: message.threadId,
                callId: input.callId,
                from: ["ringing"],
                status: "declined",
              });
            },
          );
          if (settled?.status !== "declined") throw new ORPCError("CONFLICT");
          return { ok: true as const };
        },
      ),
      registerCallPush: authed.notifications.registerCallPush.handler(
        async ({ context, input }) => {
          if (!context.sessionId) throw new ORPCError("UNAUTHORIZED");
          try {
            await deps.pushTokens.saveDevice?.(context.actor.userId, input, context.sessionId);
          } catch (error) {
            if (error instanceof PushSessionEndedError) throw new ORPCError("UNAUTHORIZED");
            throw error;
          }
          return { ok: true as const };
        },
      ),
      registerPush: authed.notifications.registerPush.handler(async ({ context, input }) => {
        const sessionId = context.sessionId;
        if (!sessionId) throw new ORPCError("UNAUTHORIZED");
        try {
          await deps.pushTokens.save(
            context.actor.userId,
            input.token,
            sessionId,
            input.presentation,
          );
        } catch (error) {
          if (error instanceof PushSessionEndedError) throw new ORPCError("UNAUTHORIZED");
          throw error;
        }
        return { ok: true as const };
      }),
      unregisterPush: authed.notifications.unregisterPush.handler(async ({ context }) => {
        if (context.sessionId)
          await deps.pushTokens.endSession(context.actor.userId, context.sessionId);
        await deps.pushTokens.remove(context.actor.userId);
        return { ok: true as const };
      }),
    },
    voice: {
      catalog: authed.voice.catalog.handler(async () =>
        listVoiceCatalog({ allowPrivateEndpoint: deps.env?.mcpAllowPrivateEndpoint }),
      ),
      status: authed.voice.status.handler(async ({ context, input }) => {
        const [found, isolated] = await Promise.all([
          effectiveVoiceCredential(deps, context.actor, undefined, input?.scope),
          isIsolatedUser(deps.prisma, context.actor.userId),
        ]);
        return toVoiceStatus(found?.cred ?? null, {
          evolveTranscribe: Boolean(deps.evolvePlugins) && !isolated,
        });
      }),
      credentials: authed.voice.credentials.handler(async ({ context, input }) => {
        const target = await voicePreferenceTarget(deps.prisma, context.actor, input?.scope);
        const [rows, preferences] = await Promise.all([
          deps.prisma.userVoiceCredential.findMany({
            where: { userId: context.actor.userId },
            orderBy: newestVoiceCredentialOrder,
          }),
          listVoicePreferences(deps.prisma, target),
        ]);
        return Promise.all(
          rows.map(async (row) => {
            const preference = preferences.find((saved) => saved.credentialId === row.id);
            return toVoiceCredential({
              ...row,
              isDefault: preference?.isDefault ?? false,
              voiceId: preference?.voiceId ?? "",
              speechModel: preference?.speechModel ?? "",
              server: await voiceCredentialServer(deps, context.actor, row),
            });
          }),
        );
      }),
      connect: authed.voice.connect.handler(async ({ context, input }) => {
        await requireVoiceAdmin(deps, context.actor);
        return persistVoiceCredential(deps, context.actor, {
          provider: input.provider,
          plaintext: input.apiKey,
          voiceId: input.voiceId,
          speechModel: input.speechModel,
          baseUrl: input.baseUrl,
          ttsModel: input.ttsModel,
          sttModel: input.sttModel,
          scope: input.scope,
          signal: context.signal,
        });
      }),
      disconnect: authed.voice.disconnect.handler(async ({ context, input }) => {
        await requireVoiceAdmin(deps, context.actor);
        return disconnectVoiceCredential(deps, context.actor, { provider: input.provider });
      }),
      setVoice: authed.voice.setVoice.handler(async ({ context, input }) => {
        const cred = await withSerializableRetry(() =>
          deps.prisma.$transaction(
            async (tx) => {
              await lockSpaceSettings(tx, context.actor);
              const target = await voicePreferenceTarget(tx, context.actor, input.scope);
              const found = input.provider
                ? await tx.userVoiceCredential.findFirst({
                    where: { userId: context.actor.userId, provider: input.provider },
                    orderBy: newestVoiceCredentialOrder,
                  })
                : await findDefaultVoiceCredential(tx, context.actor, target.scope);
              if (!found) {
                throw new ORPCError("BAD_REQUEST", { message: "Connect a voice provider first." });
              }
              // Picking a voice also makes its provider the one speak/transcribe use.
              await selectVoicePreference(tx, target, found.id, input.voiceId);
              return { ...found, voiceId: input.voiceId, isDefault: true };
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
          ),
        );
        return toVoiceStatus(cred);
      }),
      setSpeechModel: authed.voice.setSpeechModel.handler(async ({ context, input }) => {
        await requireVoiceAdmin(deps, context.actor);
        return updateVoiceSpeechModel(deps, context.actor, input);
      }),
      voices: authed.voice.voices.handler(async ({ context, input }) => {
        // A named provider lists its voices even before the copy has a default voice.
        const row = input.provider
          ? await loadVoiceCredential(deps, context.actor, input.provider, input.scope)
          : await loadDefaultVoiceCredential(deps, context.actor, input.scope);
        if (!row) return [];
        return (await voiceProviderFor(deps, row.cred.provider)).listVoices(
          row.apiKey,
          voiceContext(context.actor, context.signal),
        );
      }),
      prepare: authed.voice.prepare.handler(async ({ context, input }) =>
        prepareVoice(deps, context.actor, { ...input, signal: context.signal }),
      ),
    },
  };
}

function approvalRuleDto(row: {
  id: string;
  effect: string;
  matchKind: string;
  matchValue: string;
  createdAt: Date;
}): ActionApprovalRule {
  return {
    id: row.id,
    effect: row.effect as ActionApprovalRule["effect"],
    matchKind: row.matchKind as ActionApprovalRule["matchKind"],
    matchValue: row.matchValue,
    createdAt: row.createdAt.toISOString(),
  };
}

async function loadAutoReviewSettings(deps: RouterDeps, actor: Actor, scope?: SettingsScope) {
  const [role, preference] = await Promise.all([
    // The account page judges the account's approval model; a Space, the one that applies there.
    effectiveModelRole(
      deps.prisma,
      actor,
      "approval",
      { env: process.env },
      scope === "account" ? "account" : undefined,
    ),
    findAutoReviewPreference(deps.prisma, actor, scope),
  ]);
  const stored = {
    enabled: preference?.enabled ?? true,
    skipApprovals: preference?.skipApprovals ?? false,
  };
  const settings = { ...stored, mode: approvalModeFromPreference(stored) };
  const deploymentChecker = role.primarySource === "deployment" ? role.primary : null;
  const memberChoices = [
    ...(deploymentChecker || !role.primary ? [] : [role.primary]),
    ...role.backups,
  ];
  const environmentAvailable = isAutoReviewCheckerConfigured({ env: process.env });
  if (memberChoices.length === 0) {
    // The deployment's checker runs on its own configuration or on the member's key for it.
    const requiredUserProvider =
      environmentAvailable || deploymentChecker?.provider === "scripted"
        ? null
        : deploymentChecker?.provider;
    const credential = requiredUserProvider
      ? await deps.prisma.userModelCredential.findFirst({
          where: { userId: actor.userId, provider: requiredUserProvider },
          select: { id: true },
        })
      : null;
    return { ...settings, checkerAvailable: environmentAvailable || Boolean(credential) };
  }
  const connections = await Promise.all(
    memberChoices.map((choice) =>
      choice.credentialId
        ? findModelCredentialById(deps.prisma, actor, choice.credentialId)
        : findModelCredential(deps.prisma, actor, choice.provider, choice.modelId),
    ),
  );
  const checkerAvailable =
    connections.some(Boolean) ||
    (deploymentChecker !== null && environmentAvailable) ||
    (
      await Promise.all(
        [...new Set(memberChoices.map((choice) => choice.provider))].map((provider) =>
          hasHostedModelCredits(deps.prisma, actor, provider),
        ),
      )
    ).some(Boolean);
  return { ...settings, checkerAvailable };
}

function requireBilling(deps: RouterDeps): BillingService {
  if (!deps.billing) throw new ORPCError("NOT_FOUND", { message: "Billing is not enabled" });
  return deps.billing;
}

async function requireGrantAdmin(deps: RouterDeps, actor: Actor) {
  await requireAdmin(deps, actor.userId);
  if (!deps.billing?.modelCreditsEnabled)
    throw new ORPCError("NOT_FOUND", { message: "Model credits are not enabled" });
}

/** Voice is set up once for the company, by an admin. */
async function requireVoiceAdmin(deps: RouterDeps, actor: { userId: string }) {
  if (await isAdmin(deps, actor.userId)) return;
  throw new ORPCError("FORBIDDEN", {
    message: "Your administrator sets up voice for the company.",
  });
}
