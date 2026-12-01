import "server-only";
import { db } from "./db";
import type { Prisma } from "./generated/prisma/client";

// The raw-SQL seams the server stores share: one statement, and one transaction.

/** Runs one SQL statement and returns its rows. */
export type RunSql = (query: Prisma.Sql) => Promise<unknown[]>;
export const runDb: RunSql = (query) => db.$queryRaw<unknown[]>(query);

/** Runs `fn` in one transaction; a throw rolls it back. */
export type Transact = <T>(fn: (run: RunSql) => Promise<T>) => Promise<T>;
export const dbTransact: Transact = (fn) =>
  db.$transaction((tx) => fn((query) => tx.$queryRaw<unknown[]>(query)), {
    maxWait: 10_000,
    timeout: 20_000,
  });
