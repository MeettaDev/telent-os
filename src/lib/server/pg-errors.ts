import { isStudentDeactivated } from "./student-deactivated";

// Postgres errors as the Prisma driver adapter (P2002 / P2010) or a plain driver reports them.

/** A property of an object-like value, else undefined. */
export const prop = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null
    ? Reflect.get(value, key)
    : undefined;
/** The error's code as a log token, never its message (a database message can quote values); "-" without one. */
export const errorCodeToken = (error: unknown) => {
  const code = prop(error, "code");
  return typeof code === "string" && /^\w{1,10}$/.test(code) ? code : "-";
};
/** The Prisma driver adapter's error cause (P2010), if any. */
const adapterCause = (error: unknown) =>
  prop(prop(prop(error, "meta"), "driverAdapterError"), "cause");
/** Whether a Postgres error has this SQLSTATE, from the adapter cause or a plain driver. */
const hasPgCode = (error: unknown, code: string) =>
  prop(error, "code") === code ||
  prop(adapterCause(error), "originalCode") === code;

/** A Postgres unique violation, as the Prisma driver adapter (P2002 / P2010) or a plain driver reports it. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    prop(error, "code") === "P2002" ||
    prop(adapterCause(error), "kind") === "UniqueConstraintViolation" ||
    hasPgCode(error, "23505")
  );
}

/** A Postgres foreign key violation (23503), from the adapter (P2003 or the adapter cause) or a plain driver. */
export function isForeignKeyViolation(error: unknown): boolean {
  return (
    prop(error, "code") === "P2003" ||
    prop(adapterCause(error), "kind") === "ForeignKeyConstraintViolation" ||
    hasPgCode(error, "23503")
  );
}

/** A Postgres CHECK violation (23514), from the adapter or a plain driver. */
export function isCheckViolation(error: unknown): boolean {
  return hasPgCode(error, "23514");
}

/** Postgres picked this transaction as a deadlock victim (40P01): it was rolled back whole. */
export function isDeadlock(error: unknown): boolean {
  return hasPgCode(error, "40P01");
}

/** A lock wait ran past `lock_timeout` (55P03): nothing of the transaction committed. */
export function isLockTimeout(error: unknown): boolean {
  return hasPgCode(error, "55P03");
}

/** A trigger's refusal (RAISE, P0001), from the adapter cause or a plain driver. */
export function isRaised(error: unknown): boolean {
  return hasPgCode(error, "P0001");
}

/**
 * 28: the one mapper for a staff write's transaction errors under the journey lock. A deactivated
 * student → READ_ONLY; a lock wait, a deadlock or a trigger refusal (the state moved) → STALE; the
 * request key taken → REQUEST_REUSED. null: not a conflict (rethrow).
 */
export function txConflict(error: unknown): "READ_ONLY" | "STALE" | "REQUEST_REUSED" | null {
  if (isStudentDeactivated(error)) return "READ_ONLY";
  if (isLockTimeout(error) || isDeadlock(error) || isRaised(error)) return "STALE";
  if (isUniqueViolation(error)) return "REQUEST_REUSED";
  return null;
}
