import { env } from "@/lib/server/env";
import { confirmPlanResponse } from "@/lib/server/confirm-plan-endpoint";

// Expo server → admin (05.1). Outside the staff proxy; the service token is the only auth.
export async function POST(request: Request) {
  return confirmPlanResponse(request, { token: env.ADMIN_CONFIRMATION_TOKEN });
}
