"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/server/db";
import { requireStaff } from "@/lib/server/staff";
import { STAFF_ROLES } from "@/lib/staff-role";
import { updateStaffNameWith } from "./update-staff-name";

const updateName = updateStaffNameWith({
  requireStaff,
  writeName: async (userId, name) => {
    const { count } = await db.users.updateMany({
      where: { id: userId, role: { in: [...STAFF_ROLES] }, deactivatedAt: null },
      data: { name, updatedAt: new Date() },
    });
    return count === 1;
  },
});

export async function updateStaffName(name: string) {
  const result = await updateName(name);
  if (result.ok) refresh();
  else if (result.error === "inactive") redirect("/login");
  return result;
}
