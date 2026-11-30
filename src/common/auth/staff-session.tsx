"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { StaffRole } from "@/lib/staff-role";

export type { StaffRole };

export type StaffSessionUser = {
  id: number;
  name: string;
  email: string;
  role: StaffRole;
};

const StaffSessionContext = createContext<StaffSessionUser | null>(null);

/** Display data only: every server read and write checks the session itself. */
export function StaffSessionProvider({ user, children }: { user: StaffSessionUser; children: ReactNode }) {
  return <StaffSessionContext.Provider value={user}>{children}</StaffSessionContext.Provider>;
}

export function useStaffSession(): StaffSessionUser {
  const user = useContext(StaffSessionContext);
  if (!user) throw new Error("useStaffSession must be used inside StaffSessionProvider");
  return user;
}
