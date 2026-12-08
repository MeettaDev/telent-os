"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { useLocale } from "@/providers/locale-provider";
import { formatDay } from "./formatDay";
import { useQueryClient } from "@tanstack/react-query";
import { invalidateTopikSessions } from "../queries";
import { topikStudentErrorKey, type TopikStudentResult as StudentWriteResult } from "../schema";

const TIMEOUT_MS = 20_000;

/**
 * One staff write. The requestId is made once per dialog open (the dialog mounts per open), kept
 * across failures and timeouts, renewed after a success. Pending blocks a second save; a timeout
 * refetches the table and keeps the id.
 */
export function useStudentWrite(
  run: (requestId: string) => Promise<StudentWriteResult>,
  names: { name: string },
  successText: string,
  /** Changes when what is being saved changes (student, session): a new intent gets a new id. */
  intent: string,
  onDone: () => void,
) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.topikCalendar.students;
  const defaultName = dictionary.topikCalendar.defaultName;
  const queryClient = useQueryClient();
  // Made on the first save of an intent, kept across retries and timeouts; renewed after success or REQUEST_REUSED.
  const requestId = useRef<{ id: string; intent: string } | null>(null);
  const pending = useRef(false);
  const [isPending, setPending] = useState(false);
  const [error, setError] = useState("");

  function describe(result: Extract<StudentWriteResult, { ok: false }>) {
    if (result.error === "STUDENT_DEACTIVATED") return dictionary.errors.studentDeactivated;
    const key = topikStudentErrorKey(result.error).split(".").pop() ?? "failed";
    const text = (t.errors as Record<string, string>)[key] ?? t.errors.failed;
    return text
      .replace("{name}", () => names.name)
      .replace("{session}", () => ("session" in result ? result.session.label : null) ?? defaultName)
      .replace("{level}", () => ("level" in result && result.level !== null ? String(result.level) : "—"))
      .replace("{date}", () => ("opensOn" in result ? formatDay(result.opensOn, locale) : ""));
  }

  async function save() {
    if (pending.current) return;
    pending.current = true;
    if (requestId.current?.intent !== intent)
      requestId.current = { id: crypto.randomUUID(), intent };
    const id = requestId.current.id;
    setPending(true);
    setError("");
    try {
      const result = await Promise.race([
        run(id),
        new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), TIMEOUT_MS)),
      ]);
      if (result === "timeout") {
        await invalidateTopikSessions(queryClient);
        setError(t.errors.timeout);
        return;
      }
      await invalidateTopikSessions(queryClient);
      if (result.ok) {
        requestId.current = null;
        toast.success(successText);
        onDone();
        return;
      }
      setError(describe(result));
      // The id is spent for another request: the next try gets a new one.
      if (result.error === "REQUEST_REUSED") requestId.current = null;
      // NOT_FOUND: her row is gone and the table is fresh; close with the reason.
      if (result.error === "NOT_FOUND") {
        toast.error(describe(result));
        onDone();
      }
    } catch {
      await invalidateTopikSessions(queryClient).catch(() => undefined);
      setError(t.errors.timeout);
    } finally {
      pending.current = false;
      setPending(false);
    }
  }

  return { save, isPending, error };
}
