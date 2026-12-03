import { memoryAdapter } from "better-auth/adapters/memory";
import type { Auth } from "./auth";

/** Env values for tests; set before importing any server module. */
export const testEnv = {
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters",
  BETTER_AUTH_URL: "http://localhost:3000",
};

type Row = Record<string, unknown>;
type AdapterOptions = Parameters<ReturnType<typeof memoryAdapter>>[0];
type Adapter = ReturnType<ReturnType<typeof memoryAdapter>>;
type TrxAdapter = Parameters<Parameters<Adapter["transaction"]>[0]>[0];

/** A real Better Auth instance (app config) on an in-memory database. */
export async function createTestAuth(
  options: {
    userCreateError?: Error;
    log?: (line: string) => void;
    recordPasswordChange?: (actorId: number) => Promise<void>;
  } = {},
) {
  Object.assign(process.env, testEnv);
  const { createAuth } = await import("./auth");
  const store: Record<string, Row[]> = { user: [], session: [], account: [], verification: [] };
  let nextUserId = 1;
  // The memory adapter has no serial IDs; assign users.id the way Postgres would.
  const serialCreate = (adapter: TrxAdapter): TrxAdapter["create"] => (args) => {
    // Lets a test simulate a database error, e.g. a unique-email race.
    if (args.model === "user" && options.userCreateError) throw options.userCreateError;
    return args.model === "user" && args.data.id === undefined
      ? adapter.create({ ...args, data: { ...args.data, id: String(nextUserId++) }, forceAllowId: true })
      : adapter.create(args);
  };
  const auth: Auth = createAuth(
    (adapterOptions: AdapterOptions) => {
    const adapter = memoryAdapter(store)(adapterOptions);
    return {
      ...adapter,
      create: serialCreate(adapter),
      transaction: <R>(callback: (trx: TrxAdapter) => Promise<R>) => adapter.transaction((trx) => callback({ ...trx, create: serialCreate(trx) })),
    };
    },
    { log: options.log ?? (() => {}), recordPasswordChange: options.recordPasswordChange ?? (async () => {}) },
  );
  return { auth, store };
}

/** Inserts a user with a credential password, bypassing staff rules (e.g. a student). */
export async function insertUser(
  auth: Auth,
  user: { email: string; role: string; password: string; deactivatedAt?: Date },
) {
  const ctx = await auth.$context;
  const now = new Date();
  const created = await ctx.adapter.create<Record<string, unknown>, { id: string }>({
    model: "user",
    data: {
      name: "Test User",
      email: user.email,
      role: user.role,
      emailVerified: false,
      createdAt: now,
      updatedAt: now,
      deactivatedAt: user.deactivatedAt ?? null,
    },
  });
  await ctx.adapter.create({
    model: "account",
    data: {
      userId: created.id,
      accountId: created.id,
      providerId: "credential",
      password: await ctx.password.hash(user.password),
      createdAt: now,
      updatedAt: now,
    },
  });
  return created;
}

/** Signs in through the real endpoint and returns request headers carrying the session cookie. */
export async function signIn(auth: Auth, email: string, password: string) {
  const response = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  if (!response.ok) throw new Error(`sign-in failed: ${response.status}`);
  const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  return new Headers({ cookie });
}
