import "server-only";
import type { OwnerChangeReason } from "@/features/students/types/detail";
import { Prisma } from "./generated/prisma/client";

// 15.3: every owner write and its student_owner_changes row in one statement.

/**
 * `WITH c AS (<update> RETURNING id, old.owner_id AS f, new.owner_id AS t), h AS (<history insert>) <tail>`.
 * `update` is an `UPDATE student_journeys … WHERE …` without RETURNING. The history row comes only
 * from the row's old and new owner, and only when they differ. `tail` reads `c` (id, f, t) or `h`
 * (journey_id: one row per history row written).
 */
export const withOwnerHistory = (
  update: Prisma.Sql,
  reason: OwnerChangeReason,
  changedBy: number,
  tail: Prisma.Sql,
) => Prisma.sql`
  WITH c AS (${update} RETURNING id, old.owner_id AS f, new.owner_id AS t),
  h AS (
    INSERT INTO student_owner_changes (journey_id, from_owner_id, to_owner_id, reason, changed_by)
    SELECT id, f, t, ${reason}::owner_change_reason, ${changedBy}::int FROM c WHERE f IS DISTINCT FROM t
    RETURNING journey_id)
  ${tail}`;
