import { StaffSessionProvider } from "@/common/auth/staff-session";
import { StaffChatProvider } from "@/providers/staff-chat-provider";
import { requireStaff } from "@/lib/server/staff";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  return (
    <StaffSessionProvider user={{ id: staff.userId, name: staff.name, email: staff.email, role: staff.role }}>
      <StaffChatProvider>{children}</StaffChatProvider>
    </StaffSessionProvider>
  );
}
