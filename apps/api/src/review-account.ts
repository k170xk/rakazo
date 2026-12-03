import { randomUUID } from "node:crypto";
import type { ArtifactStore } from "@rakazo/adapter-kit";
import { createAdapterContext } from "@rakazo/adapter-kit";
import type { Actor, MessageBlock } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { bootstrapUserSpace, createRepos, createThreadMessageInTransaction } from "@rakazo/db";

export const REVIEW_ACCOUNT_DEFAULTS = {
  name: "App Review",
  computerAccess: "none",
  modelAccess: "fixed",
  monthlyBudgetUsd: 5,
  maxActiveRoutines: 1,
  routineRunsPerDay: 5,
} as const;

export const REVIEW_DEMO_BOTS = [
  {
    spawnKey: "review-demo-project-assistant",
    name: "Project Assistant (Demo)",
    description:
      "Sample assistant for drafting checklists, meeting notes, and general project summaries.",
    instructions:
      "You are a helpful general project assistant in a fictional demonstration workspace. Help the user draft checklists, tidy notes, summarise uploaded files, and review photos they attach. Keep replies concise and clear.",
    color: "#3b82f6",
    artifact: {
      clientNonce: "review-demo-checklist-v1",
      name: "Harbourfront-Footbridge-Checklist.md",
      description: "Fictional sample footbridge walkover checklist for App Review testing.",
      mimeType: "text/markdown",
      content: [
        "# Harbourfront Footbridge — Sample Walkover Checklist (Fictional Demo)",
        "",
        "This is a fictional sample file created for testing file viewing, sharing, and AI summaries.",
        "",
        "## Inspection Items",
        "- [x] Timber and anti-slip deck panels: dry, no loose boards observed",
        "- [x] Parapet handrails and balustrade fixings: secure along both spans",
        "- [ ] West ramp bollard lighting: 1 luminaire flickering (schedule replacement)",
        "- [x] Deck drainage scuppers: clear of leaves and debris",
        "- [ ] North abutment expansion joint seal: minor surface cracking, monitor next quarter",
        "- [x] Wayfinding and load-limit signage: clean and legible",
        "",
        "## Next Actions",
        "1. Log flickering bollard lamp on west approach ramp for routine electrical maintenance.",
        "2. Re-check north abutment joint seal during the autumn inspection cycle.",
        "",
      ].join("\n"),
    },
    welcomeText:
      "Welcome to the demo workspace! I am **Project Assistant (Demo)**.\n\nI have attached a fictional sample checklist (`Harbourfront-Footbridge-Checklist.md`) so you can try opening or sharing files, asking me to summarise it, or attaching a photo from your camera or photo library.",
  },
  {
    spawnKey: "review-demo-site-notes",
    name: "Site Notes Helper (Demo)",
    description: "Sample assistant for turning brief site notes and photos into tidy action lists.",
    instructions:
      "You are a helpful site notes assistant in a fictional demonstration workspace. Help turn rough notes, checklists, or attached photos into structured bullet points and clear follow-up actions.",
    color: "#10b981",
    artifact: {
      clientNonce: "review-demo-site-notes-v1",
      name: "Harbourfront-Site-Inspection-Notes.md",
      description: "Fictional sample site walkover notes for App Review testing.",
      mimeType: "text/markdown",
      content: [
        "# Harbourfront Pedestrian Bridge — Sample Site Notes (Fictional Demo)",
        "",
        "Weather: Clear, light breeze, dry surfaces.",
        "",
        "## Observations",
        "1. **Main Span Deck**: Surface grip in good condition after recent cleaning.",
        "2. **East Staircase**: Tactile paving strips intact; handrail paintwork clean.",
        "3. **West Approach Ramp**: One low-level bollard light flickering intermittently.",
        "4. **Drainage Outlets**: Free-flowing with no ponding at low points.",
        "",
        "## Suggested Follow-Up",
        "- Replace west ramp bollard luminaire #3 during scheduled maintenance.",
        "- Keep photo log of north expansion joint for comparison at next visit.",
        "",
      ].join("\n"),
    },
    welcomeText:
      "Hi! I am **Site Notes Helper (Demo)**.\n\nTry opening the fictional sample notes below (`Harbourfront-Site-Inspection-Notes.md`), asking me to turn them into a short email update, or sending a new message with a photo attached.",
  },
] as const;

export interface ProvisionReviewAccountInput {
  prisma: PrismaClient;
  artifacts: ArtifactStore;
  hashPassword: (password: string) => Promise<string>;
  email: string;
  password: string;
  adminEmails?: readonly string[];
  reset?: boolean;
}

