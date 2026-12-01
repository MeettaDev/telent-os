"use client";

import type { ReactNode } from "react";
import type { FieldErrors, UseFormRegisterReturn } from "react-hook-form";
import { Input } from "@/components/ui/input";

type IdentityValues = { name: string; email: string; emailConfirm: string };

/** Name, Gmail and Gmail again: shared by Add student and Edit student. */
export function StudentIdentityFields({
  prefix,
  fields,
  errors,
  labels,
  messages,
}: {
  prefix: string;
  /** `register("name")`, `register("email")`, `register("emailConfirm")` from the caller's form */
  fields: Record<keyof IdentityValues, UseFormRegisterReturn>;
  errors: FieldErrors<IdentityValues>;
  labels: { name: string; email: string; emailConfirm: string };
  /** zod issue key → text */
  messages: Record<string, string>;
}) {
  function field(
    name: keyof IdentityValues,
    label: string,
    props: { type?: string; autoComplete?: string; maxLength: number },
  ): ReactNode {
    const message = errors[name]?.message;
    const id = prefix + name;
    return (
      <div className="min-w-0 space-y-1.5">
        <label htmlFor={id} className="block text-sm font-semibold text-muted-foreground">
          {label}
        </label>
        <Input
          id={id}
          className="h-11 px-3"
          required
          aria-invalid={!!message}
          aria-describedby={message ? id + "-error" : undefined}
          {...props}
          {...fields[name]}
        />
        {message && (
          <span id={id + "-error"} className="block text-sm font-normal text-destructive">
            {messages[message] ?? messages.required}
          </span>
        )}
      </div>
    );
  }

  return (
    <>
      {field("name", labels.name, { maxLength: 120, autoComplete: "off" })}
      {field("email", labels.email, { type: "email", maxLength: 254, autoComplete: "off" })}
      {field("emailConfirm", labels.emailConfirm, {
        type: "email",
        maxLength: 254,
        autoComplete: "off",
      })}
    </>
  );
}
