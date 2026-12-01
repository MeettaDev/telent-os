import "server-only";
import { z } from "zod";
import {
  recordConsultationInputSchema,
  type RecordConsultationResult,
} from "@/features/students/types/detail";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";

// Record consultation (feature doc 04.1): a walk-in that already happened becomes a completed
// booking on the student's active journey. Any staff member may record.

type GetStaff = () => Promise<{ userId: number } | null>;
export type RecordRow = z.output<typeof recordConsultationInputSchema> & { staffId: number };
/**
 * Why nothing was inserted. `recorded`: a completed booking already sits at that time (a retry);
 * `done`: the journey has any completed booking (final, as in 03).
 */
export type RecordState = {
  journey: boolean;
  future: boolean;
  open: boolean;
  recorded: boolean;
  done: boolean;
};

export type RecordStore = {
  /** One conditional INSERT; false when no row was inserted. */
  insert(row: RecordRow): Promise<boolean>;
  state(row: RecordRow): Promise<RecordState>;
};

const sql = Prisma.sql;
// The chosen Yangon wall-clock hour as an instant.
const at = (r: RecordRow) =>
  sql`((${r.date}::date + ${r.hour}::int * interval '1 hour') AT TIME ZONE 'Asia/Yangon')`;
// The newest active journey id of a `role = 'student'` user (as the detail page shows it), or null:
// always one row.
const journey = (r: RecordRow) => sql`(SELECT j.id FROM student_journeys j
  JOIN users u ON u.id = j.student_id AND u.role = 'student'
  WHERE j.student_id = ${r.studentId}::int AND j.status = 'active' ORDER BY j.created_at DESC LIMIT 1)`;
const open = sql`b.status IN ('scheduled', 'delayed')`;
const done = sql`b.status = 'completed'`;
const recorded = (r: RecordRow) => sql`${done} AND b.starts_at = ${at(r)}`;

/** The SQL store on a client; a transaction client lets the SQL be checked against Neon and rolled back. */
export const sqlRecordStore = (client: Pick<typeof db, "$queryRaw">): RecordStore => ({
  async insert(r) {
    // shortcut: two simultaneous identical submits can both insert (no lock); fine for a staff dialog.
    const rows = await client.$queryRaw<unknown[]>`
      INSERT INTO booking (journey_id, mode, starts_at, timezone, status, completed_at, completed_by)
      SELECT j.id, ${r.mode}, ${at(r)}, 'Asia/Yangon', 'completed', now(), ${r.staffId}::int
      FROM (SELECT ${journey(r)} AS id) j
      WHERE j.id IS NOT NULL AND ${at(r)} <= now()
        AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = j.id
          AND (${open} OR ${done}))
      RETURNING id`;
    return rows.length > 0;
  },
  async state(r) {
    const [row] = await client.$queryRaw<RecordState[]>`
      SELECT j.id IS NOT NULL AS journey, ${at(r)} > now() AS future,
        EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = j.id AND ${open}) AS open,
        EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = j.id AND ${recorded(r)}) AS recorded,
        EXISTS (SELECT 1 FROM booking b WHERE b.journey_id = j.id AND ${done}) AS done
      FROM (SELECT ${journey(r)} AS id) j`;
    return row;
  },
});
const dbStore = sqlRecordStore(db);

export function createRecordActions({
  getStaff,
  store = dbStore,
  log = (line) => console.info(line),
}: {
  getStaff: GetStaff;
  store?: RecordStore;
  log?: (line: string) => void;
}) {
  async function recordConsultation(input: unknown): Promise<RecordConsultationResult> {
    const staff = await getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = recordConsultationInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const row = { ...parsed.data, staffId: staff.userId };
    if (await store.insert(row)) {
      log(`booking.recorded student=${row.studentId} by=${row.staffId} mode=${row.mode}`);
      return { ok: true };
    }
    const now = await store.state(row);
    if (!now.journey) return { ok: false, code: "NO_JOURNEY" };
    if (now.future) return { ok: false, code: "INVALID" };
    if (now.open) return { ok: false, code: "OPEN_BOOKING" };
    if (now.recorded) return { ok: true };
    if (now.done) return { ok: false, code: "ALREADY_DONE" };
    return { ok: false, code: "INVALID" };
  }
  return { recordConsultation };
}
