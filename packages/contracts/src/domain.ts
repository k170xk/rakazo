import * as z from "zod";
import { AGENT_SECRET_NAME_PATTERN } from "./agent-secret-name.js";
import { BotAvatarSetSchema, BotAvatarValueSchema } from "./bot-avatar.js";
import { DisabledBuiltinToolsSchema } from "./builtin-tools.js";
import {
  cloudflareGatewayRoutingId,
  cloudflareModelConfigMessage,
  isCloudflareAiGatewayProvider,
  isCloudflareModelProvider,
} from "./cloudflare-ai-gateway.js";
import { MCP_OAUTH_CLIENT_REQUIRED } from "./connector-errors.js";
import { EmailFilingPolicySchema } from "./email-filing.js";
import { BotSettingsValuesSchema, ThreadMessageSchema } from "./events.js";
import { Id, MemoryScope, RunStatus, SandboxKind, ThinkingLevelSchema } from "./ids.js";
import {
  McpHeadersSchema,
  McpRemoteEndpointSchema,
  McpStdioFilesSchema,
  McpTransportSchema,
  parseMcpOAuthAuthorizationParams,
} from "./mcp.js";
import { ModelHeadersSchema } from "./model-headers.js";
import { NavLinkSchema } from "./nav-links.js";
import { RoutineWatchSchema, RoutineWatchStateSchema } from "./routine-watch.js";
import { RunTriggerSchema } from "./runs.js";
import { SettingsScopeSchema } from "./settings-scope.js";

export const ComputerModeSchema = z.enum(["team", "dedicated"]);
export type ComputerMode = z.infer<typeof ComputerModeSchema>;

/** How big a machine a cloud computer runs on. Providers without sizes ignore it. */
export const ComputerSizeSchema = z.enum(["standard", "large", "xlarge"]);
export type ComputerSize = z.infer<typeof ComputerSizeSchema>;

export const MemoryScopeSchema = z.enum(["isolated", "shared"]);
export type MemoryScopeValue = z.infer<typeof MemoryScopeSchema>;

/**
 * Deprecated account-level setting. Per-bot rendering uses avatarSet. Kept for older
 * app versions; the legacy settings endpoint still always reports "organic".
 */
export const AvatarStyleSchema = z.enum(["robot", "organic"]);

/** True for an IANA timezone this runtime can format in, such as "Pacific/Auckland". */
export function isValidTimeZone(value: string): boolean {
  // Intl also accepts fixed offsets, which are not IANA timezone names.
  if (/^[+-]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const TimeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(isValidTimeZone, { message: "Unknown timezone" });

/** An app language code, such as "es", "pt-BR" or "zh-TW". */
export const AppLocaleSchema = z.enum([
  "en",
  "de",
  "ko",
  "tr",
  "hi",
  "pt-BR",
  "zh-CN",
  "zh-TW",
  "es",
  "ru",
  "fr",
  "he",
  "nl",
  "ja",
  "pl",
]);
export type AvatarStyle = z.infer<typeof AvatarStyleSchema>;

export { AGENT_SECRET_NAME_PATTERN };

export const AgentSecretSchema = z.object({
  id: Id,
  name: z.string().regex(AGENT_SECRET_NAME_PATTERN),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AgentSecret = z.infer<typeof AgentSecretSchema>;

export const AgentSecretInputSchema = z.object({
  name: z.string().trim().regex(AGENT_SECRET_NAME_PATTERN),
  value: z.string().min(1).max(16_384),
});
export type AgentSecretInput = z.infer<typeof AgentSecretInputSchema>;

export const InstructionVersionSchema = z.object({
  id: Id,
  instructions: z.string(),
  reason: z.string(),
  createdAt: z.string(),
});

export const BotChatSummarySchema = z.object({
  id: Id,
  botId: Id,
  title: z.string(),
  isPrimary: z.boolean(),
  preview: z.string(),
  unread: z.boolean(),
  status: z.string(),
  runErrorId: Id.nullable().default(null),
  messageCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BotChatSummary = z.infer<typeof BotChatSummarySchema>;

export const BotSchema = z.object({
  id: Id,
  spaceId: Id,
  name: z.string(),
  /** Always empty; installed mobile apps still read it. */
  title: z.string(),
  description: z.string(),
  instructions: z.string(),
  instructionHistory: z.array(InstructionVersionSchema).optional(),
  color: z.string(),
  avatarSet: BotAvatarSetSchema.optional(),
  notifyOnFinish: z.boolean(),
  pinned: z.boolean(),
  sectionId: Id.nullable(),
  archivedAt: z.string().nullable(),
  unread: z.boolean(),
  parentBotId: Id.nullable(),
  memoryScope: MemoryScopeSchema.nullable(),
  threadId: Id,
  preview: z.string(),
  status: z.string(),
  threadStatus: z.string().optional(),
  runErrorId: Id.nullable().default(null),
  computerMode: ComputerModeSchema,
  updatedAt: z.string(),
  createdAt: z.string(),
  voiceId: z.string().nullable(),
  autoSpeak: z.boolean(),
  modelProvider: z.string().nullable(),
  modelId: z.string().nullable(),
  thinkingLevel: ThinkingLevelSchema.nullable(),
  teamChatAmbientEnabled: z.boolean(),
  teamChatRules: z.string(),
  crossSpaceCommunication: z.boolean().optional(),
  dailyCheckIns: z.boolean().optional(),
  fleetManagement: z.boolean().default(true),
  disabledBuiltinTools: z.array(z.string()).default([]),
  webhookConfigured: z.boolean(),
  /** Present when created with an idempotency key (e.g. onboarding:first). */
  spawnKey: z.string().nullable(),
  /** Started from an OCSC company assistant: its instructions are company-owned, never sent. */
  companyAssistant: z.boolean().optional(),
  /** Number of additional conversations created under this agent (excluding the main conversation). */
  extraChatCount: z.number().int().nonnegative().optional(),
  /** The bot is ringing the user right now. */
  incomingCall: z
    .object({
      callId: z.string(),
      reason: z.string(),
      opening: z.string(),
      expiresAt: z.string(),
    })
    .nullable()
    .optional(),
});
export type Bot = z.infer<typeof BotSchema>;

/** The caller identity and request needed by every incoming-call surface. */
export const IncomingBotCallSchema = BotSchema.pick({
  id: true,
  spaceId: true,
  name: true,
  color: true,
  avatarSet: true,
}).extend({
  incomingCall: BotSchema.shape.incomingCall.unwrap().unwrap(),
});
export type IncomingBotCall = z.infer<typeof IncomingBotCallSchema>;

/** Preference buckets that group the older per-kind mute switches. */
export const NotificationCategorySchema = z.enum(["action_needed", "updates", "problems"]);
export type NotificationCategory = z.infer<typeof NotificationCategorySchema>;

/** A run alert the server also pushes to phones, already filtered by the chat's mute settings. */
export const ChatAlertSchema = z.object({
  kind: z.enum(["completion", "failure", "help", "takeover"]),
  category: NotificationCategorySchema.optional(),
  title: z.string(),
  body: z.string(),
  spaceId: Id,
  botId: Id,
  threadId: Id,
  groupId: Id.optional(),
  runId: Id.optional(),
  messageId: Id.optional(),
  deliveryId: Id.optional(),
});
export type ChatAlert = z.infer<typeof ChatAlertSchema>;

/** Per-space channel and category choices for the signed-in user. */
export const NotificationPreferencesSchema = z.object({
  inApp: z.boolean(),
  push: z.boolean(),
  actionNeeded: z.boolean(),
  updates: z.boolean(),
  problems: z.boolean(),
});
export type NotificationPreferences = z.infer<typeof NotificationPreferencesSchema>;

export const UpdateNotificationPreferencesInput = NotificationPreferencesSchema.partial();
export type UpdateNotificationPreferencesInput = z.infer<typeof UpdateNotificationPreferencesInput>;

export const ReorderBotsInput = z.object({
  botIds: z
    .array(Id)
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, { error: "botIds must be distinct" }),
});
export type ReorderBotsInput = z.infer<typeof ReorderBotsInput>;

export const GroupMemberSchema = z.object({
  botId: Id,
  name: z.string(),
  color: z.string(),
  avatarSet: BotAvatarSetSchema.optional(),
  status: z.string().optional(),
});
export type GroupMember = z.infer<typeof GroupMemberSchema>;

/** A person in a group chat: its owner, or a colleague the owner added by work email. */
export const GroupPersonSchema = z.object({
  userId: Id,
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  owner: z.boolean(),
});
export type GroupPerson = z.infer<typeof GroupPersonSchema>;

export const GroupPeopleSchema = z.object({
  people: z.array(GroupPersonSchema),
  /** Work emails added before that colleague first signed in. */
  invites: z.array(z.object({ email: z.string(), createdAt: z.string() })),
});
export type GroupPeople = z.infer<typeof GroupPeopleSchema>;

/** An active Evolve profile offered in the group People picker. */
export const DirectoryPersonSchema = z.object({
  email: z.string(),
  name: z.string(),
  jobTitle: z.string().nullable(),
  office: z.string().nullable(),
  photo: z.string().nullable(),
  /** Whether Evolve shows them the OCSC Intelligence menu item, without which they cannot join. */
  canOpen: z.boolean(),
  status: z.enum(["member", "invited"]).nullable(),
});
export type DirectoryPerson = z.infer<typeof DirectoryPersonSchema>;

/** A group someone else owns that the signed-in user was added to. */
export const SharedGroupSchema = z.object({
  id: Id,
  spaceId: Id,
  name: z.string(),
  ownerName: z.string(),
  members: z.array(GroupMemberSchema),
  updatedAt: z.string(),
});
export type SharedGroup = z.infer<typeof SharedGroupSchema>;

/** Selected-text excerpt carried by a reply; capped so a quote stays a quote. */
export const REPLY_QUOTE_MAX_LENGTH = 2_000;

/** Cap an excerpt at the quote limit without splitting a surrogate pair. */
export function truncateReplyQuote(value: string): string {
  const truncated = value.slice(0, REPLY_QUOTE_MAX_LENGTH);
  const last = truncated.charCodeAt(truncated.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? truncated.slice(0, -1) : truncated;
}

// A group may run on a single bot only when Evolve people are in it; bot-only
// groups (and groups bots create themselves) still need GROUP_MEMBER_MIN.
export const GROUP_BOT_MIN = 1;
export const GROUP_MEMBER_MIN = 2;
export const GROUP_MEMBER_MAX = 10;
export const GROUP_NAME_MAX_LENGTH = 80;

/** Preserve pick order and the group name limit without splitting a surrogate pair. */
export function defaultGroupName(names: readonly string[]): string {
  const value = names.join(", ").trim().slice(0, GROUP_NAME_MAX_LENGTH);
  const last = value.charCodeAt(value.length - 1);
  return (last >= 0xd800 && last <= 0xdbff ? value.slice(0, -1) : value).trim();
}

export const GroupSchema = z.object({
  id: Id,
  spaceId: Id,
  name: z.string(),
  pinned: z.boolean(),
  sectionId: Id.nullable(),
  archivedAt: z.string().nullable(),
  members: z.array(GroupMemberSchema),
  threadId: Id,
  preview: z.string(),
  unread: z.boolean(),
  updatedAt: z.string(),
  createdAt: z.string(),
});
export type Group = z.infer<typeof GroupSchema>;

const GroupBotIds = z
  .array(Id)
  .min(GROUP_BOT_MIN)
  .max(GROUP_MEMBER_MAX)
  .refine((ids) => new Set(ids).size === ids.length, { error: "botIds must be distinct" });

export const CreateGroupInput = z.object({
  name: z.string().trim().min(1).max(GROUP_NAME_MAX_LENGTH),
  botIds: GroupBotIds,
});
export type CreateGroupInput = z.infer<typeof CreateGroupInput>;

export const UpdateGroupInput = z.object({
  groupId: Id,
  name: z.string().trim().min(1).max(GROUP_NAME_MAX_LENGTH).optional(),
  botIds: GroupBotIds.optional(),
  /** Reject a membership replacement when another client changed the active roster. */
  expectedBotIds: z.array(Id).max(GROUP_MEMBER_MAX).optional(),
  pinned: z.boolean().optional(),
  sectionId: Id.nullable().optional(),
});
export type UpdateGroupInput = z.infer<typeof UpdateGroupInput>;

export const GroupDetailSchema = GroupSchema.extend({
  messages: z.array(ThreadMessageSchema).optional(),
});
export type GroupDetail = z.infer<typeof GroupDetailSchema>;

export const BotSectionName = z.string().trim().min(1).max(60);

export const BotSectionSchema = z.object({
  id: Id,
  name: z.string(),
  position: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BotSection = z.infer<typeof BotSectionSchema>;

/**
 * A space is a real privacy boundary, not just sidebar organization.
 * Bots are included so clients can keep every space visible without granting
 * those bots access to the currently active space.
 */
export const SpaceBotSchema = BotSchema.pick({
  id: true,
  spaceId: true,
  name: true,
  title: true,
  description: true,
  color: true,
  avatarSet: true,
  notifyOnFinish: true,
  pinned: true,
  sectionId: true,
  unread: true,
  parentBotId: true,
  preview: true,
  status: true,
  threadStatus: true,
  runErrorId: true,
  spawnKey: true,
  extraChatCount: true,
  updatedAt: true,
}).extend({ modelId: BotSchema.shape.modelId.optional() });
export type SpaceBot = z.infer<typeof SpaceBotSchema>;

export const SpaceGroupSchema = GroupSchema.pick({
  id: true,
  spaceId: true,
  name: true,
  pinned: true,
  sectionId: true,
  members: true,
  preview: true,
  unread: true,
  updatedAt: true,
});
export type SpaceGroup = z.infer<typeof SpaceGroupSchema>;

export const TEAM_CHAT_RULES_MAX_LENGTH = 4000;
export const AutomatedSenderPolicyModeSchema = z.enum(["ignore", "rollup", "action", "user"]);
export type AutomatedSenderPolicyMode = z.infer<typeof AutomatedSenderPolicyModeSchema>;

export const AutomatedSenderPolicySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    mode: AutomatedSenderPolicyModeSchema,
    rollupHours: z.number().int().min(1).max(720).optional(),
  })
  .superRefine((policy, ctx) => {
    if (policy.mode === "rollup" && policy.rollupHours === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "Rollup policies require a frequency",
        path: ["rollupHours"],
      });
    }
  });
export type AutomatedSenderPolicy = z.infer<typeof AutomatedSenderPolicySchema>;

export const AutomatedSenderPoliciesSchema = z
  .record(z.string().trim().min(1).max(200), AutomatedSenderPolicySchema)
  .refine((policies) => Object.keys(policies).length <= 50, {
    message: "At most 50 automated sender policies are allowed",
  });
export type AutomatedSenderPolicies = z.infer<typeof AutomatedSenderPoliciesSchema>;

export const AutomatedSenderSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(120),
});
export type AutomatedSender = z.infer<typeof AutomatedSenderSchema>;

export const ExternalConversationPolicySchema = z.object({
  teamChatAmbientEnabled: z.boolean().nullable(),
  teamChatRules: z.string().max(TEAM_CHAT_RULES_MAX_LENGTH).nullable(),
  automatedSenderPolicies: AutomatedSenderPoliciesSchema,
});
export type ExternalConversationPolicy = z.infer<typeof ExternalConversationPolicySchema>;

export const UpdateExternalConversationPolicyInput = ExternalConversationPolicySchema.extend({
  externalConversationId: Id,
});
export type UpdateExternalConversationPolicyInput = z.infer<
  typeof UpdateExternalConversationPolicyInput
>;

export const ExternalConversationSchema = z.object({
  id: Id,
  spaceId: Id,
  botId: Id,
  provider: z.string(),
  displayName: z.string().nullable(),
  participantNames: z.array(z.string()),
  teamChatAmbientEnabled: z.boolean().nullable(),
  teamChatRules: z.string().nullable(),
  automatedSenderPolicies: AutomatedSenderPoliciesSchema,
  automatedSenders: z.array(AutomatedSenderSchema),
  threadId: Id,
  preview: z.string(),
  unread: z.boolean(),
  updatedAt: z.string(),
});
export type ExternalConversation = z.infer<typeof ExternalConversationSchema>;

export const SpaceSchema = z.object({
  id: Id,
  name: z.string(),
  isDefault: z.boolean(),
  /** True when the space has any bot or group, including archived. */
  hasContent: z.boolean(),
  /** True only when the current member owns the space and may rename it. */
  canRename: z.boolean().optional(),
  /** True only when the current member may delete this non-default space. */
  canDelete: z.boolean().optional(),
  /** Every bot deleting the space removes, archived and other members' included. */
  botCount: z.number().int().nonnegative().optional(),
  bots: z.array(SpaceBotSchema),
  groups: z.array(SpaceGroupSchema),
  externalConversations: z.array(ExternalConversationSchema),
  botSections: z.array(BotSectionSchema),
});
export type Space = z.infer<typeof SpaceSchema>;

export const SpaceNavigationSchema = z.object({
  current: z.object({
    id: Id,
    name: z.string(),
    bots: z.array(BotSchema),
    groups: z.array(GroupSchema),
    externalConversations: z.array(ExternalConversationSchema),
    botSections: z.array(BotSectionSchema),
  }),
  spaces: z.array(SpaceSchema),
});
export type SpaceNavigation = z.infer<typeof SpaceNavigationSchema>;

export const BOT_NAME_MAX_LENGTH = 80;
export const BOT_DESCRIPTION_MAX_LENGTH = 4000;
export const BOT_INSTRUCTIONS_MAX_LENGTH = 20000;

export const CreateBotInput = z.object({
  /** Optional reserved identity so a creation preview uses the final bot seed. */
  id: z
    .string()
    .regex(/^c[a-z0-9]{24}$/)
    .optional(),
  name: z.string().trim().min(1).max(BOT_NAME_MAX_LENGTH),
  description: z.string().max(BOT_DESCRIPTION_MAX_LENGTH).default(""),
  instructions: z.string().max(BOT_INSTRUCTIONS_MAX_LENGTH).default(""),
  notifyOnFinish: z.boolean().default(true),
  dailyCheckIns: z.boolean().optional(),
  fleetManagement: z.boolean().optional(),
  color: BotAvatarValueSchema.optional(),
  /** Ignored: a new bot takes its owner's set. Older apps still send one. */
  avatarSet: BotAvatarSetSchema.optional(),
  /** Organic body family (0-9); the server picks a matching id unless one is reserved. */
  avatarFamily: z.number().int().min(0).max(9).optional(),
  computerMode: ComputerModeSchema.default("team"),
  /** Idempotency key within a space (unique with spaceId). */
  spawnKey: z.string().trim().min(1).max(120).optional(),
  /** Start from this Evolve chat assistant: its prompt, and its knowledge files for searches. */
  evolveAssistantId: z.string().uuid().optional(),
});
export type CreateBotInput = z.infer<typeof CreateBotInput>;

/** An Evolve chat assistant the person may use, offered as a starting point for a new bot. */
export const EvolveAssistantSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string(),
  model: z.string().nullable(),
  /** Has knowledge files (an OpenAI vector store) the bot can search. */
  knowledge: z.boolean(),
  /** The References dialog offers People / Responses for this assistant, as in Evolve. */
  enablePeople: z.boolean().optional(),
  enableResponses: z.boolean().optional(),
  /** Number of required company/built-in skills attached to this default agent. */
  requiredSkillCount: z.number().int().nonnegative().optional(),
});
export type EvolveAssistant = z.infer<typeof EvolveAssistantSchema>;

