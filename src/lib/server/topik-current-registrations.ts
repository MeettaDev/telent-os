import "server-only";
import { Prisma } from "./generated/prisma/client";

// The TOPIK current-cycle rule as one SQL piece (moved from topik-sessions.ts so student-checklist.ts
// can use it without an import cycle). Keep this module free of students/evidence imports.

const sql = Prisma.sql;

/**
 * Current-cycle registrations (09.4): one SQL piece for the Students table and Picked by, so they
 * always agree. Per active journey whose active checklist has the TOPIK task: its latest
 * topik_registration when no topik_retake is newer (the current cycle, as mobile GET /api/topik).
 * CTE `current_registration` (journey_id, id, session_id, recorded_at, recorded_by). Use after WITH.
 */
export const currentRegistrations = sql`
  latest_registration AS (
    SELECT DISTINCT ON (r.journey_id) r.journey_id, r.id, r.details->>'sessionId' AS session_id,
      r.recorded_at, r.recorded_by
    FROM step_records r JOIN student_journeys j ON j.id = r.journey_id AND j.status = 'active'
    WHERE r.kind = 'topik_registration' AND EXISTS (
      SELECT 1 FROM student_checklist_tasks ct JOIN tasks t ON t.id = ct.task_id
      WHERE ct.checklist_id = j.active_checklist_id AND t.task_key = 'topik')
    ORDER BY r.journey_id, r.recorded_at DESC, r.id DESC
  ),
  current_registration AS (
    SELECT l.* FROM latest_registration l
    WHERE NOT EXISTS (
      SELECT 1 FROM step_records x
      WHERE x.journey_id = l.journey_id AND x.kind = 'topik_retake' AND x.recorded_at > l.recorded_at)
  )`;
