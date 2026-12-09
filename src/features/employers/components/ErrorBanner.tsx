import type { ReactNode } from "react";

export function ErrorBanner({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive-tint px-3 py-2 text-sm text-destructive-foreground"
    >
      <span>{children}</span>
      {action}
    </div>
  );
}