export const UpdateBotInput = z
  .object({
    botId: Id,
    name: z.string().trim().min(1).max(BOT_NAME_MAX_LENGTH).optional(),
    description: z.string().trim().max(BOT_DESCRIPTION_MAX_LENGTH).optional(),
    instructions: z.string().trim().max(BOT_INSTRUCTIONS_MAX_LENGTH).optional(),
    expectedInstructions: z.string().max(BOT_INSTRUCTIONS_MAX_LENGTH).optional(),
    /** Ignored; installed mobile apps may still send it. */
    selfUpdateInstructions: z.boolean().optional(),
    notifyOnFinish: z.boolean().optional(),
    color: BotAvatarValueSchema.optional(),
    avatarSet: BotAvatarSetSchema.optional(),
    pinned: z.boolean().optional(),
    memoryScope: MemoryScopeSchema.nullable().optional(),
    sectionId: Id.nullable().optional(),
    voiceId: z.string().max(120).nullable().optional(),
    autoSpeak: z.boolean().optional(),
    modelProvider: z.string().trim().min(1).max(80).nullable().optional(),
    modelId: z.string().trim().min(1).max(200).nullable().optional(),
    thinkingLevel: ThinkingLevelSchema.nullable().optional(),
    teamChatAmbientEnabled: z.boolean().optional(),
    teamChatRules: z.string().max(TEAM_CHAT_RULES_MAX_LENGTH).optional(),
    crossSpaceCommunication: z.boolean().optional(),
    dailyCheckIns: z.boolean().optional(),
    fleetManagement: z.boolean().optional(),
    disabledBuiltinTools: DisabledBuiltinToolsSchema.optional(),
    /** Write only while these settings still hold, as an undo does. */
    expectedSettings: BotSettingsValuesSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const providerProvided = value.modelProvider !== undefined;
    const modelProvided = value.modelId !== undefined;
    if (!providerProvided && !modelProvided) return;
    // Reject partial shapes like `{ modelId: null }` (provider omitted) so a
    // clear cannot succeed without updating both persisted fields.
    if (providerProvided !== modelProvided) {
      ctx.addIssue({
        code: "custom",
        message: "Model provider and model id must both be set or both cleared",
        path: ["modelId"],
      });
      return;
    }
    const bothNull = value.modelProvider === null && value.modelId === null;
    const bothSet = Boolean(value.modelProvider) && Boolean(value.modelId);
    if (!bothNull && !bothSet) {
      ctx.addIssue({
        code: "custom",
        message: "Model provider and model id must both be set or both cleared",
        path: ["modelId"],
      });
    }
  });
export type UpdateBotInput = z.infer<typeof UpdateBotInput>;

/**
 * A routine's model is optional, but provider and id only mean something together,
 * and a thinking level belongs to a model this routine actually names.
 */
export function routineModelIssues(
  value: {
    modelProvider?: string | null;
    modelId?: string | null;
    thinkingLevel?: string | null;
  },
  ctx: { addIssue: (issue: { code: "custom"; message: string; path: string[] }) => void },
) {
  const providerProvided = value.modelProvider !== undefined && value.modelProvider !== null;
  const modelProvided = value.modelId !== undefined && value.modelId !== null;
  if (providerProvided !== modelProvided) {
    ctx.addIssue({
      code: "custom",
      message: "Model provider and model id must both be set or both cleared",
      path: ["modelId"],
    });
    return;
  }
  if (value.thinkingLevel && !providerProvided) {
    ctx.addIssue({
      code: "custom",
      message: "Pick a model for this routine first",
      path: ["thinkingLevel"],
    });
  }
}

export const ROUTINE_MENTION_BATCH_MAX = 100;

export const RoutineSchema = z.object({
  id: Id,
  botId: Id,
  name: z.string(),
  prompt: z.string(),
  crons: z.array(z.string()),
  timezone: z.string(),
  active: z.boolean(),
  notify: z.boolean(),
  webhookEnabled: z.boolean(),
  githubEnabled: z.boolean(),
  messageProvider: z
    .string()
    .min(1)
    .max(50)
    .regex(/^[a-z0-9._-]+$/i)
    .nullable(),
  /** Null runs this routine on its bot's model. */
  modelProvider: z.string().nullable(),
  modelId: z.string().nullable(),
  thinkingLevel: ThinkingLevelSchema.nullable(),
  /** Null unless the routine starts when something changes. */
  watch: RoutineWatchSchema.nullable(),
  watchState: RoutineWatchStateSchema.nullable(),
  lastRunAt: z.string().nullable(),
  nextRunAt: z.string().nullable(),
  /** Computed by the server; absent on older servers. Not a worker-health diagnosis. */
  scheduleDelayed: z.boolean().optional(),
  createdAt: z.string(),
  /** False when another Space member created it; only its creator can change it. */
  editable: z.boolean().optional(),
});
export type Routine = z.infer<typeof RoutineSchema>;

export const CreateRoutineInput = z
  .object({
    botId: Id,
    name: z.string().min(1).max(80),
    prompt: z.string().min(1),
    crons: z.array(z.string().min(1)).default([]),
    timezone: TimeZoneSchema.default("UTC"),
    notify: z.boolean().default(true),
    active: z.boolean().default(false),
    webhookEnabled: z.boolean().default(false),
    githubEnabled: z.boolean().default(false),
    messageProvider: z
      .string()
      .min(1)
      .max(50)
      .regex(/^[a-z0-9._-]+$/i)
      .nullable()
      .default(null),
    modelProvider: z.string().trim().min(1).max(80).nullable().default(null),
    modelId: z.string().trim().min(1).max(200).nullable().default(null),
    thinkingLevel: ThinkingLevelSchema.nullable().default(null),
    watch: RoutineWatchSchema.nullable().default(null),
  })
  .superRefine((value, ctx) => {
    routineModelIssues(value, ctx);
    if (
      value.crons.length === 0 &&
      !value.webhookEnabled &&
      !value.githubEnabled &&
      !value.messageProvider &&
      !value.watch
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Add a schedule, webhook, GitHub, message, or change trigger",
        path: ["crons"],
      });
    }
    if (value.watch && value.crons.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: "A change trigger checks on its own interval; remove the schedule",
        path: ["watch"],
      });
    }
  });
export type CreateRoutineInput = z.infer<typeof CreateRoutineInput>;

export const ScratchpadItemStatusSchema = z.enum(["open", "parked", "done"]);
export type ScratchpadItemStatus = z.infer<typeof ScratchpadItemStatusSchema>;

