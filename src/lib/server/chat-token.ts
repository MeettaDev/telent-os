import "server-only";
import { staffRoleSchema } from "@/lib/staff-role";
import type { MintedToken } from "./chat";
import { prop } from "./pg-errors";

type SessionUser = { id: string; name: string; role?: unknown; deactivatedAt?: Date | null };

type Deps = {
  getSession: () => Promise<{ user: SessionUser } | null>;
  mint: (staff: { userId: number; name: string }) => Promise<MintedToken>;
  log?: (line: string) => void;
};

const headers = { "Cache-Control": "no-store" };

/**
 * GET /api/chat/token → { apiKey, userId, token, expiresAt }: a 1-hour Stream token for the
 * signed-in staff member's own user id. 401 signed out; 403 deactivated or not staff; 503 when
 * Stream fails.
 */
export async function chatTokenResponse({ getSession, mint, log = (line) => console.error(line) }: Deps) {
  const session = await getSession();
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const { user } = session;
  const userId = Number(user.id);
  if (user.deactivatedAt != null || !staffRoleSchema.safeParse(user.role).success || !Number.isSafeInteger(userId)) {
    return Response.json({ error: "forbidden" }, { status: 403, headers });
  }
  try {
    return Response.json(await mint({ userId, name: user.name }), { headers });
  } catch (error) {
    log(`chat.token_failed user=${userId} error=${String(prop(error, "name"))} code=${String(prop(error, "code") ?? "none")}`);
    return Response.json({ error: "chat_unavailable" }, { status: 503, headers });
  }
}
