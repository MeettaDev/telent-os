import "server-only";
import { z } from "zod";
import { staffMemberSchema, type StaffMember } from "@/lib/staff-schemas";
import { Prisma } from "./generated/prisma/client";
import { runDb, type RunSql } from "./sql";

export type { StaffMember };

// A page past the end still returns one row (all nulls but the total), so the total always comes back.
const pageRow = z.object({
  total: z.number(),
  id: z.number().nullable(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  role: z.string().nullable(),
  createdAt: z.coerce.date().nullable(),
  deactivated: z.boolean().nullable(),
});

/**
 * One page of super admins and admins (never students) plus the staff total, in one query:
 * active super admins, active admins, then deactivated staff, each by name, then id.
 */
export async function listStaff(
  { offset, limit }: { offset: number; limit: number },
  run: RunSql = runDb,
): Promise<{ rows: StaffMember[]; total: number }> {
  const result = z.array(pageRow).parse(
    await run(Prisma.sql`
      WITH staff AS (
        SELECT id, name::text AS name, email, role::text AS role, "createdAt",
          "deactivatedAt" IS NOT NULL AS deactivated
        FROM users WHERE role IN ('admin', 'super_admin'))
      SELECT (SELECT count(*) FROM staff)::int AS total, p.*
      FROM (SELECT 1) one
        LEFT JOIN LATERAL (
          SELECT * FROM staff
          ORDER BY deactivated, role = 'admin', name, id
          OFFSET ${offset} LIMIT ${limit}) p ON true`),
  );
  const rows = result.flatMap((row) => {
    // Re-check the shape so a non-staff row can never reach the client (z.object drops total).
    const member = staffMemberSchema.safeParse({ ...row, createdAt: row.createdAt?.toISOString() });
    return member.success ? [member.data] : [];
  });
  return { rows, total: result[0]?.total ?? 0 };
}