export const ScratchpadItemSchema = z.object({
  id: Id,
  botId: Id,
  title: z.string(),
  status: ScratchpadItemStatusSchema,
  notes: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ScratchpadItem = z.infer<typeof ScratchpadItemSchema>;

export const CreateScratchpadItemInput = z.object({
  botId: Id,
  title: z.string().min(1).max(200),
  status: ScratchpadItemStatusSchema.default("open"),
  notes: z.string().max(4_000).default(""),
});

export const TODO_STATUSES = ["todo", "in_progress", "waiting", "done"] as const;
export const TodoStatusSchema = z.enum(TODO_STATUSES);
export type TodoStatus = z.infer<typeof TodoStatusSchema>;
export const TODO_PRIORITIES = ["low", "normal", "high"] as const;
export const TodoPrioritySchema = z.enum(TODO_PRIORITIES);
export type TodoPriority = z.infer<typeof TodoPrioritySchema>;
export const TODO_TITLE_MAX = 300;
export const TODO_NOTES_MAX = 8_000;
export const TODO_LIST_TITLE_MAX = 80;
/** Items with no list, and the list email routines already update. */
export const PERSONAL_TODO_LIST = "personal";

export const TodoSourceSchema = z.object({
  kind: z.enum(["email", "chat", "other"]),
  /** Such as "Email from Anne Byrne: Drawings for Block B". */
  label: z.string().max(300),
  /** An https link back to it, such as the email in Outlook on the web. */
  link: z.string().max(2_000).nullable(),
});
export type TodoSource = z.infer<typeof TodoSourceSchema>;

export const TodoItemSchema = z.object({
  id: Id,
  title: z.string(),
  notes: z.string(),
  status: TodoStatusSchema,
  priority: TodoPrioritySchema,
  position: z.number(),
  dueAt: z.string().nullable(),
  origin: z.enum(["user", "ai"]),
  source: TodoSourceSchema.nullable(),
  botId: z.string().nullable(),
  completedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TodoItem = z.infer<typeof TodoItemSchema>;

export const CreateTodoItemInput = z.object({
  title: z.string().trim().min(1).max(TODO_TITLE_MAX),
  notes: z.string().max(TODO_NOTES_MAX).default(""),
  status: TodoStatusSchema.default("todo"),
  priority: TodoPrioritySchema.default("normal"),
  dueAt: z.string().datetime({ offset: true }).nullable().default(null),
  /** Omit, or pass personal, for the day-to-day list. */
  listId: z.string().trim().min(1).max(64).optional(),
});

export const TodoListSchema = z.object({
  id: z.string(),
  title: z.string(),
  personal: z.boolean(),
});
export type TodoList = z.infer<typeof TodoListSchema>;

export const CreateTodoListInput = z.object({
  title: z.string().trim().min(1).max(TODO_LIST_TITLE_MAX),
});

export const RenameTodoListInput = z.object({
  listId: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(TODO_LIST_TITLE_MAX),
});

export const UpdateTodoItemInput = z.object({
  itemId: Id,
  title: z.string().trim().min(1).max(TODO_TITLE_MAX).optional(),
  notes: z.string().max(TODO_NOTES_MAX).optional(),
  status: TodoStatusSchema.optional(),
  priority: TodoPrioritySchema.optional(),
  dueAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export const MoveTodoItemInput = z.object({
  itemId: Id,
  status: TodoStatusSchema,
  /** The item it now sits above; null puts it at the bottom of the column. */
  beforeId: Id.nullable(),
});

export const TaughtSkillStatusSchema = z.enum(["recording", "drafting", "draft", "saved"]);
export type TaughtSkillStatus = z.infer<typeof TaughtSkillStatusSchema>;

export const SkillPlaybookSchema = z.object({
  whenToUse: z.string(),
  inputs: z.array(z.string()),
  steps: z.array(z.string()),
  howToCheck: z.string(),
  whatToReturn: z.string(),
  approvalBoundaries: z.string(),
  failureHandling: z.string(),
});
export type SkillPlaybook = z.infer<typeof SkillPlaybookSchema>;

export const TeachRecordingEventSchema = z.object({
  at: z.string(),
  kind: z.enum(["pointer", "key", "clipboard", "snapshot", "scroll"]),
  x: z.number().optional(),
  y: z.number().optional(),
  button: z.string().optional(),
  type: z.string().optional(),
  key: z.string().optional(),
  text: z.string().optional(),
  summary: z.string().optional(),
  sensitive: z.boolean().optional(),
});
export type TeachRecordingEvent = z.infer<typeof TeachRecordingEventSchema>;

export const TeachSnapshotSchema = z.object({
  at: z.string(),
  summary: z.string(),
  hash: z.string().optional(),
});
export type TeachSnapshot = z.infer<typeof TeachSnapshotSchema>;

export const TeachRecordingSchema = z.object({
  events: z.array(TeachRecordingEventSchema),
  snapshots: z.array(TeachSnapshotSchema),
  controlLeaseId: z.string().optional(),
});
export type TeachRecording = z.infer<typeof TeachRecordingSchema>;

export const TaughtSkillSchema = z.object({
  id: Id,
  botId: Id,
  name: z.string(),
  goal: z.string(),
  status: TaughtSkillStatusSchema,
  playbook: SkillPlaybookSchema,
  recording: TeachRecordingSchema,
  startedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  stoppedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TaughtSkill = z.infer<typeof TaughtSkillSchema>;

export const AgentSkillSourceSchema = z.enum(["user", "builtin", "plugin", "company"]);
export type AgentSkillSource = z.infer<typeof AgentSkillSourceSchema>;

/** Where an account-owned item is available: every space, or these (starting with the one it was added in). */
export const SpaceAvailabilitySchema = z.object({
  allSpaces: z.boolean(),
  spaceIds: z.array(Id).min(1),
});
export type SpaceAvailability = z.infer<typeof SpaceAvailabilitySchema>;

export const AvailabilityKindSchema = z.enum(["skill", "mcpServer", "install"]);
export type AvailabilityKind = z.infer<typeof AvailabilityKindSchema>;

/** One of the user's own items, across all their spaces, for choosing what a space can use. */
export const AccountItemSchema = z.object({
  kind: AvailabilityKindSchema,
  id: Id,
  name: z.string(),
  availability: SpaceAvailabilitySchema,
});
export type AccountItem = z.infer<typeof AccountItemSchema>;

export const AgentSkillSchema = z.object({
  id: Id,
  name: z.string(),
  description: z.string(),
  content: z.string(),
  source: AgentSkillSourceSchema,
  readOnly: z.boolean(),
  /** Absent for built-in skills, which every space has. */
  availability: SpaceAvailabilitySchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AgentSkill = z.infer<typeof AgentSkillSchema>;

export const AgentSkillCatalogEntrySchema = AgentSkillSchema.pick({
  id: true,
  name: true,
  description: true,
  source: true,
  readOnly: true,
  availability: true,
});
export type AgentSkillCatalogEntry = z.infer<typeof AgentSkillCatalogEntrySchema>;

export const CreateAgentSkillInput = z
  .object({
    content: z.string().min(1).max(100_000).optional(),
    name: z.string().min(1).max(80).optional(),
    description: z.string().min(1).max(2000).optional(),
    body: z.string().max(100_000).optional(),
  })
  .superRefine((input, ctx) => {
    if (input.content?.trim()) return;
    if (!input.name?.trim() || !input.description?.trim()) {
      ctx.addIssue({
        code: "custom",
        message: "Provide content (SKILL.md) or name + description (+ optional body)",
        path: ["content"],
      });
    }
  });

export const UpdateAgentSkillInput = z
  .object({
    skillId: Id,
    content: z.string().min(1).max(100_000).optional(),
    name: z.string().min(1).max(80).optional(),
    description: z.string().min(1).max(2000).optional(),
    body: z.string().max(100_000).optional(),
  })
  .superRefine((input, ctx) => {
    if (
      input.content === undefined &&
      input.name === undefined &&
      input.description === undefined &&
      input.body === undefined
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Provide at least one field to update",
        path: ["content"],
      });
    }
  });

export const MemoryDocumentSchema = z.object({
  id: Id,
  scope: MemoryScope,
  botId: Id.nullable(),
  path: z.string(),
  content: z.string(),
  revision: z.number().int(),
  updatedAt: z.string(),
});
export type MemoryDocument = z.infer<typeof MemoryDocumentSchema>;

/** Which of a bot's memory documents reach the prompt, and what did not fit. */
export const MemoryPromptDocumentUseSchema = z.object({
  scope: MemoryScope,
  path: z.string(),
  revision: z.number().int(),
  totalBytes: z.number().int().nonnegative(),
  includedBytes: z.number().int().nonnegative(),
  truncated: z.boolean(),
});
export type MemoryPromptDocumentUse = z.infer<typeof MemoryPromptDocumentUseSchema>;

export const MemoryPromptBudgetSchema = z.object({
  limitBytes: z.number().int().positive(),
  usedBytes: z.number().int().nonnegative(),
  documents: z.array(MemoryPromptDocumentUseSchema),
  omitted: z.array(MemoryPromptDocumentUseSchema),
});
export type MemoryPromptBudget = z.infer<typeof MemoryPromptBudgetSchema>;

/** Every bot and Space keeps its MEMORY.md index; other memory documents can be deleted. */
export const MEMORY_INDEX_PATH = "MEMORY.md";
/** What a bot may write to its memory. People can still write more by hand. */
export const BOT_MEMORY_MAX_BYTES = 4 * 1024;
/** A note a person adds by hand; bots read about 32 KB of memory in all, so one note cannot fill it. */
export const MEMORY_NOTE_MAX_BYTES = 24 * 1024;
/** Where notes a person adds by hand are kept, apart from what bots write. */
export const MEMORY_NOTES_FOLDER = "My notes";
/** The stored path for a note name, or null when nothing usable is left of it. */
export function memoryNotePath(name: string): string | null {
  const title = name
    .replace(/[\\/]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.(md|txt|docx?|pdf)$/i, "")
    .slice(0, 80)
    .replace(/^[\s.-]+|[\s.-]+$/g, "");
  return title ? `${MEMORY_NOTES_FOLDER}/${title}.md` : null;
}
export function isDeletableMemoryDocument(path: string): boolean {
  return path !== MEMORY_INDEX_PATH;
}

export const ConnectionSchema = z.object({
  id: Id,
  connectorId: z.string(),
  provider: z.string(),
  displayName: z.string(),
  status: z.enum(["pending", "connected", "revoked", "error"]),
  capabilities: z.array(z.string()),
  createdAt: z.string(),
});
export type Connection = z.infer<typeof ConnectionSchema>;

export const ConnectionCatalogItemSchema = z.object({
  connectorId: z.string(),
  slug: z.string(),
  name: z.string(),
  logo: z.string().nullable(),
  connected: z.boolean(),
  noAuth: z.boolean(),
});
export type ConnectionCatalogItem = z.infer<typeof ConnectionCatalogItemSchema>;

export const ActionApprovalRuleSchema = z.object({
  id: Id,
  effect: z.enum(["always_allow", "require_approval", "deny"]),
  matchKind: z.enum(["tool", "connector", "category", "site"]),
  matchValue: z.string(),
  createdAt: z.string(),
});
export type ActionApprovalRule = z.infer<typeof ActionApprovalRuleSchema>;

/** How much a space asks before acting; see VISION.md. */
export const ApprovalModeSchema = z.enum(["never", "auto", "ask"]);
export type ApprovalMode = z.infer<typeof ApprovalModeSchema>;

export const ActionAutoReviewSettingsSchema = z.object({
  mode: ApprovalModeSchema,
  /** The stored form of `mode`, kept for clients that predate it. */
  enabled: z.boolean(),
  checkerAvailable: z.boolean(),
  skipApprovals: z.boolean(),
});
export type ActionAutoReviewSettings = z.infer<typeof ActionAutoReviewSettingsSchema>;

export const CapabilityInstallSchema = z.object({
  id: Id,
  kind: z.enum(["skill", "plugin", "mcp", "api", "graphql", "connection"]),
  name: z.string(),
  source: z.string(),
  version: z.string().nullable(),
  digest: z.string().nullable(),
  secretConfigured: z.boolean(),
  config: z.record(z.string(), z.unknown()),
  availability: SpaceAvailabilitySchema.optional(),
  createdAt: z.string(),
});
export type CapabilityInstall = z.infer<typeof CapabilityInstallSchema>;

export const PluginPreviewSkillSchema = z.object({
  name: z.string(),
  description: z.string(),
  /** Paths of the reference files that install with the skill. */
  files: z.array(z.string()).optional(),
});
export const PluginPreviewMcpServerSchema = z.object({
  name: z.string(),
  transport: z.enum(["streamable_http", "sse"]),
  endpoint: z.string(),
  staticHeaderKeys: z.array(z.string()),
});
export const PluginPreviewSkippedSchema = z.object({
  kind: z.enum([
    "mcp_stdio",
    "mcp_invalid",
    "skill_invalid",
    "editor_only",
    "unsupported_transport",
    "unsupported_field",
  ]),
  name: z.string(),
  reason: z.string(),
});
export const PluginPreviewSchema = z.object({
  format: z.enum(["agent-plugins", "cursor", "grok"]),
  name: z.string(),
  version: z.string().nullable(),
  description: z.string(),
  author: z.string().nullable(),
  homepage: z.string().nullable(),
  repository: z.string().nullable(),
  license: z.string().nullable(),
  keywords: z.array(z.string()),
  resolvedSha: z.string().regex(/^[a-f0-9]{40}$/),
  /** Immutable source for confirming this preview, present on new API responses. */
  pinnedSource: z.string().optional(),
  /** The source an install of this preview is saved under. */
  installedSource: z.string().optional(),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  skills: z.array(PluginPreviewSkillSchema),
  mcpServers: z.array(PluginPreviewMcpServerSchema),
  skipped: z.array(PluginPreviewSkippedSchema),
  /** Skills left out because a built-in skill has the same name; clients released before it ignore it. */
  builtinNames: z.array(z.string()).optional(),
});
export type PluginPreview = z.infer<typeof PluginPreviewSchema>;

/** A plugin installs as up to two independent parts: its MCP connector and its skills. */
export const PluginPartSchema = z.enum(["connector", "skills"]);
export type PluginPart = z.infer<typeof PluginPartSchema>;

export const PluginMarketplaceEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  displayName: z.string(),
  description: z.string(),
  keywords: z.array(z.string()),
  category: z.string().nullable(),
  logo: z.string().nullable(),
  homepage: z.string().nullable(),
  domains: z.array(z.string()),
  registry: z.string(),
  source: z.string(),
  installedSource: z.string(),
  /** Whether installing adds a remote MCP connector; plugins without one are skill packs. */
  hasConnector: z.boolean(),
  /** Skills, sub-agents and commands, which all install as skills. */
  skillCount: z.number().int().nonnegative(),
});
export type PluginMarketplaceEntry = z.infer<typeof PluginMarketplaceEntrySchema>;
export const PluginMarketplaceCatalogSchema = z.object({
  entries: z.array(PluginMarketplaceEntrySchema),
  unavailableRegistries: z.array(z.string()),
  skippedEntries: z.number().int().nonnegative(),
});
export type PluginMarketplaceCatalog = z.infer<typeof PluginMarketplaceCatalogSchema>;

export const PLUGIN_SUBMISSIONS_PATH = "/api/v1/plugin-submissions";
/** Approved claims, public so the marketing site can show each owner's page at build time. */
export const INTEGRATION_CLAIMS_PATH = "/api/v1/integration-claims";
/** Opened from the email that proves a claimant reads mail at the app's domain. */
export const INTEGRATION_CLAIM_CONFIRM_PATH = "/api/v1/integration-claims/confirm";
export const SUBMIT_PLUGIN_URL = "https://rakazo.com/plugins/submit/";
export const integrationPageUrl = (slug: string) => `https://rakazo.com/integrations/${slug}/`;

/** People type a bare domain like `acme.com`, so a URL without a scheme gets `https://`. */
const HttpsUrlSchema = z
  .string()
  .trim()
  .transform((value) => (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`))
  .pipe(
    z
      .string()
      .max(2048)
      .url()
      .refine((value) => value.startsWith("https://"), "Use an https:// URL"),
  );

export const PluginSubmissionInputSchema = z.object({
  email: z.string().trim().max(254).email(),
  name: z.string().trim().min(1).max(80),
  website: HttpsUrlSchema.optional(),
  logo: HttpsUrlSchema,
  source: HttpsUrlSchema,
  description: z.string().trim().min(1).max(2000),
  testing: z.string().trim().min(1).max(4000),
  tested: z.literal(true),
});
export type PluginSubmissionInput = z.infer<typeof PluginSubmissionInputSchema>;

/** An app's owner claiming its integration page so it links to their site. */
export const IntegrationClaimInputSchema = z.object({
  /** The page's URL slug, as in `integrationPageUrl`. */
  claim: z
    .string()
    .max(100)
    .regex(/^[a-z0-9-]+$/, "Use the page's URL slug"),
  email: z.string().trim().max(254).email(),
  name: z.string().trim().min(1).max(80),
  website: HttpsUrlSchema,
});
export type IntegrationClaimInput = z.infer<typeof IntegrationClaimInputSchema>;

export const IntegrationClaimSchema = z.object({
  slug: z.string(),
  website: z.string(),
});
export type IntegrationClaim = z.infer<typeof IntegrationClaimSchema>;

export const PluginSubmissionStatusSchema = z.enum(["pending", "approved", "rejected"]);
export type PluginSubmissionStatus = z.infer<typeof PluginSubmissionStatusSchema>;

export const PluginSubmissionSchema = PluginSubmissionInputSchema.omit({ tested: true }).extend({
  id: z.string(),
  website: z.string().nullable(),
  logo: z.string().nullable(),
  source: z.string().nullable(),
  testing: z.string().nullable(),
  /** Empty for a claim, which only links the page. */
  description: z.string(),
  /** The integration page URL slug a claim is for; null for plugins. */
  claim: z.string().nullable(),
  status: PluginSubmissionStatusSchema,
  reason: z.string().nullable(),
  createdAt: z.string(),
  reviewedAt: z.string().nullable(),
});
export type PluginSubmission = z.infer<typeof PluginSubmissionSchema>;

export const PluginSubmissionReviewSchema = z.discriminatedUnion("decision", [
  z.object({ id: Id, decision: z.literal("approve") }),
  z.object({ id: Id, decision: z.literal("reject"), reason: z.string().trim().min(1).max(1000) }),
]);
export type PluginSubmissionReview = z.infer<typeof PluginSubmissionReviewSchema>;

export const AccessGrantInputSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).email(),
    creditCents: z.number().int().min(0).max(100_000).default(0),
    freeMonths: z.number().int().min(0).max(12).default(0),
  })
  .refine((grant) => grant.creditCents > 0 || grant.freeMonths > 0, {
    message: "Grant credits, free months, or both",
  });
export type AccessGrantInput = z.input<typeof AccessGrantInputSchema>;

export const AccessGrantSchema = z.object({
  id: Id,
  email: z.string(),
  creditCents: z.number().int(),
  freeMonths: z.number().int(),
  createdBy: z.string().nullable(),
  status: z.enum(["pending", "applied", "revoked"]),
  createdAt: z.string(),
  appliedAt: z.string().nullable(),
});
export type AccessGrant = z.infer<typeof AccessGrantSchema>;

export const IntegrationCatalogSurfaceSchema = z.object({
  kind: z.enum(["mcp", "openapi", "graphql", "cli"]),
  slug: z.string(),
  source: z.string().nullable(),
  auth: z
    .object({
      type: z.enum(["none", "bearer", "header"]),
      headerName: z.string().nullable(),
      note: z.string().nullable(),
    })
    .nullable(),
});
export type IntegrationCatalogSurface = z.infer<typeof IntegrationCatalogSurfaceSchema>;

export const IntegrationCatalogResultSchema = z.object({
  domain: z.string(),
  name: z.string(),
  description: z.string(),
  pageUrl: z.string().nullable(),
  surfaces: z.array(IntegrationCatalogSurfaceSchema),
});
export type IntegrationCatalogResult = z.infer<typeof IntegrationCatalogResultSchema>;

export type { McpTransport } from "./mcp.js";

const McpServerBaseInput = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).default(""),
  enabled: z.boolean().default(true),
  /** Keep this server's tool results whole instead of cutting them to fit context. Omitted keeps the stored value. */
  verbatimResults: z.boolean().optional(),
  /** Update-only: drop the stored static credential (secret/env/headers).
   * OAuth state survives so a connected server stays connected. */
  clearCredential: z.boolean().optional(),
});
const McpOAuthClientFields = {
  clientId: z.string().trim().min(1).max(512),
  clientSecret: z.string().min(1).max(4096).optional(),
  /** Space-separated scopes to request. Empty: the server's advertised scopes. */
  scope: z.string().trim().max(2000).optional(),
  /** Extra authorization request parameters in query-string form, e.g. Google's
   * `access_type=offline&prompt=consent` for a refresh token. */
  authorizationParams: z
    .string()
    .trim()
    .max(1000)
    .refine((value) => {
      try {
        parseMcpOAuthAuthorizationParams(value);
        return true;
      } catch {
        return false;
      }
    }, "Extra authorization parameters cannot set the OAuth flow's own parameters")
    .optional(),
};
/** A client registered with the server's OAuth provider out of band, for
 * providers without dynamic client registration. On update, omit it to keep
 * the stored client and send null to remove it. A remote server discovers its
 * authorization server, so the client is bound to it on first use. */
const McpOAuthClientInput = z.object(McpOAuthClientFields).nullable().optional();
/** A stdio server has no URL to discover from, so its client names the
 * authorization server (its issuer, e.g. https://accounts.google.com). Rakazo
 * runs the OAuth flow and passes the grant through `{{oauth.*}}` env references. */
const McpStdioOAuthClientInput = z
  .object({ ...McpOAuthClientFields, authorizationServer: McpRemoteEndpointSchema })
  .nullable()
  .optional();
export const McpServerConfigInput = z.discriminatedUnion("transport", [
  McpServerBaseInput.extend({
    transport: z.literal("streamable_http"),
    endpoint: McpRemoteEndpointSchema,
    headers: McpHeadersSchema.default({}),
    secret: z.string().max(16384).optional(),
    oauthClient: McpOAuthClientInput,
  }),
  McpServerBaseInput.extend({
    transport: z.literal("sse"),
    endpoint: McpRemoteEndpointSchema,
    headers: McpHeadersSchema.default({}),
    secret: z.string().max(16384).optional(),
    oauthClient: McpOAuthClientInput,
  }),
  McpServerBaseInput.extend({
    transport: z.literal("stdio"),
    command: z.string().min(1).max(512),
    /** Update: send none to keep the stored arguments while the command is unchanged. */
    args: z.array(z.string().max(2048)).max(64).default([]),
    env: z
      .record(z.string().regex(/^[A-Z_][A-Z0-9_]*$/), z.string().max(4096))
      .superRefine((value, ctx) => {
        if (Object.keys(value).length > 32) {
          ctx.addIssue({ code: "custom", message: "At most 32 environment variables are allowed" });
        }
      })
      .default({}),
    /** Update: omit to keep the stored files, send the complete set to replace them. */
    files: McpStdioFilesSchema.optional(),
    secret: z.string().max(16384).optional(),
    oauthClient: McpStdioOAuthClientInput,
  }),
]);
export type McpServerConfigInput = z.infer<typeof McpServerConfigInput>;

/**
 * Last observed launch/discovery outcome of an MCP server. `installing` covers a stdio
 * package being prepared; `unknown` means nothing has tried to reach the server yet.
 */
export const McpServerHealthSchema = z.object({
  status: z.enum(["unknown", "installing", "ok", "error"]),
  /** Redacted, human-readable failure reason (stderr tail included for stdio). */
  message: z.string().nullable(),
  /** A failure the user fixes in the server's settings, so clients can say how. */
  code: z.enum([MCP_OAUTH_CLIENT_REQUIRED]).nullable().optional(),
  toolCount: z.number().int().nonnegative().nullable(),
  checkedAt: z.string().nullable(),
});
export type McpServerHealth = z.infer<typeof McpServerHealthSchema>;

export const McpServerSchema = z.object({
  id: Id,
  spaceId: Id,
  installId: Id.nullable().optional(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  transport: McpTransportSchema,
  endpoint: z.string().url().nullable(),
  command: z.string().nullable(),
  /** Arguments are stored encrypted and never returned. */
  hasArgs: z.boolean(),
  envKeys: z.array(z.string()),
  /** Env variables that receive a credential file's path instead of a value. */
  fileKeys: z.array(z.string()),
  headerKeys: z.array(z.string()),
  hasSecret: z.boolean(),
  oauthStatus: z.enum(["none", "connected", "reconnect"]),
  /** The pre-registered OAuth client, when one is configured. Its secret is never returned. */
  oauthClientId: z.string().nullable(),
  health: McpServerHealthSchema,
  enabled: z.boolean(),
  /** Keep this server's tool results whole instead of cutting them to fit context. */
  verbatimResults: z.boolean().default(false),
  revision: z.number().int().positive(),
  availability: SpaceAvailabilitySchema.optional(),
  /** Every agent can use it; when false, only the agents assigned to it. */
  allBots: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type McpServer = z.infer<typeof McpServerSchema>;

export const BotMcpServerSchema = z.object({
  id: Id,
  botId: Id,
  serverId: Id,
  allowAllTools: z.boolean(),
  allowedTools: z.array(z.string().min(1).max(200)),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BotMcpServer = z.infer<typeof BotMcpServerSchema>;

export const ArtifactSchema = z.object({
  id: Id,
  botId: Id.nullable(),
  groupId: Id.nullable(),
  runId: Id.nullable(),
  name: z.string(),
  description: z.string().nullable(),
  mimeType: z.string(),
  size: z.number().int(),
  version: z.number().int(),
  createdAt: z.string(),
});

export type Artifact = z.infer<typeof ArtifactSchema>;

export const ArtifactVersionSchema = z.object({
  id: Id,
  version: z.number().int(),
  name: z.string(),
  createdAt: z.string(),
});

export type ArtifactVersion = z.infer<typeof ArtifactVersionSchema>;

export const ArtifactWithContentSchema = ArtifactSchema.extend({
  contentBase64: z.string(),
});
export type ArtifactWithContent = z.infer<typeof ArtifactWithContentSchema>;

export const UsageRecordSchema = z.object({
  id: Id,
  botId: Id.nullable(),
  runId: Id.nullable(),
  provider: z.string(),
  model: z.string(),
  inputTokens: z.number().int().nullable(),
  outputTokens: z.number().int().nullable(),
  cacheReadTokens: z.number().int().nullable().optional(),
  cacheWriteTokens: z.number().int().nullable().optional(),
  cacheWrite1hTokens: z.number().int().nullable().optional(),
  reasoningTokens: z.number().int().nullable().optional(),
  totalTokens: z.number().int().nullable().optional(),
  costUsd: z.number().nonnegative().nullable().optional(),
  costSource: z.string().nullable().optional(),
  pricingVersion: z.string().nullable().optional(),
  usageSource: z.string().nullable().optional(),
  callId: z.string().nullable().optional(),
  operationId: z.string().nullable().optional(),
  operationKind: z.enum(["answer", "setup", "retrieval", "subagent", "compaction"]).optional(),
  parentRunId: z.string().nullable().optional(),
  agentId: z.string().nullable().optional(),
  createdAt: z.string(),
});

/**
 * Totals of the calls that reported each figure; null only when none did. `unmeasuredCalls`
 * counts calls without a cost, such as one that failed before the provider replied.
 */
const UsageTotalsSchema = z.object({
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
  totalTokens: z.number().nullable().optional(),
  costUsd: z.number().nullable().optional(),
  modelCalls: z.number().optional(),
  unmeasuredCalls: z.number().optional(),
});
export const UsageSummarySchema = UsageTotalsSchema.extend({
  runs: z.number(),
  models: z
    .array(
      UsageTotalsSchema.required().extend({
        unmeasuredCalls: z.number().optional(),
        provider: z.string(),
        model: z.string(),
      }),
    )
    .optional(),
});
export type UsageSummary = z.infer<typeof UsageSummarySchema>;

export const STAFF_SPENDING_PERIODS = ["7d", "30d", "90d", "all"] as const;
export type StaffSpendingPeriod = (typeof STAFF_SPENDING_PERIODS)[number];

const StaffSpendingTotalsSchema = UsageTotalsSchema.required().extend({
  totalTokens: z.number().nullable(),
  costUsd: z.number().nullable(),
});

/** Company-wide model spending per person, for admins. */
export const StaffSpendingSchema = z.object({
  period: z.enum(STAFF_SPENDING_PERIODS),
  /** Start of the period; null for all time. */
  since: z.string().nullable(),
  totals: StaffSpendingTotalsSchema.extend({ people: z.number() }),
  people: z.array(
    StaffSpendingTotalsSchema.extend({
      userId: z.string(),
      name: z.string(),
      email: z.string(),
      image: z.string().nullable(),
      lastUsedAt: z.string(),
      models: z.array(
        StaffSpendingTotalsSchema.extend({ provider: z.string(), model: z.string() }),
      ),
    }),
  ),
});
export type StaffSpending = z.infer<typeof StaffSpendingSchema>;

export const COMPUTER_UPDATE_STAGES = [
  "preparing",
  "saving",
  "recreating",
  "restoring",
  "reconnecting",
] as const;
export const ComputerUpdateSchema = z.object({
  canReleaseReservation: z.boolean().optional(),
  action: z.enum(["update", "recover"]),
  id: Id,
  botId: Id,
  name: z.string(),
  mode: ComputerModeSchema,
  status: z.enum(["queued", "running", "interrupted", "completed", "failed"]),
  stage: z.enum(COMPUTER_UPDATE_STAGES),
});
export type ComputerUpdate = z.infer<typeof ComputerUpdateSchema>;

export const ComputerStatusSchema = z.object({
  botId: Id,
  mode: ComputerModeSchema,
  kind: SandboxKind,
  state: z.enum(["stopped", "booting", "running", "suspended", "error"]),
  controlHolder: z.enum(["bot", "user", "none"]),
  controlBotId: Id.nullable(),
  takeoverRequested: z.boolean(),
  screenAvailable: z.boolean(),
  screenWidth: z.number().int().positive(),
  screenHeight: z.number().int().positive(),
  homeRevision: z.string().nullable(),
  busyBotName: z.string().nullable(),
  canUpdate: z.boolean(),
  terminalAvailable: z.boolean(),
  /** Set only while the user should see that the disk is nearly full. */
  diskFullPercent: z.number().int().min(0).max(100).optional(),
});
export type ComputerStatus = z.infer<typeof ComputerStatusSchema>;

export const ComputerReleaseReasonSchema = z.enum(["done", "skipped"]);
export type ComputerReleaseReason = z.infer<typeof ComputerReleaseReasonSchema>;

export const MessagingLinkedIdentitySchema = z.object({
  id: Id,
  provider: z.string(),
  address: z.string(),
  botId: Id,
  botName: z.string(),
});
export type MessagingLinkedIdentity = z.infer<typeof MessagingLinkedIdentitySchema>;

export const MessagingInstallationSummarySchema = z.object({
  id: Id,
  provider: z.string(),
  workspaceName: z.string(),
  botId: Id,
  botName: z.string().optional(),
});
export type MessagingInstallationSummary = z.infer<typeof MessagingInstallationSummarySchema>;
export const MessagingInstallationsStatusSchema = z.object({
  available: z.boolean(),
  /** A teammate's workspace in this space accepts the user's personal DM link. */
  personalLinkAvailable: z.boolean().optional(),
  installations: z.array(MessagingInstallationSummarySchema),
});
export type MessagingInstallationsStatus = z.infer<typeof MessagingInstallationsStatusSchema>;

export const MessagingStatusSchema = z.object({
  enabled: z.boolean(),
  /** Messaging platforms mounted on this deployment (sendblue, slack, …). */
  providers: z.array(z.string()),
  /** Where to send a link code, by provider, for platforms reached through one line. */
  addresses: z.record(z.string(), z.string()).optional(),
  /** True when unknown senders auto-provision their own accounts. */
  openSignup: z.boolean(),
  /** The caller's linked chat apps, one entry per (provider, address). */
  identities: z.array(MessagingLinkedIdentitySchema),
});
export type MessagingStatus = z.infer<typeof MessagingStatusSchema>;

export const MessagingChannelMembershipSchema = z.object({
  /** One row per linked identity: the same group can hold two of the caller's. */
  id: Id,
  channelId: Id,
  /** Which of the caller's linked chat apps this membership belongs to. */
  identityId: Id,
  provider: z.string(),
  name: z.string().nullable(),
  status: z.enum(["invited", "approved", "declined", "left"]),
  memberCount: z.number().int().nonnegative(),
});
export type MessagingChannelMembership = z.infer<typeof MessagingChannelMembershipSchema>;

export const MessagingAgentConnectionSchema = z.object({
  id: Id,
  peerBotName: z.string(),
  peerOwnerLabel: z.string(),
  status: z.enum(["pending", "approved", "declined", "revoked"]),
  /** true when the caller's bot is the target (only the target can respond). */
  incoming: z.boolean(),
});
export type MessagingAgentConnection = z.infer<typeof MessagingAgentConnectionSchema>;

export const RunSchema = z.object({
  id: Id,
  userId: Id.optional(),
  botId: Id,
  threadId: Id,
  taskId: Id,
  status: RunStatus,
  trigger: RunTriggerSchema,
  routineId: Id.nullable(),
  modelProvider: z.string().nullable(),
  modelId: z.string().nullable(),
  error: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type Run = z.infer<typeof RunSchema>;

export const ThreadMessagePageSchema = z.object({
  threadId: Id,
  messages: z.array(ThreadMessageSchema),
  olderCursor: z.number().int().nonnegative().nullable(),
  coveredThroughSeq: z.number().int().nonnegative().optional(),
});
export type ThreadMessagePage = z.infer<typeof ThreadMessagePageSchema>;

export const ThreadSnapshotSchema = z.object({
  threadId: Id,
  threadTitle: z.string().nullable().optional(),
  isPrimaryThread: z.boolean().optional(),
  cursor: z.number().int().min(-1),
  messages: z.array(ThreadMessageSchema),
  olderCursor: z.number().int().nonnegative().nullable(),
  botId: Id.optional(),
  groupId: Id.optional(),
  groupName: z.string().optional(),
  members: z.array(GroupMemberSchema).optional(),
  /** Set when a group has colleagues besides its owner. */
  people: z.array(GroupPersonSchema).optional(),
  run: RunSchema.nullable(),
  activeRuns: z.array(RunSchema).optional(),
  computer: ComputerStatusSchema.optional(),
});
export type ThreadSnapshot = z.infer<typeof ThreadSnapshotSchema>;

/** Default maximum number of completion tokens for an OpenAI-compatible connection. */
export const DEFAULT_MODEL_MAX_TOKENS = 4_096;

/** Fallback context window for OpenAI-compatible connections that do not report a size (e.g. Ollama, LM Studio, vLLM). */
export const DEFAULT_MODEL_CONTEXT_WINDOW = 262_144;

export const MAX_MODEL_CONTEXT_WINDOW = 2_147_483_647;

/**
 * Output limits follow the model; the only fixed bound is the context ceiling, and a connection's
 * limit must still leave room for input (`modelOutputLeavesInputRoom`).
 */
export const MAX_MODEL_MAX_TOKENS = MAX_MODEL_CONTEXT_WINDOW;
export function parseModelMaxImagesPerPrompt(
  value: string,
  supportsImages = true,
): number | undefined {
  if (!supportsImages) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 1000 ? parsed : undefined;
}

export function parseModelMaxTokens(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_MODEL_MAX_TOKENS
    ? parsed
    : undefined;
}

export function parseModelContextWindow(value: string): number | undefined {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_MODEL_CONTEXT_WINDOW
    ? parsed
    : undefined;
}

/**
 * JS null/undefined stringifies to the literals "null" / "undefined". Those
 * are not catalog ids; treat them (and blank values) as unset.
 */
export function usableModelId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined") return null;
  return trimmed;
}

/** Connection-declared capabilities; omission means unknown, not a provider default. */
export const CacheCapabilitiesSchema = z.object({
  retentionMs: z.number().int().positive().max(2147483647).optional(),
  minimumTokens: z.number().int().nonnegative().max(2147483647).optional(),
  scope: z.enum(["account", "connection"]),
  retentionMode: z.enum(["none", "short", "long"]).optional(),
  inputCostPerMillion: z.number().nonnegative().optional(),
  readCostPerMillion: z.number().nonnegative().optional(),
  writeCostPerMillion: z.number().nonnegative().optional(),
});
export type CacheCapabilities = z.infer<typeof CacheCapabilitiesSchema>;

export const ModelContextLimitsSchema = z.object({
  cacheCapabilities: CacheCapabilitiesSchema.optional(),
  contextWindow: z.number().int().min(1).max(MAX_MODEL_CONTEXT_WINDOW).optional(),
});
export type ModelContextLimits = z.infer<typeof ModelContextLimitsSchema>;

/** A completion limit must leave capacity for at least one input token. */
export function modelOutputLeavesInputRoom(
  maxTokens: number | null | undefined,
  contextWindow: number | undefined,
): boolean {
  return typeof maxTokens !== "number" || contextWindow === undefined || maxTokens < contextWindow;
}

/** Wire protocol selected for one OpenAI-compatible connection. */
export const ModelApiProtocolSchema = z.enum([
  "chat-completions",
  "responses",
  "anthropic-messages",
]);
export type ModelApiProtocol = z.infer<typeof ModelApiProtocolSchema>;

export const ModelCredentialSchema = z.object({
  /** Computed space preference order; credentials themselves remain newest first. */
  preferenceRank: z.number().int().nonnegative().optional(),
  ...ModelContextLimitsSchema.shape,
  id: Id,
  provider: z.string(),
  label: z.string(),
  hasKey: z.boolean(),
  isDefault: z.boolean(),
  headerNames: z.array(z.string()).optional(),
  baseUrl: z.string().optional(),
  apiProtocol: ModelApiProtocolSchema.optional(),
  accountId: z.string().optional(),
  gatewayId: z.string().optional(),
  modelId: z.string().optional(),
  reasoning: z.boolean().optional(),
  thinkingLevel: ThinkingLevelSchema.nullable().optional(),
  maxTokens: z.number().int().min(1).max(MAX_MODEL_MAX_TOKENS).optional(),
  supportsImages: z.boolean().optional(),
  maxImagesPerPrompt: z.number().int().min(1).max(1000).optional(),
  thinkingLevels: z.array(ThinkingLevelSchema).optional(),
  /** Openai-compatible only; always contains `modelId` when set. */
  enabledModelIds: z.array(z.string()).optional(),
  /** The connection's enabled models that accept images, where it declares them per model. */
  visionModelIds: z.array(z.string()).optional(),
  /** Stored secret kind. Absent when the secret could not be read. */
  authKind: z.enum(["api_key", "oauth", "openai_compatible"]).optional(),
  /**
   * The subscription sign-in was rejected. The stored tokens are gone and the
   * owner has to sign in again. Model choices on this connection are kept.
   */
  reconnectRequired: z.boolean().optional(),
});
export type ModelCredential = z.infer<typeof ModelCredentialSchema>;

export const MAX_MODEL_BACKUPS = 10;
export const ModelBackupChoiceSchema = z.object({
  provider: z.string().trim().min(1).max(128),
  modelId: z.string().trim().min(1).max(512),
});
export type ModelBackupChoice = z.infer<typeof ModelBackupChoiceSchema>;
/** At most MAX_MODEL_BACKUPS choices, each model once. */
export function modelChoiceListSchema<T extends z.ZodType<ModelBackupChoice>>(choice: T) {
  return z
    .array(choice)
    .max(MAX_MODEL_BACKUPS)
    .superRefine((choices, ctx) => {
      const seen = new Set<string>();
      for (const [index, choice] of choices.entries()) {
        // The same model may run on two connections, so a pinned connection is part of it.
        const credentialId = (choice as { credentialId?: string | null }).credentialId ?? null;
        const key = JSON.stringify([choice.provider, choice.modelId, credentialId]);
        if (seen.has(key)) {
          ctx.addIssue({
            code: "custom",
            message: "Backup models must be unique",
            path: [index],
          });
        }
        seen.add(key);
      }
    });
}
export const ModelBackupListSchema = modelChoiceListSchema(ModelBackupChoiceSchema);

export const OPENAI_COMPATIBLE_PROVIDER_ID = "openai-compatible";

export const MAX_ENABLED_MODEL_IDS = 500;

/** An existing connection's id, null for a new one, or omitted for the provider's newest. */
export const ModelConnectionTargetSchema = Id.nullable().optional();

export const MAX_MODEL_CONNECTION_LABEL = 80;
export const ModelConnectionLabelSchema = z.string().trim().min(1).max(MAX_MODEL_CONNECTION_LABEL);

export const CONNECTION_LABEL_MAX_LENGTH = 80;

export const ModelConnectInputSchema = z
  .object({
    ...ModelContextLimitsSchema.shape,
    provider: z.string(),
    apiKey: z.string().optional(),
    accountId: z.string().optional(),
    gatewayId: z.string().optional(),
    headers: ModelHeadersSchema.optional(),
    baseUrl: z.string().optional(),
    apiProtocol: ModelApiProtocolSchema.optional(),
    label: z.string().optional(),
    /**
     * The connection this save updates; null adds another connection for the provider.
     * Older apps omit it and update the provider's newest connection.
     */
    credentialId: ModelConnectionTargetSchema,
    modelId: z.string().optional(),
    reasoning: z.boolean().optional(),
    thinkingLevel: ThinkingLevelSchema.nullable().optional(),
    /** False keeps the current main model; omitted means true. */
    makeDefault: z.boolean().optional(),
    /** Where makeDefault sets the main model; omitted means whichever applies in the Space. */
    scope: SettingsScopeSchema.optional(),
    maxTokens: z.number().int().min(1).max(MAX_MODEL_MAX_TOKENS).nullable().optional(),
    supportsImages: z.boolean().optional(),
    maxImagesPerPrompt: z.number().int().min(1).max(1000).nullable().optional(),
    enabledModelIds: z
      .array(z.string().trim().min(1).max(512))
      .max(MAX_ENABLED_MODEL_IDS)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (!modelOutputLeavesInputRoom(value.maxTokens, value.contextWindow)) {
      ctx.addIssue({
        code: "custom",
        message: "Maximum output tokens must leave room for input",
        path: ["maxTokens"],
      });
    }
    if (isCloudflareModelProvider(value.provider)) {
      if (value.accountId !== undefined && !cloudflareGatewayRoutingId(value.accountId)) {
        ctx.addIssue({
          code: "custom",
          message: cloudflareModelConfigMessage(value.provider),
          path: ["accountId"],
        });
      }
      if (
        isCloudflareAiGatewayProvider(value.provider) &&
        value.gatewayId !== undefined &&
        !cloudflareGatewayRoutingId(value.gatewayId)
      ) {
        ctx.addIssue({
          code: "custom",
          message: cloudflareModelConfigMessage(value.provider),
          path: ["gatewayId"],
        });
      }
    }
    if (value.provider === OPENAI_COMPATIBLE_PROVIDER_ID) {
      if (!value.baseUrl?.trim()) {
        ctx.addIssue({
          code: "custom",
          message: "Base URL is required for OpenAI-compatible models",
          path: ["baseUrl"],
        });
      }
      if (!value.modelId?.trim()) {
        ctx.addIssue({
          code: "custom",
          message: "Model id is required for OpenAI-compatible models",
          path: ["modelId"],
        });
      }
      return;
    }
    const apiKey = value.apiKey?.trim() ?? "";
    if (apiKey.length > 0 && apiKey.length < 8) {
      ctx.addIssue({
        code: "custom",
        message: "API key must contain at least 8 characters",
        path: ["apiKey"],
      });
    }
    // An existing connection can update its output limit without a new key.
    if (!apiKey && value.maxTokens === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "API key must contain at least 8 characters",
        path: ["apiKey"],
      });
    }
  });
export type ModelConnectInput = z.infer<typeof ModelConnectInputSchema>;

export const ModelOAuthSignInModeSchema = z.enum(["device-code", "auth-url"]);
export type ModelOAuthSignInMode = z.infer<typeof ModelOAuthSignInModeSchema>;

const ModelOAuthBeginBaseSchema = z.object({
  loginId: z.string(),
  provider: z.string(),
  verificationUri: z
    .string()
    .url()
    .refine((value) => value.startsWith("https://"), "Expected an HTTPS authorization URL"),
  expiresInSeconds: z.number().int().positive(),
});

export const ModelOAuthBeginSchema = z.discriminatedUnion("mode", [
  ModelOAuthBeginBaseSchema.extend({
    mode: z.literal("device-code"),
    userCode: z.string().min(1),
  }),
  ModelOAuthBeginBaseSchema.extend({ mode: z.literal("auth-url") }),
]);
export type ModelOAuthBegin = z.infer<typeof ModelOAuthBeginSchema>;

export const SpaceMemoryConfigSchema = z.object({
  provider: z.string(),
  settings: z.record(z.string(), z.string()),
  defaultMemoryScope: MemoryScopeSchema,
  updatedAt: z.string(),
});
export type SpaceMemoryConfig = z.infer<typeof SpaceMemoryConfigSchema>;

export const ModelCatalogEntrySchema = z.object({
  /** Omitted by older servers and ordinary chat connections. */
  protocol: z.enum(["chat", "decisions"]).optional(),
  /** Preselected for a new connection when there is no saved model choice. */
  recommended: z.boolean().optional(),
  /** The provider's connections that can run it, when not all of them can. */
  credentialIds: z.array(z.string()).optional(),
  /** Available through the deployment without a personal credential. */
  managed: z.boolean().optional(),
  provider: z.string(),
  providerName: z.string().optional(),
  id: z.string(),
  label: z.string(),
  billing: z.string(),
  auth: z.enum(["api-key", "oauth", "both"]).optional(),
  oauthLabel: z.string().optional(),
  authHint: z.string().optional(),
  subscription: z.boolean().optional(),
  signIn: ModelOAuthSignInModeSchema.optional(),
  reasoning: z.boolean().optional(),
  thinkingLevels: z.array(ThinkingLevelSchema).optional(),
  /** The model reads images. Left out where a connection setting decides it. */
  images: z.boolean().optional(),
  /** Catalog stand-in so a provider appears before the user enters a real model id. */
  placeholder: z.boolean().optional(),
  /** Models share one pinned HTTPS models-list URL that can be probed. */
  catalogProbe: z.boolean().optional(),
  /** Listed by the provider's live models list but not in the bundled catalog. */
  live: z.literal(true).optional(),
});
export type ModelCatalogEntry = z.infer<typeof ModelCatalogEntrySchema>;

export const VoiceCatalogEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  transcribe: z.boolean(),
  keyless: z.boolean().optional(),
});
export type VoiceCatalogEntry = z.infer<typeof VoiceCatalogEntrySchema>;

export const VoiceInfoSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
});
export type VoiceInfo = z.infer<typeof VoiceInfoSchema>;

export const VoiceCredentialSchema = z.object({
  id: Id,
  provider: z.string(),
  hasKey: z.boolean(),
  isDefault: z.boolean(),
  voiceId: z.string(),
  /** Fish speech-model override. Empty uses the deployment default. */
  speechModel: z.string(),
  transcribe: z.boolean(),
  /** Self-hosted server base URL and model ids (never the key). Empty for hosted providers. */
  endpoint: z.string().default(""),
  ttsModel: z.string().default(""),
  sttModel: z.string().default(""),
});
export type VoiceCredential = z.infer<typeof VoiceCredentialSchema>;

export const VoiceStatusSchema = z.object({
  configured: z.boolean(),
  ready: z.boolean(),
  transcribe: z.boolean(),
  provider: z.string().nullable(),
  voiceId: z.string(),
});
export type VoiceStatus = z.infer<typeof VoiceStatusSchema>;

export const DeploymentSettingsSchema = z.object({
  ownerUserId: Id.nullable(),
  signupsEnabled: z.boolean(),
  signupAllowlist: z.array(z.string()),
  hasDeploymentModelCredential: z.boolean(),
  defaultProvider: z.string().nullable(),
  defaultModel: z.string().nullable(),
  computerHost: z.enum(["docker", "this-mac"]).nullable(),
  canChooseHostComputer: z.boolean(),
  sandboxProvider: z.string(),
});

/** Public metadata only; adapter validation and constructor options stay server-side. */
export const ComputerProviderFieldSchema = z.object({
  key: z.string(),
  label: z.string(),
  kind: z.enum(["text", "secret", "url", "select"]),
  required: z.boolean(),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
  validation: z.enum(["public-https"]).optional(),
  /** A saved credential must be re-entered when its destination changes. */
  destination: z.string().optional(),
});
export type ComputerProviderField = z.infer<typeof ComputerProviderFieldSchema>;
export const ComputerProviderDescriptorSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  fields: z.array(ComputerProviderFieldSchema),
  capabilities: z.object({ perAccount: z.boolean() }),
});
export type ComputerProviderDescriptor = z.infer<typeof ComputerProviderDescriptorSchema>;
export const ComputerProviderSettingsSchema = z.object({
  provider: z.string(),
  defaultProvider: z.string(),
  providers: z.array(ComputerProviderDescriptorSchema),
  values: z.record(z.string(), z.string()),
  savedSecrets: z.record(z.string(), z.boolean()),
});
export type ComputerProviderSettings = z.infer<typeof ComputerProviderSettingsSchema>;
export const ComputerProviderUpdateSchema = z.object({
  provider: z.string().trim().min(1).max(64),
  values: z.record(z.string().max(64), z.string().trim().max(4096)).default({}),
});
export type ComputerProviderUpdate = z.infer<typeof ComputerProviderUpdateSchema>;

export const ServerUpdateSourceSchema = z.object({
  repoUrl: z.string().max(400),
  branch: z.string().max(200),
  official: z.boolean(),
});
export type ServerUpdateSource = z.infer<typeof ServerUpdateSourceSchema>;

export const ServerUpdateStepSchema = z.object({
  id: z.string().max(40),
  label: z.string().max(200),
  ok: z.boolean(),
  exitCode: z.number().int().nullable(),
  output: z.string().max(8_001),
});

/** How an update reaches new code: published images, a build on the server, or a git checkout. */
export const ServerUpdateStrategySchema = z.enum(["pull", "build", "checkout"]);
export type ServerUpdateStrategy = z.infer<typeof ServerUpdateStrategySchema>;

/** `sidecar` is the Compose deployment; `checkout` is a supervised source install. */
export const ServerUpdateModeSchema = z.enum(["sidecar", "checkout", "unavailable"]);
export type ServerUpdateMode = z.infer<typeof ServerUpdateModeSchema>;

/**
 * What Settings should render for a deployment owner.
 * `sidecar`: Check / Update / Rollback through the updater sidecar.
 * `compose`: Compose install without a reachable sidecar; show host pull/up commands.
 * `source`: git checkout / `pnpm dev`; show terminal commands, never a fake Apply.
 */
export const ServerUpdateInstallKindSchema = z.enum(["sidecar", "compose", "source"]);
export type ServerUpdateInstallKind = z.infer<typeof ServerUpdateInstallKindSchema>;

export const ServerUpdateRunSchema = z.object({
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  ok: z.boolean(),
  fromCommit: z.string().nullable(),
  toCommit: z.string().nullable(),
  fromTag: z.string().nullable(),
  toTag: z.string().nullable(),
  strategy: ServerUpdateStrategySchema.nullable(),
  repoUrl: z.string().max(400),
  branch: z.string().max(200),
  /**
   * `recreated` means the updater sidecar replaced the containers and no restart is owed.
   * `supervised` means the process exited and its supervisor is bringing it back.
   */
  restart: z.enum(["recreated", "supervised", "manual", "not-required"]),
  restartAdvice: z.string(),
  error: z.string().nullable(),
  steps: z.array(ServerUpdateStepSchema),
});
export type ServerUpdateRun = z.infer<typeof ServerUpdateRunSchema>;

export const ServerUpdateStatusSchema = z.object({
  supported: z.boolean(),
  unsupportedReason: z.string().nullable(),
  installKind: ServerUpdateInstallKindSchema,
  /** Host commands to run when `installKind` is not `sidecar`. Empty when the sidecar applies. */
  manualCommands: z.array(z.string()),
  mode: ServerUpdateModeSchema,
  strategy: ServerUpdateStrategySchema.nullable(),
  strategyNote: z.string().nullable(),
  version: z.string(),
  revision: z.string().nullable(),
  commit: z.string().nullable(),
  branch: z.string().nullable(),
  remoteUrl: z.string().nullable(),
  dirty: z.boolean(),
  dirtyPaths: z.array(z.string()),
  image: z.string().nullable(),
  imageTag: z.string().nullable(),
  previousImageTag: z.string().nullable(),
  canRollback: z.boolean(),
  source: ServerUpdateSourceSchema,
  officialRepoUrl: z.string(),
  restartSupervisor: z.enum(["systemd", "pm2", "declared", "none"]),
  restartAdvice: z.string(),
  running: z.boolean(),
  lastRun: ServerUpdateRunSchema.nullable(),
});
export type ServerUpdateStatus = z.infer<typeof ServerUpdateStatusSchema>;

export const ServerUpdateCheckSchema = z.object({
  status: z.enum(["unavailable", "dirty", "up-to-date", "available"]),
  reason: z.string().nullable(),
  changed: z.array(z.string()),
  commit: z.string().nullable(),
  targetCommit: z.string().nullable(),
  targetTag: z.string().nullable(),
  behindBy: z.number().int().nonnegative(),
});
export type ServerUpdateCheck = z.infer<typeof ServerUpdateCheckSchema>;

export const ServerUpdateRequestSchema = z.object({
  repoUrl: z.string().max(400).optional(),
  branch: z.string().max(200).optional(),
});
export type ServerUpdateRequest = z.infer<typeof ServerUpdateRequestSchema>;

/** Company-wide switches a deployment admin sets for every account. */
export const CompanyFeaturesSchema = z.object({
  /** Cloud computers: the bots' own machines and the Computer panel. */
  computers: z.boolean(),
  /** Managed app connections (Gmail, Slack, calendars and the rest). */
  connectedApps: z.boolean(),
  /** Custom MCP servers members add themselves. */
  mcpServers: z.boolean(),
  /** Installing plugins from the marketplace. */
  plugins: z.boolean(),
  /** Linking Slack, WhatsApp and other messaging apps to bots. */
  messaging: z.boolean(),
  /** Scheduled and watched routines. */
  routines: z.boolean(),
  /** Members connect their own model keys and choose models; off means only the company model runs. */
  memberModels: z.boolean(),
  /** Builder-approved staff build Evolve plugins with OCSC Intelligence and send them to Evolve. */
  evolvePlugins: z.boolean(),
  /** Cursor cloud agents for every space, on the company's Cursor key and monthly run cap. */
  cursorAgents: z.boolean(),
  /** Evolve's tools (voiceover, stock media, project datasheets, people, images, infographics) for every bot. */
  evolveTools: z.boolean(),
  /** Staff may open Connectors, install plugins and add MCP servers; off shows them Coming soon. Admins always can. */
  staffIntegrations: z.boolean(),
  /** Speaking replies, dictation and calls for everyone, on the company voice connection. */
  voice: z.boolean(),
  /** Enter sends a message on computers; phones and tablets always add a new line. */
  sendWithEnter: z.boolean(),
  /** Replies appear as they are written instead of all at once. */
  streamReplies: z.boolean(),
  /** Chats show a card for each tool a bot runs. */
  toolActivity: z.boolean(),
  /** Images from the web load in chats without a tap. */
  webImages: z.boolean(),
  /** People export, import and delete their own account and import agents from other apps. */
  accountData: z.boolean(),
  /** Each person's own logins, cards, API keys and contacts, used by their assistants. */
  personalVault: z.boolean(),
  /** Staff write their own skills and add them from GitHub. Admins always can. Skill packs are not listed. */
  staffSkills: z.boolean(),
  /** Files attached to a chat are indexed with OpenAI so assistants search them by passage. */
  chatFileSearch: z.boolean(),
  /**
   * Assistants draft Outlook emails as cards the person edits and sends themselves. Off, the
   * draft tool is never offered and the send route refuses.
   */
  outlookSend: z.boolean(),
  /**
   * Assistants, in chat and routines, propose which Outlook folder each email belongs in; only the
   * person's press of File on the card moves mail or creates a folder.
   */
  outlookFiling: z.boolean(),
});
export type CompanyFeatures = z.infer<typeof CompanyFeaturesSchema>;
export type CompanyFeatureId = keyof CompanyFeatures;

export const DEFAULT_COMPANY_FEATURES: CompanyFeatures = {
  computers: true,
  connectedApps: true,
  mcpServers: true,
  plugins: true,
  messaging: true,
  routines: true,
  memberModels: true,
  evolvePlugins: false,
  cursorAgents: false,
  evolveTools: true,
  staffIntegrations: false,
  voice: true,
  sendWithEnter: true,
  streamReplies: false,
  toolActivity: false,
  webImages: false,
  accountData: false,
  personalVault: false,
  staffSkills: false,
  chatFileSearch: true,
  outlookSend: false,
  outlookFiling: false,
};

/** Switches an admin can open to chosen people and groups instead of everyone. */
export const AUDIENCE_FEATURES = [
  "cursorAgents",
  "staffIntegrations",
  "connectedApps",
  "plugins",
  "mcpServers",
  "messaging",
  "routines",
  "evolvePlugins",
  "staffSkills",
  "personalVault",
  "outlookSend",
  "outlookFiling",
] as const satisfies readonly CompanyFeatureId[];
export type AudienceFeatureId = (typeof AUDIENCE_FEATURES)[number];

export function isAudienceFeature(feature: CompanyFeatureId): feature is AudienceFeatureId {
  return (AUDIENCE_FEATURES as readonly string[]).includes(feature);
}

/** Only these people and the members of these groups; no audience at all means everyone. */
export const AudienceSchema = z.object({
  userIds: z.array(z.string().trim().min(1).max(64)).max(2000),
  groupIds: z.array(z.string().trim().min(1).max(64)).max(100),
});
export type Audience = z.infer<typeof AudienceSchema>;

/** A named set of staff, such as Developers, that audiences can name. */
export const AccessGroupSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  userIds: z.array(z.string().trim().min(1).max(64)).max(2000),
});
export type AccessGroup = z.infer<typeof AccessGroupSchema>;

/** Whether this person is in the audience; a group that no longer exists admits nobody. */
export function inAudience(
  audience: Audience | undefined,
  groups: readonly AccessGroup[] | undefined,
  userId: string,
): boolean {
  if (!audience) return true;
  if (audience.userIds.includes(userId)) return true;
  return audience.groupIds.some((id) =>
    groups?.some((group) => group.id === id && group.userIds.includes(userId)),
  );
}

/** Stored switches over the defaults, so a switch added later starts at its default. */
export function companyFeaturesFrom(stored: unknown): CompanyFeatures {
  const parsed = CompanyFeaturesSchema.partial().safeParse(stored);
  return { ...DEFAULT_COMPANY_FEATURES, ...(parsed.success ? parsed.data : {}) };
}

/**
 * What a person's bots may do on their computer. "full": everything. "tools": only the OCSC
 * document and video commands and files in the bot's own folder, with no shell, browser, screen
 * or routines. "none": no computer; company tools that run elsewhere still work.
 */
export const COMPUTER_ACCESS_LEVELS = ["full", "tools", "none"] as const;
export const ComputerAccessSchema = z.enum(COMPUTER_ACCESS_LEVELS);
export type ComputerAccess = z.infer<typeof ComputerAccessSchema>;

export const FileCleanupScheduleSchema = z.enum(["daily", "weekly", "off"]);
export type FileCleanupSchedule = z.infer<typeof FileCleanupScheduleSchema>;

export const FileCleanupResultSchema = z.object({
  deletedItems: z.number().int().nonnegative(),
  freedBytes: z.number().nonnegative(),
  /** Set when the run stopped early; what it removed before then still counts. */
  error: z.string().nullable(),
});
export type FileCleanupResult = z.infer<typeof FileCleanupResultSchema>;

/** Whether staff can connect an app, only see it as coming soon, or not see it at all. */
export const STAFF_APP_STATES = ["enabled", "soon", "hidden"] as const;
export const StaffAppStateSchema = z.enum(STAFF_APP_STATES);
export type StaffAppState = z.infer<typeof StaffAppStateSchema>;

/** Apps the company offers staff whether or not a managed app catalog is configured. */
export const COMPANY_APPS = [
  {
    slug: "sharepoint",
    name: "SharePoint",
    logo: "/apps/sharepoint.svg",
    aliases: ["share_point", "sharepoint"],
  },
  { slug: "outlook", name: "Outlook", logo: "/apps/outlook.svg", aliases: ["outlook"] },
  {
    slug: "outlook-calendar",
    name: "Outlook Calendar",
    logo: "/apps/outlook-calendar.svg",
    aliases: ["outlook_calendar", "microsoft_calendar"],
  },
  {
    slug: "microsoft-teams",
    name: "Microsoft Teams",
    logo: "/apps/teams.svg",
    aliases: ["microsoft_teams", "microsoftteams"],
  },
  {
    slug: "microsoft-todo",
    name: "Microsoft To Do",
    logo: "/apps/microsoft-todo.svg",
    aliases: ["microsoft_todo", "ms_todo"],
  },
  {
    slug: "autodesk-forma",
    name: "Autodesk Forma",
    logo: "/apps/autodesk.svg",
    aliases: ["autodesk_forma"],
  },
  {
    slug: "infragrid3d",
    name: "InfraGrid 3D",
    logo: "/apps/infragrid3d.png",
    aliases: ["infragrid", "infragrid_3d"],
    mcpEndpoint: "https://qtmriibdnwhabfwmcfst.supabase.co/functions/v1/mcp",
    tokenHelp: "In InfraGrid 3D, open Settings → Connections and copy your connection token.",
  },
  {
    slug: "autodesk-acc",
    name: "Autodesk Construction Cloud",
    logo: "/apps/autodesk.svg",
    aliases: ["autodesk_acc", "autodesk_construction_cloud"],
  },
] as const satisfies ReadonlyArray<{
  slug: string;
  name: string;
  logo: string;
  aliases: readonly string[];
  /** Connects as a remote MCP server where each person pastes their own token. */
  mcpEndpoint?: string;
  tokenHelp?: string;
}>;

/** Connectors whose connections are apps governed by the staff app settings. */
export const COMPANY_APP_CONNECTORS: readonly string[] = ["composio", "pipedream", "microsoft"];

/** The settings key for a catalog provider slug: its company app when one lists it as an alias. */
export function staffAppKey(provider: string): string {
  const slug = provider.trim().toLowerCase();
  return (
    COMPANY_APPS.find((app) => app.slug === slug || app.aliases.some((a) => a === slug))?.slug ??
    slug
  );
}

/**
 * Once an admin saves the app list, apps not on it are hidden. Before that, catalog apps stay
 * open as they always were and only the company apps wait to be switched on.
 */
export function staffAppState(
  staffApps: Record<string, StaffAppState> | undefined,
  provider: string,
): StaffAppState {
  const key = staffAppKey(provider);
  if (staffApps) return staffApps[key] ?? "hidden";
  return COMPANY_APPS.some((app) => app.slug === key) ? "hidden" : "enabled";
}

/** Endpoints of the company's own MCP apps that staff may use, which run even with custom MCP servers off. */
export function companyMcpEndpoints(
  staffApps: Record<string, StaffAppState> | undefined,
): string[] {
  return COMPANY_APPS.flatMap((app) =>
    "mcpEndpoint" in app && staffAppState(staffApps, app.slug) === "enabled"
      ? [app.mcpEndpoint]
      : [],
  );
}

/** The settings key for a marketplace plugin, from its installed source. */
export function pluginStaffKey(installedSource: string): string {
  return `plugin:${installedSource}`;
}

/** Whether staff see a plugin that adds an app; open until an admin saves the list. */
export function staffPluginEnabled(
  staffApps: Record<string, StaffAppState> | undefined | null,
  installedSource: string,
): boolean {
  return !staffApps || staffApps[pluginStaffKey(installedSource)] === "enabled";
}

/** Whether a non-admin may use this connection; non-app connectors are not governed here. */
export function staffMayUseConnection(
  staffApps: Record<string, StaffAppState> | undefined,
  connection: { connectorId: string; provider: string },
): boolean {
  if (!COMPANY_APP_CONNECTORS.includes(connection.connectorId)) return true;
  return staffAppState(staffApps, connection.provider) === "enabled";
}

/** The company tools that decide which apps one person may use. */
export type StaffAppPolicy = Pick<CompanyTools, "staffApps" | "appAudiences" | "accessGroups">;

/** staffAppState for one person: an enabled app limited to other people is hidden from them. */
export function staffAppStateFor(
  policy: StaffAppPolicy,
  provider: string,
  userId: string,
): StaffAppState {
  const state = staffAppState(policy.staffApps, provider);
  if (state !== "enabled") return state;
  return inAudience(policy.appAudiences?.[staffAppKey(provider)], policy.accessGroups, userId)
    ? "enabled"
    : "hidden";
}

export function staffPluginEnabledFor(
  policy: StaffAppPolicy,
  installedSource: string,
  userId: string,
): boolean {
  return (
    staffPluginEnabled(policy.staffApps, installedSource) &&
    inAudience(policy.appAudiences?.[pluginStaffKey(installedSource)], policy.accessGroups, userId)
  );
}

export function staffMayUseConnectionFor(
  policy: StaffAppPolicy,
  connection: { connectorId: string; provider: string },
  userId: string,
): boolean {
  if (!COMPANY_APP_CONNECTORS.includes(connection.connectorId)) return true;
  return staffAppStateFor(policy, connection.provider, userId) === "enabled";
}

/** Audience key for one integrations.sh domain. */
export function catalogItemKey(domain: string): string {
  return `catalog:${domain.trim().toLowerCase()}`;
}

/**
 * Whether this person may see and add an integrations.sh domain. It has to be enabled first.
 * Admins may use every enabled domain, including one limited to other people.
 */
export function catalogItemOpenTo(
  tools: Pick<CompanyTools, "catalogItems" | "appAudiences" | "accessGroups">,
  domain: string,
  userId: string,
  admin: boolean,
): boolean {
  const key = domain.trim().toLowerCase();
  if (tools.catalogItems?.[key] !== "enabled") return false;
  if (admin) return true;
  return inAudience(tools.appAudiences?.[catalogItemKey(key)], tools.accessGroups, userId);
}

/** Whether an MCP address belongs to a directory service this person may use, by its host. */
export function catalogEndpointOpenTo(
  tools: Pick<CompanyTools, "catalogItems" | "appAudiences" | "accessGroups">,
  endpoint: string,
  userId: string,
  admin: boolean,
): boolean {
  let host: string;
  try {
    host = new URL(endpoint).hostname.toLowerCase();
  } catch {
    return false;
  }
  return Object.keys(tools.catalogItems ?? {}).some(
    (domain) =>
      (host === domain || host.endsWith(`.${domain}`)) &&
      catalogItemOpenTo(tools, domain, userId, admin),
  );
}

export function companyMcpEndpointsFor(policy: StaffAppPolicy, userId: string): string[] {
  return COMPANY_APPS.flatMap((app) =>
    "mcpEndpoint" in app && staffAppStateFor(policy, app.slug, userId) === "enabled"
      ? [app.mcpEndpoint]
      : [],
  );
}

/** A company app as staff and admins see it; ready means it can be connected now. */
export const CompanyAppSchema = z.object({
  slug: z.string(),
  name: z.string(),
  logo: z.string().nullable(),
  state: StaffAppStateSchema,
  ready: z.boolean(),
  /** The connector and provider slug to begin a connection with, when ready. */
  connectorId: z.string().nullable(),
  provider: z.string().nullable(),
  connected: z.boolean(),
  /** Set for an app that connects as a remote MCP server with the person's own token. */
  mcpEndpoint: z.string().url().nullable().optional(),
  tokenHelp: z.string().nullable().optional(),
});
export type CompanyApp = z.infer<typeof CompanyAppSchema>;

/** A SharePoint folder a person lets their assistants read, with everything inside it. */
export const SharePointFolderSchema = z.object({
  driveId: z.string(),
  itemId: z.string(),
  name: z.string(),
  location: z.string(),
  webUrl: z.string().nullable(),
});
export type SharePointFolder = z.infer<typeof SharePointFolderSchema>;

const SharePointRef = z.string().trim().min(1).max(512);
export const SharePointLocationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sites"), query: z.string().max(200).optional() }),
  z.object({ kind: z.literal("libraries"), siteId: SharePointRef }),
  z.object({ kind: z.literal("folder"), driveId: SharePointRef, itemId: SharePointRef }),
]);
export type SharePointLocation = z.infer<typeof SharePointLocationSchema>;

/** One row of the folder picker: a site, a document library or a folder. */
export const SharePointBrowseEntrySchema = z.object({
  kind: z.enum(["site", "library", "folder"]),
  id: z.string(),
  driveId: z.string().optional(),
  name: z.string(),
  detail: z.string().optional(),
});
export type SharePointBrowseEntry = z.infer<typeof SharePointBrowseEntrySchema>;
export const SHAREPOINT_FOLDER_LIMIT = 25;

/** Built-in skills and company tools an admin has switched off for every account; all others are on. */
/** The model a bot started from an Evolve assistant runs on, instead of the company model. */
export const CompanyAssistantModelSchema = z.object({
  /** Applies only while the company model uses this provider, since it runs on the company key. */
  provider: z.string().trim().min(1).max(80),
  modelId: z.string().trim().min(1).max(200),
  /** Null follows the company thinking level. */
  thinkingLevel: ThinkingLevelSchema.nullable(),
});
export type CompanyAssistantModel = z.infer<typeof CompanyAssistantModelSchema>;

/** A reusable company-defined SKILL.md managed in Company Admin and attachable to default agents. */
export const CompanySkillSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(2000),
  content: z.string().min(1).max(100_000),
  /** When true, every staff member's agents can also use this skill on demand. */
  availableToAll: z.boolean().default(false),
  /** When true, hide from the staff Skills catalog even while available to all agents. */
  hiddenFromStaff: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CompanySkill = z.infer<typeof CompanySkillSchema>;

export const CompanySkillCreateInputSchema = z
  .object({
    content: z.string().min(1).max(100_000).optional(),
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().min(1).max(2000).optional(),
    body: z.string().max(100_000).optional(),
    availableToAll: z.boolean().optional(),
    hiddenFromStaff: z.boolean().optional(),
  })
  .superRefine((input, ctx) => {
    if (input.content?.trim()) return;
    if (!input.name?.trim() || !input.description?.trim()) {
      ctx.addIssue({
        code: "custom",
        message: "Provide content (SKILL.md) or name + description (+ optional body)",
        path: ["content"],
      });
    }
  });
export type CompanySkillCreateInput = z.infer<typeof CompanySkillCreateInputSchema>;

export const CompanySkillUpdateInputSchema = z.object({
  id: z.string().trim().min(1).max(80),
  content: z.string().min(1).max(100_000).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().min(1).max(2000).optional(),
  body: z.string().max(100_000).optional(),
  availableToAll: z.boolean().optional(),
  hiddenFromStaff: z.boolean().optional(),
});
export type CompanySkillUpdateInput = z.infer<typeof CompanySkillUpdateInputSchema>;

/** Skill attached to a default agent: "company:<id>" or "builtin:<name>". */
export const AssistantSkillAttachmentSchema = z.object({
  skillKey: z.string().trim().min(1).max(120),
  /** "required" is injected in full on every turn; "available" is listed for skill_read / /Name. */
  mode: z.enum(["required", "available"]),
});
export type AssistantSkillAttachment = z.infer<typeof AssistantSkillAttachmentSchema>;

/** Per-default-agent runtime settings stored in Rakazo, keyed by Evolve assistant UUID. */
export const CompanyAssistantConfigSchema = z.object({
  /** Live company rules always enforced on every reply (both existing and new agents). */
  standingInstructions: z.string().max(40_000).optional(),
  /** Company or built-in skills attached as required ("must use") or available. */
  skills: z.array(AssistantSkillAttachmentSchema).max(50).optional(),
  /** Sampling temperature (0–2); skipped on reasoning models. Null = model default. */
  temperature: z.number().min(0).max(2).nullable().optional(),
  /** Max output tokens cap; null = model default. */
  maxTokens: z.number().int().min(256).max(200_000).nullable().optional(),
  /** Built-in tool names disabled specifically for agents started from this default agent. */
  disabledBuiltinTools: z.array(z.string().trim().min(1).max(80)).max(200).optional(),
  /** Evolve MCP tool names disabled specifically for agents started from this default agent. */
  disabledEvolveTools: z.array(z.string().trim().min(1).max(120)).max(500).optional(),
  /** Built-in skill names disabled specifically for agents started from this default agent. */
  disabledSkills: z.array(z.string().trim().min(1).max(80)).max(200).optional(),
  /** Hidden from the New Agent "Start from" picker without deleting the Evolve assistant. */
  hidden: z.boolean().optional(),
});
export type CompanyAssistantConfig = z.infer<typeof CompanyAssistantConfigSchema>;

export const CompanyToolsSchema = z.object({
  disabledSkills: z.array(z.string().trim().min(1).max(80)).max(200),
  /** Built-in skill / OCSC tool names hidden from the staff Skills catalog even while enabled. */
  hiddenSkills: z.array(z.string().trim().min(1).max(80)).max(200).optional(),
  /** Evolve tool names as Evolve lists them, e.g. "generate_voiceover". */
  disabledTools: z.array(z.string().trim().min(1).max(120)).max(500),
  /** The computer access of everyone without a level of their own. */
  defaultComputerAccess: ComputerAccessSchema,
  /** Files on a computer untouched this long are deleted unless pinned in the bot's Files tab. */
  fileRetentionDays: z.number().int().min(1).max(3650),
  /** Each person's computer storage limit unless an admin set one for them. */
  defaultStorageLimitMb: z.number().int().min(100).max(10_000_000),
  /** How often file cleanup runs; off pauses it, and nothing is deleted until it is on again. */
  fileCleanupSchedule: FileCleanupScheduleSchema,
  /** The hour, UK time, a scheduled cleanup starts. */
  fileCleanupHour: z.number().int().min(0).max(23),
  /** The day a weekly cleanup runs, 0 for Sunday. */
  fileCleanupWeekday: z.number().int().min(0).max(6),
  /** Files bots attached in chats are deleted this long after they were made; null keeps them. */
  chatFileRetentionDays: z.number().int().min(1).max(3650).nullable(),
  /** Keyed by Evolve assistant id; assistants not listed run on the company model. */
  assistantModels: z.record(z.string().uuid(), CompanyAssistantModelSchema).optional(),
  /** Company-managed SKILL.md definitions attachable to default agents or all staff. */
  companySkills: z.array(CompanySkillSchema).max(100).optional(),
  /** Per-default-agent runtime settings (standing rules, skills, tuning, tool overrides). */
  assistantConfigs: z.record(z.string().uuid(), CompanyAssistantConfigSchema).optional(),
  /** Keyed by app slug or pluginStaffKey; once saved, apps not listed are hidden from staff. */
  staffApps: z.record(z.string().trim().min(1).max(2100), StaffAppStateSchema).optional(),
  /** Groups of staff that feature and app audiences name. */
  accessGroups: z.array(AccessGroupSchema).max(100).optional(),
  /** Switches open only to chosen people and groups; a switch not listed is open to everyone. */
  featureAudiences: z.partialRecord(z.enum(AUDIENCE_FEATURES), AudienceSchema).optional(),
  /** Keyed like staffApps; an enabled app not listed is open to all staff. */
  appAudiences: z.record(z.string().trim().min(1).max(2100), AudienceSchema).optional(),
  /**
   * integrations.sh domains an admin has turned on. A domain not listed is hidden from everyone.
   * Who may use an enabled domain is appAudiences["catalog:<domain>"]; no audience means everyone.
   */
  catalogItems: z.record(z.string().trim().min(1).max(253), z.literal("enabled")).optional(),
  /**
   * The Document Library template `ocsc word new` uses when nobody names one; null or absent
   * keeps the built-in OCSC report.
   */
  defaultWordTemplateId: z.string().uuid().nullable().optional(),
  /** Rules for Outlook email filing; absent uses DEFAULT_EMAIL_FILING_POLICY. */
  emailFiling: EmailFilingPolicySchema.optional(),
});
export type CompanyTools = z.infer<typeof CompanyToolsSchema>;

export const DEFAULT_COMPANY_TOOLS: CompanyTools = {
  disabledSkills: [],
  disabledTools: [],
  defaultComputerAccess: "tools",
  fileRetentionDays: 30,
  defaultStorageLimitMb: 5120,
  fileCleanupSchedule: "daily",
  fileCleanupHour: 2,
  fileCleanupWeekday: 0,
  chatFileRetentionDays: null,
  assistantModels: {},
};

export function companyToolsFrom(stored: unknown): CompanyTools {
  const parsed = CompanyToolsSchema.partial().safeParse(stored);
  return { ...DEFAULT_COMPANY_TOOLS, ...(parsed.success ? parsed.data : {}) };
}

/**
 * What an Evolve tool does to Evolve, as Evolve reports it: read changes nothing, files only makes
 * new media files, and add/edit/delete change Evolve records after the person approves a card.
 */
export const EvolveToolAccessSchema = z.enum(["read", "files", "add", "edit", "delete"]);
export type EvolveToolAccess = z.infer<typeof EvolveToolAccessSchema>;

export const CompanyToolEntrySchema = z.object({
  name: z.string(),
  description: z.string(),
  enabled: z.boolean(),
  /** Built-in skills & OCSC Tools only: true when hidden from the staff Skills list while enabled. */
  hidden: z.boolean().optional(),
  /** Evolve tools only; absent for skills. */
  access: EvolveToolAccessSchema.optional(),
  /** What it changes in Evolve, for tools that change anything. */
  changes: z.string().optional(),
  /** Evolve nav_features key this tool needs, for the staff catalogue. */
  page: z.string().optional(),
  /** Catalogue group, such as Learning Centre or Site visits. */
  group: z.string().optional(),
  /** True when every use needs an approval card. */
  approval: z.boolean().optional(),
});

export const EVOLVE_CHANGE_TOOLS = [
  "add_project_deadline",
  "update_project_deadline",
  "add_work_package",
  "update_work_package",
  "delete_work_package",
  "add_project_comment",
  "update_project_comment",
  "delete_project_comment",
  "join_project_team",
  "leave_project_team",
  "check_out_to_site",
  "check_back_in_from_site",
] as const;
export type EvolveChangeTool = (typeof EVOLVE_CHANGE_TOOLS)[number];

export const EvolveChangeLimitSchema = z.object({
  /** 0 pauses the tool for everyone. */
  hour: z.number().int().min(0).max(1000),
  day: z.number().int().min(0).max(5000),
  /** Deletes count projects over a day, everything else over an hour. */
  projects: z.number().int().min(1).max(500),
});

/** Who may change deadlines and work packages through OCSC Intelligence, set in Evolve by its admins. */
export const EvolveSafeguardsSchema = z.object({
  deadlinesTeamOnly: z.boolean(),
  workPackagesTeamOnly: z.boolean(),
  involvedMayChange: z.boolean(),
  noTeamProjects: z.enum(["open", "admins"]),
  limitsApplyToAdmins: z.boolean(),
  refuseDuplicateDeadlines: z.boolean(),
  maxDeadlinesPerProject: z.number().int().min(10).max(5000),
  limits: z.object({
    add_project_deadline: EvolveChangeLimitSchema,
    update_project_deadline: EvolveChangeLimitSchema,
    add_work_package: EvolveChangeLimitSchema,
    update_work_package: EvolveChangeLimitSchema,
    delete_work_package: EvolveChangeLimitSchema,
    add_project_comment: EvolveChangeLimitSchema,
    update_project_comment: EvolveChangeLimitSchema,
    delete_project_comment: EvolveChangeLimitSchema,
    join_project_team: EvolveChangeLimitSchema,
    leave_project_team: EvolveChangeLimitSchema,
    check_out_to_site: EvolveChangeLimitSchema,
    check_back_in_from_site: EvolveChangeLimitSchema,
  }),
});
export type EvolveSafeguards = z.infer<typeof EvolveSafeguardsSchema>;

export const EvolveSafeguardsStateSchema = z.object({
  settings: EvolveSafeguardsSchema,
  defaults: EvolveSafeguardsSchema,
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
  /** The latest changes the AI saved in Evolve, newest first. */
  recent: z.array(
    z.object({
      id: z.string(),
      person: z.string().nullable(),
      tool: z.string(),
      action: z.enum(["add", "update", "delete"]),
      project: z.string().nullable(),
      label: z.string().nullable(),
      at: z.string(),
    }),
  ),
});
export type EvolveSafeguardsState = z.infer<typeof EvolveSafeguardsStateSchema>;

/** What every bot is offered from the company: built-in skills and the Evolve tool set, with its health. */
export const CompanyToolsStateSchema = z.object({
  skills: z.array(CompanyToolEntrySchema),
  evolve: z.object({
    status: z.enum(["ready", "unavailable", "not-configured", "off"]),
    tools: z.array(CompanyToolEntrySchema),
    checkedAt: z.string().datetime().nullable(),
    error: z.string().nullable(),
  }),
});
export type CompanyToolsState = z.infer<typeof CompanyToolsStateSchema>;

export const CompanyComputerPersonSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  /** Null follows the company default. */
  access: ComputerAccessSchema.nullable(),
  effective: ComputerAccessSchema,
  /** Null follows the company default limit. */
  storageLimitMb: z.number().int().nullable(),
  effectiveStorageLimitMb: z.number().int(),
  /** Last measured size of everything on their computers; null before the first measurement. */
  storageUsedBytes: z.number().nonnegative().nullable(),
});

/** Who may use a computer, and how busy the shared computer capacity is. */
export const CompanyComputersStateSchema = z.object({
  defaultAccess: ComputerAccessSchema,
  people: z.array(CompanyComputerPersonSchema),
  capacity: z.object({
    runningComputers: z.number().int().nonnegative(),
    videoSlots: z.number().int().positive(),
    videoRendering: z.number().int().nonnegative(),
    videoQueued: z.number().int().nonnegative(),
  }),
  storage: z.object({
    fileRetentionDays: z.number().int(),
    defaultStorageLimitMb: z.number().int(),
    chatFileRetentionDays: z.number().int().nullable(),
    cleanup: z.object({
      schedule: FileCleanupScheduleSchema,
      hour: z.number().int(),
      weekday: z.number().int(),
      lastRunAt: z.string().datetime().nullable(),
      lastResult: FileCleanupResultSchema.nullable(),
      /** Null while paused. */
      nextRunAt: z.string().datetime().nullable(),
      /** An admin asked for a cleanup that has not finished yet. */
      requested: z.boolean(),
    }),
    /** The server disk holding every computer's files; null where it cannot be read. */
    disk: z.object({ usedBytes: z.number(), totalBytes: z.number() }).nullable(),
  }),
});
export type CompanyComputersState = z.infer<typeof CompanyComputersStateSchema>;

/**
 * One item in a bot's Files tab: a file or folder at the top of the bot's folder, or inside
 * `outputs` or `work`. Cleanup deletes whole items, so a project folder never loses half its files.
 */
export const StoredFileSchema = z.object({
  path: z.string(),
  kind: z.enum(["file", "dir"]),
  size: z.number().nonnegative(),
  files: z.number().int().nonnegative(),
  /** Newest change anywhere inside. */
  modifiedAt: z.string().datetime(),
  pinned: z.boolean(),
  /** When cleanup deletes it; null while pinned. */
  deletesAt: z.string().datetime().nullable(),
});
export type StoredFile = z.infer<typeof StoredFileSchema>;

export const StoredFilesStateSchema = z.object({
  /** False where this server cannot read the bot's folder directly. */
  available: z.boolean(),
  files: z.array(StoredFileSchema),
  usedBytes: z.number().nonnegative(),
  limitBytes: z.number().nonnegative(),
  retentionDays: z.number().int(),
});
export type StoredFilesState = z.infer<typeof StoredFilesStateSchema>;

/** One item in Manage storage: a bot's computer file or folder, or a file a bot attached in a chat. */
export const StorageItemRefSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("computer"),
    botId: z.string().min(1),
    path: z.string().min(1).max(1024),
    /**
     * `home` is a file inside the computer's saved copy. Absent means the document folder
     * Manage storage has always listed.
     */
    source: z.enum(["documents", "home"]).optional(),
  }),
  z.object({ kind: z.literal("chat"), artifactId: z.string().min(1) }),
]);
export type StorageItemRef = z.infer<typeof StorageItemRefSchema>;

export const MAX_STORAGE_SELECTION = 200;

export const MyStorageItemSchema = z.object({
  ref: StorageItemRefSchema,
  name: z.string(),
  botName: z.string().nullable(),
  kind: z.enum(["file", "dir"]),
  size: z.number().nonnegative(),
  modifiedAt: z.string().datetime(),
  /** Chat files cannot be pinned; they are kept by downloading them. */
  pinnable: z.boolean(),
  pinned: z.boolean(),
  /** When cleanup deletes it; null while pinned or while chat files are kept. */
  deletesAt: z.string().datetime().nullable(),
});
export type MyStorageItem = z.infer<typeof MyStorageItemSchema>;

export const MyStorageStateSchema = z.object({
  usedBytes: z.number().nonnegative(),
  limitBytes: z.number().nonnegative(),
  computerBytes: z.number().nonnegative(),
  chatBytes: z.number().nonnegative(),
  computerRetentionDays: z.number().int(),
  chatRetentionDays: z.number().int().nullable(),
  /** Largest first. */
  items: z.array(MyStorageItemSchema),
});
export type MyStorageState = z.infer<typeof MyStorageStateSchema>;

/**
 * The sidebar meters. Storage is bytes. Usage is how much of the monthly allowance is used,
 * with no amount attached, and null when an administrator has not set one.
 */
export const MyMetersSchema = z.object({
  usedBytes: z.number().nonnegative(),
  limitBytes: z.number().nonnegative(),
  /** Temporary working files in the agent workbench cache (auto-cleared). */
  computerBytes: z.number().nonnegative().default(0),
  /** Bot-generated files attached in chats (stored in cloud object storage). */
  chatBytes: z.number().nonnegative().default(0),
  usagePercent: z.number().int().min(0).max(100).nullable(),
  /** A chat file will be deleted within a week. */
  chatExpiring: z.boolean(),
  /** Active routines this person has switched on (every agent). */
  activeRoutines: z.number().int().nonnegative(),
  /** How many they may keep switched on (company default or their override). */
  maxActiveRoutines: z.number().int().nonnegative(),
});
export type MyMeters = z.infer<typeof MyMetersSchema>;

export const CompanyModelSchema = z.object({
  provider: z.string(),
  providerName: z.string().nullable(),
  modelId: z.string(),
  /** The key's last four characters, so an admin can tell which key is saved. */
  keyHint: z.string().nullable(),
  updatedAt: z.string().datetime(),
});
export type CompanyModel = z.infer<typeof CompanyModelSchema>;

export const CompanyProviderKeySchema = z.object({
  provider: z.string(),
  providerName: z.string().nullable(),
  /** The key's last four characters, so an admin can tell which key is saved. */
  keyHint: z.string().nullable(),
  updatedAt: z.string().datetime(),
});
export type CompanyProviderKey = z.infer<typeof CompanyProviderKeySchema>;

export const CompanyAdminStateSchema = z.object({
  model: CompanyModelSchema.nullable(),
  /** Additional company-wide provider API keys (e.g. OpenRouter, Anthropic, Azure). */
  providerKeys: z.array(CompanyProviderKeySchema).default([]),
  /** How hard every bot thinks while members cannot choose models; null is the model's default. */
  thinkingLevel: ThinkingLevelSchema.nullable(),
  /** Models for bots started from an Evolve assistant, keyed by assistant id. */
  assistantModels: z.record(z.string(), CompanyAssistantModelSchema),
  /** Company-defined skills managed in Company Admin. */
  companySkills: z.array(CompanySkillSchema),
  /** Per-default-agent runtime settings, keyed by Evolve assistant id. */
  assistantConfigs: z.record(z.string(), CompanyAssistantConfigSchema),
  /** Null until an admin first saves which apps and plugins staff see. */
  staffApps: z.record(z.string(), StaffAppStateSchema).nullable(),
  /** integrations.sh domains turned on for the company. Missing domains are hidden. */
  catalogItems: z.record(z.string(), z.literal("enabled")),
  /** Who each limited switch and app is open to, and the groups those name. */
  access: z.object({
    groups: z.array(AccessGroupSchema),
    featureAudiences: z.partialRecord(z.enum(AUDIENCE_FEATURES), AudienceSchema),
    appAudiences: z.record(z.string(), AudienceSchema),
  }),
  /** The model set in the server environment, used while no company model is saved. */
  environmentModel: z.object({ provider: z.string(), modelId: z.string() }).nullable(),
  features: CompanyFeaturesSchema,
  tools: CompanyToolsStateSchema,
  emailFiling: EmailFilingPolicySchema,
  computers: CompanyComputersStateSchema,
  /** The emails in RAKAZO_ADMIN_EMAILS. */
  admins: z.array(z.string()),
  /** The voice connection everyone without their own uses. */
  voice: z.object({
    /** Who shares it; null while nobody does. */
    sharedBy: z.object({ userId: z.string(), name: z.string() }).nullable(),
    /** Its provider; null while the sharing admin has no connection. */
    provider: z.string().nullable(),
  }),
  staff: z.object({
    accounts: z.number().int().nonnegative(),
    /** Accounts holding their own model connections, which run instead while member models are on. */
    withOwnModels: z.number().int().nonnegative(),
  }),
});
export type CompanyAdminState = z.infer<typeof CompanyAdminStateSchema>;

/** What AI assistants may do with an Evolve Document Library item. */
export const LibraryAiAccessSchema = z.enum(["read_only", "template", "hidden"]);
export type LibraryAiAccess = z.infer<typeof LibraryAiAccessSchema>;

export const LibraryDocumentSchema = z.object({
  id: z.string(),
  title: z.string(),
  folder: z.string().nullable(),
  fileName: z.string().nullable(),
  type: z.string(),
  aiAccess: LibraryAiAccessSchema,
  /** Whether the document has instructions for the AI, which are edited in Evolve. */
  hasInstructions: z.boolean(),
  /** Only Word files can be templates. */
  canBeTemplate: z.boolean(),
});
export type LibraryDocument = z.infer<typeof LibraryDocumentSchema>;

export const AdminEvolveGroupSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
});
export type AdminEvolveGroup = z.infer<typeof AdminEvolveGroupSchema>;

export const AdminEvolvePersonSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  email: z.string(),
  isAdmin: z.boolean(),
  isLineManager: z.boolean(),
});
export type AdminEvolvePerson = z.infer<typeof AdminEvolvePersonSchema>;

export const AdminVectorStoreSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  fileCount: z.number().int().nonnegative(),
  inProgressCount: z.number().int().nonnegative().default(0),
  failedCount: z.number().int().nonnegative().default(0),
  status: z.string(),
  usageBytes: z.number().nonnegative().default(0),
  createdAt: z.string().nullable(),
});
export type AdminVectorStore = z.infer<typeof AdminVectorStoreSchema>;

export const AdminVectorStoreFileSchema = z.object({
  id: z.string().min(1),
  filename: z.string(),
  bytes: z.number().nonnegative(),
  status: z.string(),
  createdAt: z.string().nullable(),
});
export type AdminVectorStoreFile = z.infer<typeof AdminVectorStoreFileSchema>;

export const AdminVectorStoreUploadInputSchema = z.object({
  vectorStoreId: z.string().regex(/^vs_[A-Za-z0-9_-]{4,120}$/),
  filename: z.string().trim().min(1).max(255),
  /** Base64 file bytes, max 20 MB decoded (~27 MB base64). */
  contentBase64: z.string().min(1).max(28_000_000),
  mimeType: z.string().trim().max(200).optional(),
});
export type AdminVectorStoreUploadInput = z.infer<typeof AdminVectorStoreUploadInputSchema>;

/** Full default agent view combining Evolve assistant row + Rakazo model/config settings. */
export const AdminDefaultAgentSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string(),
  /** Evolve-side model name (used in Evolve chat). */
  evolveModel: z.string(),
  /** Starter prompt copied into new bots when staff start from this default agent. */
  instructions: z.string(),
  /** Evolve system_instructions column (also included in Evolve chat). */
  systemInstructions: z.string(),
  fileSearchEnabled: z.boolean(),
  vectorStoreIds: z.array(z.string()),
  enablePeople: z.boolean(),
  enableResponses: z.boolean(),
  allowedGroupIds: z.array(z.string().uuid()),
  allowedUsers: z.array(z.number().int().positive()),
  isLineManagerOnly: z.boolean(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  /** Rakazo model override on the company key, or null to follow the company model. */
  rakazoModel: CompanyAssistantModelSchema.nullable(),
  /** Rakazo runtime configuration (live standing rules, skills, tuning, tool overrides). */
  config: CompanyAssistantConfigSchema,
});
export type AdminDefaultAgent = z.infer<typeof AdminDefaultAgentSchema>;

const AdminDefaultAgentFieldsSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).default(""),
  evolveModel: z.string().trim().min(1).max(120).optional(),
  instructions: z.string().max(60_000).default(""),
  systemInstructions: z.string().max(60_000).optional(),
  fileSearchEnabled: z.boolean().default(true),
  vectorStoreIds: z
    .array(z.string().regex(/^vs_[A-Za-z0-9_-]{4,120}$/))
    .max(20)
    .default([]),
  enablePeople: z.boolean().default(false),
  enableResponses: z.boolean().default(false),
  allowedGroupIds: z.array(z.string().uuid()).max(200).default([]),
  allowedUsers: z.array(z.number().int().positive()).max(500).default([]),
  isLineManagerOnly: z.boolean().default(false),
  rakazoModel: CompanyAssistantModelSchema.nullable().optional(),
  config: CompanyAssistantConfigSchema.optional(),
});

export const AdminDefaultAgentCreateInputSchema = AdminDefaultAgentFieldsSchema;
export type AdminDefaultAgentCreateInput = z.infer<typeof AdminDefaultAgentCreateInputSchema>;

export const AdminDefaultAgentUpdateInputSchema = AdminDefaultAgentFieldsSchema.partial().extend({
  id: z.string().uuid(),
});
export type AdminDefaultAgentUpdateInput = z.infer<typeof AdminDefaultAgentUpdateInputSchema>;

export const AdminDefaultAgentsStateSchema = z.object({
  agents: z.array(AdminDefaultAgentSchema),
  groups: z.array(AdminEvolveGroupSchema),
  people: z.array(AdminEvolvePersonSchema),
  companySkills: z.array(CompanySkillSchema),
  /** Built-in / OCSC skills available to attach as required or available. */
  builtinSkills: z.array(z.object({ name: z.string(), description: z.string() })),
  /** Built-in tool names that can be turned off per default agent. */
  builtinTools: z.array(z.object({ name: z.string(), description: z.string() })),
});
export type AdminDefaultAgentsState = z.infer<typeof AdminDefaultAgentsStateSchema>;

/** Wire payloads returned by Evolve's evolve-assistants admin.* actions. */
export const EvolveAdminAssistantSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().default(""),
  model: z.string().default("gpt-5"),
  instructions: z.string().default(""),
  systemInstructions: z.string().default(""),
  fileSearchEnabled: z.boolean().default(true),
  vectorStoreIds: z.array(z.string()).default([]),
  enablePeople: z.boolean().default(false),
  enableResponses: z.boolean().default(false),
  allowedGroupIds: z.array(z.string().uuid()).default([]),
  allowedUsers: z.array(z.number().int().positive()).default([]),
  isLineManagerOnly: z.boolean().default(false),
  createdAt: z.string().nullable().default(null),
  updatedAt: z.string().nullable().default(null),
});
export type EvolveAdminAssistant = z.infer<typeof EvolveAdminAssistantSchema>;

export const EvolveAdminListReplySchema = z.object({
  assistants: z.array(EvolveAdminAssistantSchema),
  groups: z.array(AdminEvolveGroupSchema).default([]),
  people: z.array(AdminEvolvePersonSchema).default([]),
});

export const EvolveAdminAssistantReplySchema = z.object({
  assistant: EvolveAdminAssistantSchema,
});

export const EvolveVectorStoresListReplySchema = z.object({
  vectorStores: z.array(AdminVectorStoreSchema),
});

export const EvolveVectorStoreReplySchema = z.object({
  vectorStore: AdminVectorStoreSchema,
});

export const EvolveVectorStoreFilesReplySchema = z.object({
  files: z.array(AdminVectorStoreFileSchema),
});

export const EvolveVectorStoreFileReplySchema = z.object({
  file: AdminVectorStoreFileSchema,
});

/** A page or app anyone besides its owner can open: shared by link, published to Evolve, or frozen. */
export const SharedAppAdminSchema = z.object({
  id: z.string(),
  title: z.string(),
  kind: z.enum(["page", "app", "whiteboard"]),
  owner: z.string(),
  visibility: z.enum(["private", "link", "public"]),
  evolvePluginSlug: z.string().nullable(),
  frozenAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type SharedAppAdmin = z.infer<typeof SharedAppAdminSchema>;

export const CompanyModelInputSchema = z.object({
  provider: z.string().trim().min(1).max(80),
  modelId: z.string().trim().min(1).max(200),
  /** Omit to keep the saved key when only the model changes on the same provider. */
  apiKey: z.string().trim().min(8).max(4000).optional(),
});
export type CompanyModelInput = z.infer<typeof CompanyModelInputSchema>;

export const CompanyProviderKeyInputSchema = z.object({
  provider: z.string().trim().min(1).max(80),
  apiKey: z.string().trim().min(8).max(4000),
});
export type CompanyProviderKeyInput = z.infer<typeof CompanyProviderKeyInputSchema>;

export const MeSchema = z.object({
  /** Company-wide switches. Absent from older servers, which allow everything. */
  features: CompanyFeaturesSchema.optional(),
  /** "provider/modelId" choices an admin limited this person to; empty or absent allows every model. */
  allowedModels: z.array(z.string()).optional(),
  /** Whether a company model runs for everyone who has none of their own. Absent from older servers. */
  companyModelReady: z.boolean().optional(),
  /** What this person's bots may do on their computer. Absent from older servers, which allow everything. */
  computerAccess: ComputerAccessSchema.optional(),
  maxUploadSizeBytes: z.number().int().positive().optional(),
  maxAttachmentsPerMessage: z.number().int().positive().optional(),
  ticketBoardEnabled: z.boolean(),
  phoneCallsEnabled: z.boolean().default(false),
  /**
   * Composer microphone dictation. True when phone calls are on, or when Evolve can
   * transcribe through the plugins connection without a company voice credential.
   * Absent from older servers (treat as phoneCallsEnabled).
   */
  dictationEnabled: z.boolean().optional(),
  /**
   * Assistants reach Evolve through the company connection, signed in as each person. It is
   * set up for the whole company, so nobody can remove it. Absent from older servers.
   */
  companyEvolveTools: z.boolean().optional(),
  /** Operator-configured menu links. Absent from older servers. */
  navLinks: z.array(NavLinkSchema).default([]),
  userId: Id,
  email: z.string().email(),
  name: z.string(),
  spaceId: Id,
  /** Deprecated: app accounts never have server administrator privileges. Always false. */
  isDeploymentOwner: z.boolean(),
  /** Listed in RAKAZO_ADMIN_EMAILS with a verified email: reviews plugins, adds stdio MCP servers, grants access. */
  isAdmin: z.boolean().default(false),
  needsModel: z.boolean(),
  defaultProvider: z.string().nullable(),
  defaultModel: z.string().nullable(),
  /** Provider the active default runs on with the server's own credentials, without a key. */
  hostCredentialProvider: z.string().nullable(),
  /** Kind of those credentials, e.g. "AWS IAM"; set with hostCredentialProvider. */
  hostCredentialSource: z.string().nullable(),
  computerHost: z.enum(["docker", "this-mac"]).nullable(),
  canChooseHostComputer: z.boolean(),
  sandboxProvider: z.string(),
  /** Whether this account can add stdio MCP servers here. Absent from older servers. */
  mcpStdioEnabled: z.boolean().default(false),
  avatarStyle: AvatarStyleSchema,
  /** The icon set new and unpinned bots wear. Absent from servers that predate it. */
  botAvatarSet: BotAvatarSetSchema.optional(),
  /**
   * The user's IANA timezone, or null when unset (bots then see UTC only).
   * Absent from servers that predate it.
   */
  timezone: z.string().nullable().optional(),
  /**
   * The app language last reported for the user, or null until an app reports it.
   * Absent from servers that predate it.
   */
  locale: z.string().nullable().optional(),
  billingEnabled: z.boolean(),
  /** True until a user of a billing deployment answers or skips the signup survey. Absent from older servers. */
  needsSignupSurvey: z.boolean().optional(),
  /** The wallet bots can spend from, when this deployment offers one. Absent from older servers. */
  paymentWalletProvider: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
});
export type Me = z.infer<typeof MeSchema>;

export const MODEL_CREDIT_AMOUNTS = [1000, 2000, 3000, 5000, 10000, 20000, 50000] as const;

/** The vCPUs and memory each computer size provides. */
export const COMPUTER_SIZE_SPECS: Record<ComputerSize, { vcpus: number; memoryGb: number }> = {
  standard: { vcpus: 4, memoryGb: 8 },
  large: { vcpus: 8, memoryGb: 16 },
  xlarge: { vcpus: 16, memoryGb: 32 },
};

/**
 * What an hour of a billed computer counts against the allowance, $0.20, whatever its size: above
 * a small cloud machine's raw price, so the allowance also covers storage and saves.
 */
export const SANDBOX_HOURLY_COST_MICROS = 200_000;
/** What a trial may spend on computers, in cents; ending the trial early starts the full allowance. */
export const TRIAL_SANDBOX_ALLOWANCE_CENTS = 200;
/** The share of a monthly credit plan an organization may also spend on computers. */
export const CREDITS_SANDBOX_ALLOWANCE_PERCENT = 20;

/** Computer hours an allowance in cents buys. */
export function sandboxAllowanceHours(allowanceCents: number): number {
  return (allowanceCents * 10_000) / SANDBOX_HOURLY_COST_MICROS;
}

export const ByokTierSchema = z.enum(["standard", "pro", "max"]);
export type ByokTier = z.infer<typeof ByokTierSchema>;

export interface ByokTierTerms {
  name: string;
  /** Monthly price in cents; `null` on Standard makes the own-model plan free, and hides any other tier. */
  monthlyPriceCents: number | null;
  /** Yearly price in cents; `null` offers the tier monthly only. */
  annualPriceCents: number | null;
  /** What the organization may spend on computers each month, in cents. */
  computerAllowanceCents: number;
  computerSize: ComputerSize;
}

/**
 * The own-model plan's tiers, in order. Standard is the plan new organizations start on; the
 * others add bigger computers and more computer hours.
 */
export const BYOK_TIERS: Record<ByokTier, ByokTierTerms> = {
  standard: {
    name: "Standard",
    monthlyPriceCents: 1500,
    annualPriceCents: 14400,
    computerAllowanceCents: 500,
    computerSize: "standard",
  },
  pro: {
    name: "Pro",
    monthlyPriceCents: 4900,
    annualPriceCents: 46800,
    computerAllowanceCents: 2000,
    computerSize: "large",
  },
  max: {
    name: "Max",
    monthlyPriceCents: 14900,
    annualPriceCents: 142800,
    computerAllowanceCents: 4000,
    computerSize: "xlarge",
  },
};

/** The tier's price for new subscriptions billed every `interval`; null when it is not offered. */
export function byokTierPriceCents(tier: ByokTier, interval: ByokInterval): number | null {
  if (BYOK_TIERS.standard.monthlyPriceCents === null) return null;
  const terms = BYOK_TIERS[tier];
  if (terms.monthlyPriceCents === null) return null;
  return interval === "year" ? terms.annualPriceCents : terms.monthlyPriceCents;
}
/**
 * An invited friend's first trial, in weeks; the invite copy and the trial both read it. The copy
 * is written for a plural number of weeks, so check its wording in every language if this changes.
 */
export const INVITED_TRIAL_WEEKS = 2;
/** Length of a new organization's free trial of the own-model plan, in days. */
export const TRIAL_DAYS = 7;
export const ByokIntervalSchema = z.enum(["month", "year"]);
export type ByokInterval = z.infer<typeof ByokIntervalSchema>;
export const DEFAULT_MONTHLY_CREDIT_AMOUNT = 3000;
export const ModelCreditAmountSchema = z.union(
  MODEL_CREDIT_AMOUNTS.map((amount) => z.literal(amount)),
);

export const SIGNUP_SURVEY_USES = ["personal", "work", "both"] as const;
export const SIGNUP_SURVEY_TEAM_SIZES = ["1", "2-10", "11-50", "51-200", "201+"] as const;

/** Team sizes as shown: en dashes for ranges, and the open-ended bucket as "200+". */
export function signupSurveyTeamSizeLabel(size: (typeof SIGNUP_SURVEY_TEAM_SIZES)[number]): string {
  return size === "201+" ? "200+" : size.replace("-", "–");
}

/** Every answer is optional; an empty survey records that the user skipped it. */
export const SignupSurveySchema = z.object({
  reason: z.string().trim().max(2000).optional(),
  use: z.enum(SIGNUP_SURVEY_USES).optional(),
  /** Only kept when the survey asks it; see signupSurveyAsksTeamSize. */
  teamSize: z.enum(SIGNUP_SURVEY_TEAM_SIZES).optional(),
  source: z.string().trim().max(500).optional(),
});
export type SignupSurvey = z.infer<typeof SignupSurveySchema>;

export function signupSurveyAsksTeamSize(use: SignupSurvey["use"]): boolean {
  return use === "work" || use === "both";
}

/** Where checkout returns: the mobile app's in-app browser instead of the web app. */
export const BillingClientSchema = z.literal("mobile").optional();
/** The deep link the API sends a mobile checkout back to; it closes the in-app browser. */
export const MOBILE_BILLING_CALLBACK_URL = "rakazo://billing";

export const BILLING_CANCELLATION_REASONS = [
  "too_expensive",
  "missing_features",
  "switched_service",
  "unused",
  "customer_service",
  "too_complex",
  "low_quality",
  "other",
] as const;
export type BillingCancellationReason = (typeof BILLING_CANCELLATION_REASONS)[number];

export const BillingStatusSchema = z.object({
  funding: z.enum(["byok", "credits"]).nullable().optional(),
  balanceUsd: z.number().optional(),
  monthlyAmountCents: z.number().int().positive().nullable().optional(),
  creditPurchasesEnabled: z.boolean().optional(),
  /** Monthly price of the own-key plan, as subscribed when the organization has it; `null` when free. */
  byokPriceCents: z.number().int().positive().nullable().optional(),
  /** How often `byokPriceCents` bills. Absent from older servers, which bill monthly. */
  byokInterval: ByokIntervalSchema.optional(),
  /** Yearly price of the own-key plan's tier for new subscriptions, when offered. */
  byokAnnualPriceCents: z.number().int().positive().nullable().optional(),
  /** The own-key plan's tier: the subscribed one, else Standard. Absent from older servers. */
  byokTier: ByokTierSchema.optional(),
  /** The tiers on offer, in order; absent when the own-key plan is free. */
  byokTiers: z
    .array(
      z.object({
        tier: ByokTierSchema,
        name: z.string(),
        monthlyPriceCents: z.number().int().positive(),
        annualPriceCents: z.number().int().positive().nullable(),
        computerSize: ComputerSizeSchema,
        computerHours: z.number().nonnegative(),
      }),
    )
    .optional(),
  /** End of an unpaid own-key organization's free period. */
  byokFreeUntil: z.string().nullable().optional(),
  access: z.boolean(),
  /** Only organization owners start checkout or open the billing portal. */
  canManage: z.boolean(),
  trialAvailable: z.boolean(),
  trialDays: z.number().int().nonnegative(),
  state: z.enum([
    "none",
    "trialing",
    "active",
    "past_due",
    "incomplete",
    "unpaid",
    "paused",
    "canceled",
  ]),
  price: z
    .object({
      amount: z.number().int().nonnegative(),
      currency: z.string(),
      interval: z.enum(["day", "week", "month", "year"]),
      intervalCount: z.number().int().positive(),
    })
    .nullable(),
  seats: z.number().int().nonnegative(),
  trialEndsAt: z.string().nullable(),
  currentPeriodEndsAt: z.string().nullable(),
  cancelAtPeriodEnd: z.boolean(),
  hasCustomer: z.boolean(),
  /** Computer hours left this calendar month; absent when computers have no limit. */
  computerHoursLeft: z.number().nonnegative().nullable().optional(),
  /** Present once the organization has subscribed: its invite link and free months earned. */
  referral: z
    .object({ url: z.string().url(), rewards: z.number().int().nonnegative() })
    .nullable()
    .optional(),
});
export type BillingStatus = z.infer<typeof BillingStatusSchema>;

/** The percent a yearly own-key price saves over twelve months at `monthlyCents`. */
export function byokYearlySavingsPercent(monthlyCents: number, annualCents: number): number {
  return Math.round((1 - annualCents / (monthlyCents * 12)) * 100);
}

/**
 * What switching a paid monthly own-key plan to yearly saves, in percent, or null when the switch
 * is not offered: not the owner, no live monthly plan, or a yearly price that saves nothing.
 */
export function byokYearlySwitchSavings(status: BillingStatus): number | null {
  if (
    !status.canManage ||
    status.funding !== "byok" ||
    status.byokInterval === "year" ||
    status.byokFreeUntil ||
    status.monthlyAmountCents ||
    status.cancelAtPeriodEnd ||
    (status.state !== "active" && status.state !== "trialing") ||
    !status.byokPriceCents ||
    !status.byokAnnualPriceCents
  )
    return null;
  const savings = byokYearlySavingsPercent(status.byokPriceCents, status.byokAnnualPriceCents);
  return savings > 0 ? savings : null;
}

/**
 * Whether an owner can move the own-key plan to another tier: a paid-up plan with no monthly
 * credits that is not cancelling, and another tier to move to.
 */
export function byokTierChangeOffered(status: BillingStatus): boolean {
  return Boolean(
    status.canManage &&
      status.funding === "byok" &&
      !status.byokFreeUntil &&
      !status.monthlyAmountCents &&
      !status.cancelAtPeriodEnd &&
      (status.state === "active" || status.state === "trialing") &&
      status.byokPriceCents &&
      (status.byokTiers?.length ?? 0) > 1,
  );
}

export const AppBootstrapSchema = z.object({
  me: MeSchema,
  bots: z.array(BotSchema),
  groups: z.array(GroupSchema),
  botSections: z.array(BotSectionSchema),
  archivedBots: z.array(BotSchema),
  archivedGroups: z.array(GroupSchema),
  thread: ThreadSnapshotSchema.nullable(),
  routines: z.array(RoutineSchema),
  spaces: z.array(SpaceSchema),
  /** Set when the requested bot is the caller's but lives in another of their Spaces. */
  botSpaceId: Id.optional(),
});
export type AppBootstrap = z.infer<typeof AppBootstrapSchema>;

export const ExportManifestSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string(),
  bot: BotSchema.pick({ name: true, description: true, instructions: true }).extend({
    color: z.string().optional(),
    avatarSet: BotAvatarSetSchema.optional(),
  }),
  memory: z.array(z.object({ path: z.string(), content: z.string() })),
  routines: z.array(RoutineSchema.pick({ name: true, prompt: true, crons: true, timezone: true })),
  files: z.array(
    z.object({ path: z.string(), content: z.string(), encoding: z.literal("base64").optional() }),
  ),
  history: z.array(ThreadMessageSchema),
});
export type ExportManifest = z.infer<typeof ExportManifestSchema>;
