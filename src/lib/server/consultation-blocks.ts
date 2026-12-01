import "server-only";
import {
  createBlockInputSchema,
  removeBlockInputSchema,
  type CreateBlockResult,
  type RemoveBlockResult,
} from "@/features/consultations/types";
import { db } from "./db";
import { isCheckViolation } from "./pg-errors";

// Staff block and unblock consultation times (feature doc 03.6). A block only stops new bookings.

type GetStaff = () => Promise<{ userId: number } | null>;

/** A block as Yangon wall-clock bounds: [from + fromHour, to + toHour). */
export type BlockRange = {
  from: string;
  fromHour: number;
  to: string;
  toHour: number;
  note: string | null;
  userId: number;
};

export type BlockStore = {
  /** One INSERT of an unexpired block; false when it already ended (nothing written). */
  insert(range: BlockRange): Promise<boolean>;
  /** Soft delete of an active block; false when it is missing or already removed. */
  remove(blockId: string, userId: number): Promise<boolean>;
};

const YANGON = "Asia/Yangon";

/** The SQL store on a client; a transaction client lets the SQL be checked against Neon and rolled back. */
export const sqlBlockStore = (
  client: Pick<typeof db, "$queryRaw">,
): BlockStore => ({
  async insert({ from, fromHour, to, toHour, note, userId }) {
    // Yangon boundaries in SQL (the database runs in GMT).
    const rows = await client.$queryRaw<unknown[]>`
      WITH r AS (
        SELECT (${from}::date + make_interval(hours => ${fromHour}::int))::timestamp AT TIME ZONE ${YANGON} AS s,
               (${to}::date + make_interval(hours => ${toHour}::int))::timestamp AT TIME ZONE ${YANGON} AS e)
      INSERT INTO consultation_blocks (starts_at, ends_at, note, created_by)
      SELECT s, e, ${note}, ${userId}::int FROM r WHERE e > now()
      RETURNING id`;
    return rows.length > 0;
  },
  async remove(blockId, userId) {
    const rows = await client.$queryRaw<unknown[]>`
      UPDATE consultation_blocks SET removed_at = now(), removed_by = ${userId}::int
      WHERE id = ${blockId}::uuid AND removed_at IS NULL
      RETURNING id`;
    return rows.length > 0;
  },
});

export function createBlockActions({
  getStaff,
  store = sqlBlockStore(db),
}: {
  getStaff: GetStaff;
  store?: BlockStore;
}) {
  return {
    async createBlock(input: unknown): Promise<CreateBlockResult> {
      const staff = await getStaff();
      if (!staff) return { ok: false, code: "FORBIDDEN" };
      const parsed = createBlockInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const block = parsed.data;
      const range =
        block.kind === "slot"
          ? {
              from: block.date,
              fromHour: block.hour,
              to: block.date,
              toHour: block.hour + 1,
            }
          : block.kind === "day"
            ? { from: block.date, fromHour: 0, to: block.date, toHour: 24 }
            : { from: block.from, fromHour: 0, to: block.to, toHour: 24 };
      let inserted: boolean;
      try {
        inserted = await store.insert({
          ...range,
          note: block.note,
          userId: staff.userId,
        });
      } catch (error) {
        if (isCheckViolation(error)) return { ok: false, code: "INVALID" };
        throw error;
      }
      return inserted ? { ok: true } : { ok: false, code: "INVALID" };
    },
    async removeBlock(input: unknown): Promise<RemoveBlockResult> {
      const staff = await getStaff();
      if (!staff) return { ok: false, code: "FORBIDDEN" };
      const parsed = removeBlockInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, code: "INVALID" };
      const removed = await store.remove(parsed.data.blockId, staff.userId);
      return removed ? { ok: true } : { ok: false, code: "NOT_FOUND" };
    },
  };
}
