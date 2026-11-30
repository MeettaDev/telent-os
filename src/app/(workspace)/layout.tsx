import { StaffSessionProvider } from "@/common/auth/staff-session";
import { requireStaff } from "@/lib/server/staff";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  return (
    <StaffSessionProvider user={{ id: staff.userId, name: staff.name, email: staff.email, role: staff.role }}>
      {children}
    </StaffSessionProvider>
  );
}
