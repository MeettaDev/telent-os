import { studentsBoardResponse } from "@/lib/server/students";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return studentsBoardResponse(new URL(request.url).searchParams, { getStaff });
}
