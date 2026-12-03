import {
  contentKeyProviderFromEnv,
  createArtifactStore,
  unwrapEnvFromKeyManager,
} from "@rakazo/adapters";
import { createAuth } from "@rakazo/auth";
import { createDb, runAsSystem } from "@rakazo/db";
import { provisionReviewAccount } from "../review-account.js";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const reset = process.argv.includes("--reset");

await unwrapEnvFromKeyManager();
const { prisma, pool } = createDb(required("DATABASE_URL"), {
  keyProvider: contentKeyProviderFromEnv(),
});

try {
  await runAsSystem("provision isolated app review account", async () => {
    const baseURL = required("BETTER_AUTH_URL");
    const auth = createAuth(prisma, {
      secret: required("BETTER_AUTH_SECRET"),
      baseURL,
      webOrigin: baseURL,
      signupsEnabled: "false",
      signupAllowlist: "",
    });
    const context = await auth.$context;
    const dataDir = process.env.DATA_DIR ?? "./data";
    const artifacts = createArtifactStore(dataDir, prisma);
    const adminEmails = (process.env.RAKAZO_ADMIN_EMAILS ?? "").split(/[\s,]+/).filter(Boolean);

    const result = await provisionReviewAccount({
      prisma,
      artifacts,
      hashPassword: (password) => context.password.hash(password),
      email: required("REVIEW_EMAIL"),
      password: required("REVIEW_PASSWORD"),
      adminEmails,
      reset,
    });

    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          email: result.email,
          userId: result.userId,
          spaceId: result.spaceId,
          createdUser: result.createdUser,
          resetApplied: result.resetApplied,
          bots: result.bots.map((bot) => ({ name: bot.name, created: bot.created })),
          artifacts: result.artifacts.map((artifact) => ({
            name: artifact.name,
            created: artifact.created,
          })),
        },
        null,
        2,
      )}\n`,
    );
  });
} finally {
  await prisma.$disconnect();
  await pool.end();
}
