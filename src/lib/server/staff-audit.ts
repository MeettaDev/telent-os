import "server-only";
import type { StaffRole } from "@/lib/staff-role";
import { Prisma } from "./generated/prisma/client";
import type { RunSql } from "./sql";

/** Who made a create or reset: a super admin in the app, or `npm run staff:create` (no actor). */
export type AuditSource = { source: "admin"; actorId: number } | { source: "cli" };

/** One staff_audit_events row. details holds only from/to/role/source (the table enforces it): never emails or passwords. */
export type StaffAuditEvent =
  | { action: "create"; by: AuditSource; targetId: number; role: StaffRole }
  | { action: "password_reset"; by: AuditSource; targetId: number }
  | { action: "password_change"; actorId: number }
  | { action: "role_change"; actorId: number; targetId: number; from: StaffRole; to: StaffRole }
  | { action: "deactivate" | "reactivate"; actorId: number; targetId: number };

function row(event: StaffAuditEvent): { actorId: number | null; targetId: number; details: Record<string, string> } {
  const actorOf = (by: AuditSource) => (by.source === "admin" ? by.actorId : null);
  switch (event.action) {
    case "create":
      return { actorId: actorOf(event.by), targetId: event.targetId, details: { role: event.role, source: event.by.source } };
    case "password_reset":
      return { actorId: actorOf(event.by), targetId: event.targetId, details: { source: event.by.source } };
    case "password_change":
      return { actorId: event.actorId, targetId: event.actorId, details: {} };
    case "role_change":
      return { actorId: event.actorId, targetId: event.targetId, details: { from: event.from, to: event.to } };
    case "deactivate":
    case "reactivate":
      return { actorId: event.actorId, targetId: event.targetId, details: {} };
  }
}

/** Appends one audit row through `run`: pass the write's own transaction so both commit or neither. */
export async function recordStaffAudit(run: RunSql, event: StaffAuditEvent): Promise<void> {
  const { actorId, targetId, details } = row(event);
  await run(Prisma.sql`
    INSERT INTO staff_audit_events (action, actor_id, target_id, details)
    VALUES (${event.action}::staff_audit_action, ${actorId}, ${targetId}, ${JSON.stringify(details)}::jsonb)`);
}
