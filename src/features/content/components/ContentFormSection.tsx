import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A titled section of the edit card: two columns from 1024 px, one below. `wide` children use `lg:col-span-2`. */
export function ContentFormSection({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className="space-y-3 border-t pt-5 first:border-t-0 first:pt-0">
      <h2 className="text-sm font-semibold">{title}</h2>
      <div className={cn("grid gap-x-4 gap-y-3 lg:grid-cols-2", className)}>
        {children}
      </div>
    </section>
  );
}

/** Label above a control, like the Employers form; `required` adds the green "Required" chip beside the label. */
export function ContentField({
  id,
  label,
  error,
  hint,
  required,
  requiredLabel,
  wide,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  requiredLabel?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("min-w-0 space-y-1", wide && "lg:col-span-2")}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-semibold">
          {label}
        </label>
        {required && requiredLabel && (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
            {requiredLabel}
          </span>
        )}
      </div>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Buttons fixed to the bottom on phones (add pb-32 to the page), inline in the header from 768 px up. */
export function ContentActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 flex flex-wrap gap-2 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:z-auto md:border-0 md:bg-transparent md:p-0 md:flex-nowrap [&>*]:grow md:[&>*]:grow-0">
      {children}
    </div>
  );
}