export interface ProvisionReviewAccountResult {
  userId: string;
  email: string;
  spaceId: string;
  createdUser: boolean;
  resetApplied: boolean;
  bots: Array<{ id: string; name: string; spawnKey: string; created: boolean }>;
  artifacts: Array<{ id: string; name: string; clientNonce: string; created: boolean }>;
}

/**
 * Idempotently creates or updates an isolated, non-staff App Review credential account
 * with strict caps and 100% fictional demo bots/files in its private Personal Space.
 */
export async function provisionReviewAccount(
  input: ProvisionReviewAccountInput,
): Promise<ProvisionReviewAccountResult> {
  const email = input.email.trim().toLowerCase();
  if (!email.includes("@")) {
    throw new Error("REVIEW_EMAIL must be a valid email address");
  }
  if (input.password.length < 16) {
    throw new Error("REVIEW_PASSWORD must contain at least 16 characters");
  }
  const admins = (input.adminEmails ?? []).map((entry) => entry.trim().toLowerCase());
  if (admins.includes(email)) {
    throw new Error("REVIEW_EMAIL must never be listed in RAKAZO_ADMIN_EMAILS");
  }

  const existing = await input.prisma.user.findUnique({
    where: { email },
    select: { id: true, isolated: true },
  });
  if (existing && !existing.isolated) {
    throw new Error(
      `Refusing to provision ${email}: an existing non-isolated account already uses that email`,
    );
  }

  const passwordHash = await input.hashPassword(input.password);
  let userId: string;
  let createdUser = false;

  if (!existing) {
    userId = randomUUID();
    createdUser = true;
    await input.prisma.user.create({
      data: {
        id: userId,
        name: REVIEW_ACCOUNT_DEFAULTS.name,
        email,
        emailVerified: true,
        isolated: true,
        computerAccess: REVIEW_ACCOUNT_DEFAULTS.computerAccess,
        modelAccess: REVIEW_ACCOUNT_DEFAULTS.modelAccess,
        monthlyBudgetUsd: REVIEW_ACCOUNT_DEFAULTS.monthlyBudgetUsd,
        maxActiveRoutines: REVIEW_ACCOUNT_DEFAULTS.maxActiveRoutines,
        routineRunsPerDay: REVIEW_ACCOUNT_DEFAULTS.routineRunsPerDay,
        allowedModels: [],
        accounts: {
          create: {
            id: randomUUID(),
            accountId: userId,
            providerId: "credential",
            password: passwordHash,
          },
        },
      },
    });
  } else {
    userId = existing.id;
    await input.prisma.user.update({
      where: { id: userId },
      data: {
        name: REVIEW_ACCOUNT_DEFAULTS.name,
        emailVerified: true,
        isolated: true,
        computerAccess: REVIEW_ACCOUNT_DEFAULTS.computerAccess,
        modelAccess: REVIEW_ACCOUNT_DEFAULTS.modelAccess,
        monthlyBudgetUsd: REVIEW_ACCOUNT_DEFAULTS.monthlyBudgetUsd,
        maxActiveRoutines: REVIEW_ACCOUNT_DEFAULTS.maxActiveRoutines,
        routineRunsPerDay: REVIEW_ACCOUNT_DEFAULTS.routineRunsPerDay,
        allowedModels: [],
      },
    });
    const credentialAccount = await input.prisma.account.findFirst({
      where: { userId, providerId: "credential" },
      select: { id: true },
    });
    if (credentialAccount) {
      await input.prisma.account.update({
        where: { id: credentialAccount.id },
        data: { password: passwordHash },
      });
    } else {
      await input.prisma.account.create({
        data: {
          id: randomUUID(),
          userId,
          accountId: userId,
          providerId: "credential",
          password: passwordHash,
        },
      });
    }
  }

  // Bootstrap only the private Personal Space; never create a company workspace.
  const { spaceId } = await bootstrapUserSpace(
    input.prisma,
    { id: userId, isolated: true },
    { signupsEnabled: "false", signupAllowlist: "", companyWorkspace: null },
  );

  // Keep public sign-ups closed.
  await input.prisma.deploymentSettings.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      signupsEnabled: false,
      signupAllowlist: "",
      signupPolicyInitialized: true,
    },
    update: {
      signupsEnabled: false,
      signupPolicyInitialized: true,
    },
  });

  const actor: Actor = { userId, spaceId, email, isDeploymentOwner: false };
  const resetApplied = Boolean(input.reset);
  const spawnKeys = REVIEW_DEMO_BOTS.map((bot) => bot.spawnKey);
  const artifactNonces = REVIEW_DEMO_BOTS.map((bot) => bot.artifact.clientNonce);

  if (resetApplied) {
    // Clear existing sessions and recreate the seeded fictional demo bots and sample files.
    await input.prisma.session.deleteMany({ where: { userId } });
    const existingArtifacts = await input.prisma.artifact.findMany({
      where: { spaceId, userId, clientNonce: { in: artifactNonces } },
      select: { id: true, storageKey: true },
    });
    const adapterCtx = createAdapterContext(
      { spaceId, userId },
      "review-account",
      "provision-review-account-reset",
    );
    for (const row of existingArtifacts) {
      await input.artifacts.remove(row.storageKey, adapterCtx).catch(() => undefined);
    }
    await input.prisma.artifact.deleteMany({
      where: { spaceId, userId, clientNonce: { in: artifactNonces } },
    });
    await input.prisma.bot.deleteMany({
      where: { spaceId, userId, spawnKey: { in: spawnKeys } },
    });
  }

  const repos = createRepos(input.prisma);
  const botsResult: ProvisionReviewAccountResult["bots"] = [];
  const artifactsResult: ProvisionReviewAccountResult["artifacts"] = [];

  for (const spec of REVIEW_DEMO_BOTS) {
    const existingBot = await input.prisma.bot.findFirst({
      where: { spaceId, userId, spawnKey: spec.spawnKey },
      select: { id: true, name: true, thread: { select: { id: true } } },
    });

    const bot =
      existingBot ??
      (await repos.createBot(actor, {
        name: spec.name,
        description: spec.description,
        instructions: spec.instructions,
        notifyOnFinish: true,
        dailyCheckIns: false,
        fleetManagement: false,
        color: spec.color,
        spawnKey: spec.spawnKey,
      }));

    botsResult.push({
      id: bot.id,
      name: spec.name,
      spawnKey: spec.spawnKey,
      created: !existingBot,
    });

    const existingArtifact = await input.prisma.artifact.findFirst({
      where: { spaceId, userId, clientNonce: spec.artifact.clientNonce },
      select: { id: true, name: true, mimeType: true, size: true },
    });

    let artifactRow = existingArtifact;
    if (!artifactRow) {
      const bytes = new TextEncoder().encode(spec.artifact.content);
      const adapterCtx = createAdapterContext(
        { spaceId, userId },
        bot.id,
        `provision-review-account-${spec.spawnKey}`,
      );
      const stored = await input.artifacts.put(
        {
          name: spec.artifact.name,
          mimeType: spec.artifact.mimeType,
          bytes,
        },
        adapterCtx,
      );
      artifactRow = await input.prisma.artifact.create({
        data: {
          spaceId,
          userId,
          botId: bot.id,
          name: spec.artifact.name,
          description: spec.artifact.description,
          mimeType: spec.artifact.mimeType,
          size: bytes.byteLength,
          hash: stored.hash,
          storageKey: stored.id,
          clientNonce: spec.artifact.clientNonce,
        },
        select: { id: true, name: true, mimeType: true, size: true },
      });
    }

    artifactsResult.push({
      id: artifactRow.id,
      name: artifactRow.name,
      clientNonce: spec.artifact.clientNonce,
      created: !existingArtifact,
    });

    // Seed the short starter conversation if the bot's default thread has no messages yet.
    const threadId =
      "threadId" in bot && typeof bot.threadId === "string"
        ? bot.threadId
        : (existingBot?.thread?.id ??
          (
            await input.prisma.thread.findFirst({
              where: { botId: bot.id, spaceId, userId },
              select: { id: true },
            })
          )?.id);

    if (threadId) {
      const existingMessages = await input.prisma.message.count({ where: { threadId } });
      if (existingMessages === 0) {
        const blocks: MessageBlock[] = [
          { kind: "text", text: spec.welcomeText },
          {
            kind: "file",
            artifactId: artifactRow.id,
            name: artifactRow.name,
            mimeType: artifactRow.mimeType,
            size: artifactRow.size,
          },
        ];
        await input.prisma.$transaction(async (tx) => {
          await createThreadMessageInTransaction(tx, {
            threadId,
            role: "bot",
            botId: bot.id,
            blocks,
            clientNonce: `${spec.spawnKey}:welcome-v1`,
            markUnread: false,
          });
        });
      }
    }
  }

  return {
    userId,
    email,
    spaceId,
    createdUser,
    resetApplied,
    bots: botsResult,
    artifacts: artifactsResult,
  };
}
