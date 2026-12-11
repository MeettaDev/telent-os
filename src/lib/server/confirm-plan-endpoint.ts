import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  confirmPlan,
  type ConfirmInput,
  type ConfirmResult,
} from "./plan-confirmation";
import { prop } from "./pg-errors";

// POST /api/internal/consultation/confirm-plan (05.1): the Expo server confirms for the student
// in its verified session. The service token is the only auth; the proxy lets this path through.

const bodySchema = z.strictObject({
  journeyId: z.string().min(1).max(100),
  expectedPlanVersion: z.number().int().positive().max(2147483647),
  studentId: z.number().int().positive().max(2147483647),
});

const reply = (status: number, body: object) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const digest = (value: string) => createHash("sha256").update(value).digest();

/** Whether the header is exactly `Bearer <token>`; hashed first so the compare is constant time. */
function bearerMatches(header: string | null, token: string) {
  const presented = header?.startsWith("Bearer ")
    ? header.slice("Bearer ".length)
    : "";
  return timingSafeEqual(digest(presented), digest(token));
}

/** Token, body, then confirmPlan as the student. Logs ids only, never the token, headers or body. */
export async function confirmPlanResponse(
  request: Request,
  {
    token,
    confirm = confirmPlan,
    log = (line) => console.info(line),
    logError = (line, error) => console.error(line, { name: prop(error, "name"), code: prop(error, "code") }),
  }: {
    token: string | undefined;
    confirm?: (input: ConfirmInput) => Promise<ConfirmResult>;
    log?: (line: string) => void;
    logError?: (line: string, error: unknown) => void;
  },
): Promise<Response> {
  if (!token) return reply(503, { code: "UNAVAILABLE" });
  if (!bearerMatches(request.headers.get("Authorization"), token))
    return reply(401, { code: "UNAUTHORIZED" });
  const parsed = bodySchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!parsed.success) return reply(400, { code: "INVALID_REQUEST" });
  const { journeyId, expectedPlanVersion, studentId } = parsed.data;
  let result: ConfirmResult;
  try {
    result = await confirm({
      ...parsed.data,
      method: "student_acceptance",
      confirmerId: studentId,
    });
  } catch (error) {
    logError(
      `plan.confirm_failed journey=${journeyId} version=${expectedPlanVersion}`,
      error,
    );
    return reply(503, { code: "UNAVAILABLE" });
  }
  if (!result.ok)
    return reply(result.code === "NOT_FOUND" ? 404 : 409, {
      code: result.code,
    });
  if (result.created)
    log(
      `plan.confirmed journey=${journeyId} version=${result.planVersion} checklist=${result.checklistId} student=${studentId} method=student_acceptance`,
    );
  return reply(200, {
    checklistId: result.checklistId,
    planVersion: result.planVersion,
    templateRevision: result.templateRevision,
  });
}
