import { consultationDayResponse } from "@/lib/server/consultations";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return consultationDayResponse(new URL(request.url).searchParams, {
    getStaff,
  });
}
