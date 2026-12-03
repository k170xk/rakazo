import { randomBytes } from "node:crypto";
import { signupPolicyFromEnv } from "@rakazo/core";
import type { PrismaClient } from "./client.js";
import { runAsSystem } from "./row-security.js";

/**
 * True when an account is marked isolated (for example an App Review demo account) and must
 * never reach Evolve, company skills, company vault items, company apps, or admin controls.
 */
export async function isIsolatedUser(
  prisma: Pick<PrismaClient, "user"> | { user?: { findUnique?: unknown } },
  userId: string,
): Promise<boolean> {
  const findUnique = (prisma as Partial<Pick<PrismaClient, "user">>).user?.findUnique;
  if (typeof findUnique !== "function") return false;
  const row = await runAsSystem("check whether user is isolated", () =>
    (prisma as Pick<PrismaClient, "user">).user.findUnique({
      where: { id: userId },
      select: { isolated: true },
    }),
  );
  return row?.isolated === true;
}

export interface SignupPolicyEnv {
  signupsEnabled: string | undefined;
  signupAllowlist: string | undefined;
  /** When set, signup also creates this permanent company work space and opens there. */
  companyWorkspace?: string | null;
}

type OrganizationClient = Pick<
  PrismaClient,
  "organization" | "member" | "space" | "spaceMember" | "memoryDocument" | "notificationPreference"
>;

function newId(): string {
  return randomBytes(16).toString("hex");
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "P2002");
}

/**
 * An organization owned by `userId`, with a default Space of the same id and name. Each step
 * joins an existing row instead of failing, so a concurrent call with the same slug converges.
 * Returns the organization's id, which is also its default Space's.
 */
export async function createOrganizationWithDefaultSpace(
  prisma: OrganizationClient,
  input: { userId: string; orgId: string; name: string; slug: string },
): Promise<string> {
  const { userId, name, slug } = input;
  let orgId = input.orgId;
  try {
    await prisma.organization.create({
      data: { id: orgId, name, slug, createdAt: new Date() },
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    orgId = (await prisma.organization.findUniqueOrThrow({ where: { slug } })).id;
  }
  // Before the Space, so the trigger joining members to the default Space finds none and the
  // SpaceMember below cannot collide, which would abort a caller's transaction.
  await prisma.member
    .create({
      data: { id: newId(), organizationId: orgId, userId, role: "owner", createdAt: new Date() },
    })
    .catch((error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
    });
  await prisma.space
    .create({
      data: {
        id: orgId,
        organizationId: orgId,
        name,
        isDefault: true,
        createdByUserId: userId,
        createdAt: new Date(),
      },
    })
    .catch((error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
    });
  await prisma.spaceMember
    .create({
      data: {
        id: newId(),
        spaceId: orgId,
        organizationId: orgId,
        userId,
        role: "owner",
        createdAt: new Date(),
      },
    })
    .catch((error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
    });
  const hasMemory = await prisma.memoryDocument.findFirst({
    where: { spaceId: orgId, userId, scope: "user", path: "MEMORY.md" },
  });
  if (!hasMemory) {
    await prisma.memoryDocument
      .create({
        data: {
          spaceId: orgId,
          userId,
          scope: "user",
          path: "MEMORY.md",
          content: "# Space memory\n\nPreferences and context kept within this space live here.\n",
        },
      })
      .catch((error: unknown) => {
        if (!isUniqueViolation(error)) throw error;
      });
  }
  await prisma.notificationPreference
    .create({ data: { spaceId: orgId, userId } })
    .catch((error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
    });
  return orgId;
}

const COMPANY_WORKSPACE_SLUG_PREFIX = "company-";

/** The company work space every person gets beside Personal; it comes back if missing, so it cannot be deleted. */
export function isCompanyWorkspaceSlug(slug: string): boolean {
  return slug.startsWith(COMPANY_WORKSPACE_SLUG_PREFIX);
}

/**
 * Adds the person's own company work space, named `name`, when they have none yet.
 * Returns its default Space id (same as the organization id).
 */
export async function ensureCompanyWorkspace(
  prisma: PrismaClient,
  userId: string,
  name: string,
): Promise<string> {
  const slug = `${COMPANY_WORKSPACE_SLUG_PREFIX}${userId}`;
  const ready = await prisma.organization.findFirst({
    where: { slug, members: { some: { userId } }, spaces: { some: { isDefault: true } } },
    select: { id: true },
  });
  if (ready) return ready.id;
  // Each step joins what a concurrent or interrupted call already made, so this finishes it.
  return createOrganizationWithDefaultSpace(prisma, {
    userId,
    orgId: newId(),
    name,
    slug,
  });
}

/** Provision Personal (and OCSC when configured, except for isolated accounts). Signup never grants deployment administration. */
export async function bootstrapUserSpace(
  prisma: PrismaClient,
  user: { id: string; isolated?: boolean },
  env: SignupPolicyEnv,
): Promise<{ spaceId: string }> {
  // Concurrent bootstraps for the same user (e.g. overlapping first phone inbounds) share the slug.
  const personalSpaceId = await createOrganizationWithDefaultSpace(prisma, {
    userId: user.id,
    orgId: newId(),
    name: "Personal",
    slug: `user-${user.id.slice(0, 12)}`,
  });
  const policy = signupPolicyFromEnv(env);
  await prisma.deploymentSettings.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      ownerUserId: null,
      signupsEnabled: policy.enabled,
      signupAllowlist: policy.allowlist.join(","),
      signupPolicyInitialized: true,
    },
    update: {},
  });
  const isolated = user.isolated ?? (await isIsolatedUser(prisma, user.id));
  const companyName = env.companyWorkspace?.trim();
  if (companyName && !isolated) {
    const companySpaceId = await ensureCompanyWorkspace(prisma, user.id, companyName);
    return { spaceId: companySpaceId };
  }
  return { spaceId: personalSpaceId };
}
