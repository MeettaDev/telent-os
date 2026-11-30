import "server-only";
import { PrismaNeon } from "@prisma/adapter-neon";
import { env } from "./env";
import { PrismaClient } from "./generated/prisma/client";

// Better Auth passes user IDs as strings; users.id and every userId column are integers.
function numericId(value: unknown): unknown {
  if (typeof value === "string") {
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
      throw new Error("Invalid numeric auth user ID");
    }
    return Number(value);
  }
  if (Array.isArray(value)) return value.map(numericId);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, numericId(child)]));
  }
  return value;
}

function normalizeFields(value: unknown, field: "id" | "userId") {
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((entry) => normalizeFields(entry, field));
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === field) Reflect.set(value, key, numericId(child));
    else if (["AND", "OR", "NOT"].includes(key)) normalizeFields(child, field);
  }
}

// Same rule as meetta-v3 server/auth/prisma-auth-ids.ts, for the pulled model names.
function normalizeAuthIds(model: string, args: unknown) {
  if (args === null || typeof args !== "object") return;
  const field = model === "users" ? "id" : model === "accounts" || model === "sessions" ? "userId" : null;
  if (!field) return;
  for (const key of ["where", "data", "create", "update"]) {
    normalizeFields(Reflect.get(args, key), field);
  }
}

// WebSocket pool (not Neon HTTP) so interactive transactions work.
function createDb() {
  return new PrismaClient({
    adapter: new PrismaNeon({ connectionString: env.DATABASE_URL }),
  }).$extends({
    query: {
      $allModels: {
        async $allOperations({ model, args, query }) {
          normalizeAuthIds(model, args);
          return query(args);
        },
      },
    },
  });
}

// One client and pool per process: dev hot reloads would otherwise leave old pools open.
const globalForDb = globalThis as typeof globalThis & { meettaDb?: ReturnType<typeof createDb> };
export const db = (globalForDb.meettaDb ??= createDb());
