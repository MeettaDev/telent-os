import { headers } from "next/headers";
import { auth } from "@/lib/server/auth";
import { chat } from "@/lib/server/chat";
import { chatTokenResponse } from "@/lib/server/chat-token";

export async function GET() {
  return chatTokenResponse({
    getSession: async () => auth.api.getSession({ headers: await headers() }),
    mint: (staff) => chat.mintStaffToken(staff),
  });
}
