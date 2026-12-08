import "server-only";
import { staffNameSchema } from "@/lib/staff-schemas";

type UpdateStaffNameResult =
  | { ok: true }
  | { ok: false; error: "invalid" | "inactive" };

export function updateStaffNameWith({ requireStaff, writeName }: {
  requireStaff: () => Promise<{ userId: number }>;
  writeName: (userId: number, name: string) => Promise<boolean>;
}) {
  return async (name: unknown): Promise<UpdateStaffNameResult> => {
    const { userId } = await requireStaff();
    const parsed = staffNameSchema.safeParse(name);
    if (!parsed.success) return { ok: false, error: "invalid" };

    const updated = await writeName(userId, parsed.data);
    return updated ? { ok: true } : { ok: false, error: "inactive" };
  };
}
