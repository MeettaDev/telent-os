import "server-only";
import { z } from "zod";
import type { InboxThreadDetail } from "@/features/inbox/types";
import { reviewDocumentOfTask, reviewDocuments } from "@/features/students/review-documents";
import type { ChecklistStep, StudentChecklistPage } from "@/features/students/types/checklist";
import type { StudentDetail } from "@/features/students/types/detail";
import { hostOf } from "@/shared/checklist/status";
import { channelIdOf, chat } from "./chat";
import { db } from "./db";
import { prop } from "./pg-errors";
import { buildChecklistPage, sqlChecklistStore } from "./student-checklist";
import { dbDetailStore, rawDetail } from "./student-detail";

type GetStaff = () => Promise<{ userId: number } | null>;
type LogError = (line: string, error: unknown) => void;

const headers = { "Cache-Control": "no-store" };
const defaultLogError: LogError = (line, error) =>
  console.error(line, { name: prop(error, "name"), code: prop(error, "code") });

// Conversation header and side panel (13.1), from the student pages' existing reads.

type DetailSlice = Pick<StudentDetail, "id" | "name" | "journey" | "plan" | "savedUniversities"> & { image?: string | null };
const checklistStore = sqlChecklistStore(db);
const OPEN = new Set<ChecklistStep["status"]>(["current", "submitted", "changes_requested"]);

/** The deepest open step under `steps`, depth first, else null. */
function openStep(steps: ChecklistStep[]): ChecklistStep | null {
  const open = steps.find((s) => OPEN.has(s.status));
  if (!open) return null;
  return openStep(open.steps) ?? open;
}

const anyStep = (steps: ChecklistStep[], test: (s: ChecklistStep) => boolean): boolean =>
  steps.some((s) => test(s) || anyStep(s.steps, test));

export function threadDetailOf(detail: DetailSlice, page: StudentChecklistPage): InboxThreadDetail {
  const tasks = page.checklist?.view === "active" ? page.checklist.tasks : [];
  const task = tasks.find((t) => OPEN.has(t.status)) ?? null;
  const current = task && openStep(task.steps);
  // The first review page with an attempt waiting for staff.
  const review =
    tasks
      .map((t) => reviewDocumentOfTask(t.taskKey))
      .find((id, i) => {
        if (!id) return false;
        const keys: readonly string[] = reviewDocuments[id].stepKeys;
        return anyStep(tasks[i].steps, (s) => keys.includes(s.stepKey) && s.status === "submitted");
      }) ?? null;
  const saved = detail.savedUniversities[0];
  const { journey } = detail;
  const order = journey?.stages.map((s) => s.key) ?? [];
  return {
    studentId: detail.id,
    channelId: channelIdOf(detail.id),
    name: detail.name,
    image: detail.image ?? null,
    ownerId: journey?.owner?.id ?? null,
    // 35.5: `stage` is the host built-in; a staff stage adds its own title (from the snapshot).
    // A stage outside the list (inconsistent data) degrades to null, no throw.
    stage: journey && order.includes(journey.stage) ? hostOf(journey.stage, order) : null,
    stageTitle: journey?.stages.find((s) => s.key === journey.stage)?.title ?? null,
    step: task && {
      task: task.content.title,
      step: current?.content.title ?? null,
      status: current?.status ?? task.status,
    },
    university: detail.plan
      ? { name: detail.plan.university, program: detail.plan.program || null, intake: detail.plan.start || null }
      : saved
        ? { name: saved.universityName, program: null, intake: null }
        : null,
    nextAction: journey && {
      text: journey.customAction,
      turn: journey.turn,
      nextCheck: journey.nextCheck,
      reviewDocumentId: review,
    },
  };
}

// users.id is a Postgres int4.
const studentIdParam = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2147483647));

// The student pages' own reads, called directly (the route has already checked the session).
async function readDetail(studentId: number): Promise<DetailSlice | null> {
  const row = await dbDetailStore.find(studentId);
  return row === null ? null : rawDetail.parse(row);
}
async function readChecklist(studentId: number): Promise<StudentChecklistPage | null> {
  const header = await checklistStore.header(studentId, "active");
  if (header === null) return null;
  const rows = header.journey_id && header.checklist_id ? await checklistStore.tree(header.checklist_id, header.journey_id) : null;
  return buildChecklistPage(header, rows);
}

/**
 * GET /api/inbox/threads/[studentId] → InboxThreadDetail. Ensures the student's channel first
 * (creates or repairs it), so opening a thread always has a channel to watch. 401 without staff,
 * 404 bad id or not a student, 503 when Stream fails.
 */
export async function inboxThreadResponse(
  id: string,
  {
    getStaff,
    ensureChannel = (studentId) => chat.ensureStudentChannel(studentId),
    detail = readDetail,
    checklist = readChecklist,
    logError = defaultLogError,
  }: {
    getStaff: GetStaff;
    ensureChannel?: (studentId: number) => Promise<{ channelId: string } | null>;
    detail?: (studentId: number) => Promise<DetailSlice | null>;
    checklist?: (studentId: number) => Promise<StudentChecklistPage | null>;
    logError?: LogError;
  },
): Promise<Response> {
  const staff = await getStaff();
  if (!staff) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const studentId = studentIdParam.safeParse(id);
  if (!studentId.success) return Response.json({ error: "not_found" }, { status: 404, headers });
  let channel: { channelId: string } | null;
  try {
    channel = await ensureChannel(studentId.data);
  } catch (error) {
    logError(`inbox.ensure_channel_failed student=${studentId.data} by=${staff.userId}`, error);
    return Response.json({ error: "chat_unavailable" }, { status: 503, headers });
  }
  if (!channel) return Response.json({ error: "not_found" }, { status: 404, headers });
  const [row, page] = await Promise.all([
    detail(studentId.data),
    checklist(studentId.data),
  ]);
  if (!row) return Response.json({ error: "not_found" }, { status: 404, headers });
  const body = threadDetailOf(row, page ?? { hasJourney: false, hasPrevious: false, checklist: null });
  return Response.json(body, { headers });
}
