import "server-only";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { STAFF_ROLES, staffRoleSchema } from "@/lib/staff-role";
import { db } from "./db";
import { env } from "./env";

export function createAuth(database: BetterAuthOptions["database"]) {
  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database,
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 8 },
    user: {
      additionalFields: {
        role: {
          type: [...STAFF_ROLES, "student"],
          input: false,
          required: false,
          defaultValue: "student",
        },
      },
    },
    // Separate cookie from mobile web on the same host. Cookie cache stays off (the default)
    // so every getSession re-reads the user's role from `users`.
    advanced: {
      cookiePrefix: "meetta-admin",
      database: {
        // users.id is a Postgres serial; other auth IDs are text.
        generateId: ({ model }) => (model === "user" || model === "users" ? false : crypto.randomUUID()),
      },
    },
    // shortcut: memory store keyed on the client IP Better Auth reads from request headers; before
    // deploying, set advanced.ipAddress (trusted header/proxies for the host) and use database or
    // secondary storage on serverless, or the limit can be bypassed or shared by everyone.
    rateLimit: { enabled: true },
    databaseHooks: {
      session: {
        create: {
          // Only staff may hold an admin session. Same error as a wrong password.
          before: async (session, ctx) => {
            const user = await ctx?.context.adapter.findOne<{ role: unknown }>({
              model: "user",
              where: [{ field: "id", value: String(session.userId) }],
            });
            if (!staffRoleSchema.safeParse(user?.role).success) {
              throw new APIError("UNAUTHORIZED", {
                code: "INVALID_EMAIL_OR_PASSWORD",
                message: "Invalid email or password",
              });
            }
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

// One instance per process: dev hot reloads would otherwise build a new one each time.
const globalForAuth = globalThis as typeof globalThis & { meettaAuth?: Auth };
export const auth = (globalForAuth.meettaAuth ??= createAuth(
  prismaAdapter(db, { provider: "postgresql", usePlural: true, transaction: true }),
));
