import { employerResponse, getEmployer } from "@/lib/server/employers";
import { getStaff } from "@/lib/server/staff";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ employerId: string }> },
) {
  const { employerId } = await params;
  return employerResponse(employerId, {
    getStaff,
    get: (id) => getEmployer(id),
  });
}
