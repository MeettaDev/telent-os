import { employersResponse, listEmployers } from "@/lib/server/employers";
import { getStaff } from "@/lib/server/staff";

export async function GET(request: Request) {
  return employersResponse(new URL(request.url).searchParams, {
    getStaff,
    list: (query) => listEmployers(query),
  });
}
