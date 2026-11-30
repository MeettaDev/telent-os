import "server-only";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { STAFF_ROLES, staffRoleSchema } from "@/lib/staff-role";
import { staffPasswordSchema } from "@/lib/staff-schemas";
import { db } from "./db";
import { env } from "./env";

type AuthDeps = { log: (line: string) => void };

// The only Better Auth endpoints the admin uses (sign-in form, sign-out, session reads,
// change own password). Every other built-in endpoint (sign-up, update-user, list/revoke
// sessions, ...) answers 404 so a staff session can't reach features we never reviewed.
const ALLOWED_PATHS = new Set(["/sign-in/email", "/sign-out", "/get-session", "/change-password"]);

export function createAuth(
  database: BetterAuthOptions["database"],
  { log }: AuthDeps = { log: (line) => console.info(line) },
) {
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
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (!ALLOWED_PATHS.has(ctx.path)) throw new APIError("NOT_FOUND", { code: "NOT_FOUND", message: "Not found" });
        if (ctx.path !== "/change-password") return;
        // Staff only, and the new password follows the shared rules (Better Auth checks length only).
        const session = await getSessionFromCtx<{ role?: unknown }>(ctx);
        if (!staffRoleSchema.safeParse(session?.user.role).success) {
          throw new APIError("UNAUTHORIZED", { code: "UNAUTHORIZED", message: "Unauthorized" });
        }
        // Decision 6: an own change always ends the user's other sessions; the client can't opt out.
        if (ctx.body?.revokeOtherSessions !== true) {
          throw new APIError("BAD_REQUEST", {
            code: "REVOKE_OTHER_SESSIONS_REQUIRED",
            message: "revokeOtherSessions must be true",
          });
        }
        const parsed = staffPasswordSchema.safeParse(ctx.body?.newPassword);
        if (!parsed.success) {
          // The message is the shared copy key: passwordLength or invalidCharacters.
          throw new APIError("BAD_REQUEST", { code: "INVALID_NEW_PASSWORD", message: parsed.error.issues[0].message });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/change-password" || ctx.context.returned instanceof Error) return;
        // shortcut: a server log line is the only audit record; a durable audit table comes with feature 15.
        const actorId = ctx.context.newSession?.user.id ?? ctx.context.session?.user.id;
        if (actorId) log(`staff.password_change actor=${actorId}`);
      }),
    },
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
