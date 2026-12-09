"use client";

import { useRef, useState } from "react";
import { useLocale } from "@/providers/locale-provider";
import type { EmployerActionResult } from "../schemas";

type Failed = Extract<EmployerActionResult, { ok: false }>;
export type SubmitBanner = { text: string; stale: boolean };

/**
 * One action at a time (sync guard), its pending flag, and the failure shown the same way for
 * Add, Edit, Retire and Restore: a banner for what no field owns, the server's field-error
 * keys passed on to the form (which translates them).
 */
export function useEmployerSubmit() {
  const t = useLocale().dictionary.employers.errors as Record<string, string>;
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [banner, setBanner] = useState<SubmitBanner | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Failed["fieldErrors"]>({});

  const reset = () => {
    setBanner(null);
    setFieldErrors({});
  };

  /**
   * `onOk` may return true to stay busy (a page change follows); `onFail` runs side effects
   * for a refused action (a refresh).
   */
  async function submit(
    call: () => Promise<EmployerActionResult>,
    onOk: (result: { id: string; version: number }) => unknown,
    onFail?: (result: Failed) => unknown,
  ) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    reset();
    try {
      const result = await call();
      if (result.ok) {
        if ((await onOk(result)) === true) return;
      } else {
        const errors = {
          ...result.fieldErrors,
          ...(result.code === "DUPLICATE_NAME" && {
            companyName: "DUPLICATE_NAME",
          }),
          ...(result.code === "INACTIVE_CHECKER" && {
            checkedBy: "inactiveChecker",
          }),
        };
        setFieldErrors(errors);
        // A field error shows on its field only.
        if (!Object.keys(errors).length)
          setBanner({
            text: t[result.code] ?? t.failed,
            stale: result.code === "STALE_VERSION" || result.code === "RETIRED", // both end in Reload
          });
        await onFail?.(result);
      }
    } catch {
      setBanner({ text: t.failed, stale: false });
    }
    busy.current = false;
    setPending(false);
  }

  return { pending, banner, fieldErrors, submit, reset };
}
