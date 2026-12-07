import { dbTopikSessionStore, topikSessionsResponse } from "@/lib/server/topik-sessions";
import { getStaff } from "@/lib/server/staff";

/** Staff only (401 JSON), no-store. `?retired=1` adds retired sessions. */
export async function GET(request: Request) {
  return topikSessionsResponse(new URL(request.url).searchParams, {
    getStaff,
    list: (includeRetired) => dbTopikSessionStore.list(includeRetired),
  });
}
