"use client";

import type { ReactNode } from "react";
import { fieldLabel } from "@/features/students/components/NextActionFields";

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className={fieldLabel}>
        {label}
        {hint && <span className="ms-1.5 text-xs font-normal">{hint}</span>}
      </label>
      {children}
      {error && (
        <p id={id + "-error"} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
