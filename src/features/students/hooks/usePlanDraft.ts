"use client";
import { useEffect, useMemo, useState } from "react";
import {
  normalizePlanValues,
  readPlanDraft,
  samePlanValues,
  serverValues,
  writePlanDraft,
  type PlanDraft,
  type PlanValues,
} from "@/features/students/lib/plan-form";
import type { PlanPage } from "@/features/students/types/plan";

/**
 * The form's values plus the browser-kept unsent draft. A draft typed against an older version
 * is only offered, never applied; a read-only plan always shows the server's values.
 */
export function usePlanDraft(data: PlanPage, locked: boolean) {
  const studentId = data.student.id;
  const version = data.plan?.version ?? null;
  const base = useMemo(
    () => normalizePlanValues(serverValues(data), data.options),
    [data],
  );
  const baseline = base.values;
  const [init] = useState(() => {
    const draft = locked ? null : readPlanDraft(studentId);
    if (!draft || samePlanValues(draft.values, baseline))
      return {
        values: baseline,
        gone: base.gone,
        restored: false,
        offered: null,
      };
    if (draft.baseVersion === version) {
      const { values, gone } = normalizePlanValues(draft.values, data.options);
      return { values, gone, restored: true, offered: null };
    }
    return {
      values: baseline,
      gone: base.gone,
      restored: false,
      offered: draft,
    };
  });
  const [values, setValues] = useState<PlanValues>(init.values);
  const [gone, setGone] = useState(init.gone);
  const [restored, setRestored] = useState(init.restored);
  const [offered, setOffered] = useState<PlanDraft | null>(init.offered);

  // Equal to the server's values = nothing to keep. An offered draft stays until answered.
  useEffect(() => {
    // A locked plan keeps its stored draft: Prepare replacement can restore it.
    if (locked || offered) return;
    writePlanDraft(
      studentId,
      samePlanValues(values, baseline) ? null : { baseVersion: version, values },
    );
  }, [studentId, version, values, baseline, locked, offered]);

  /** A new route clears a program that is not on it (the picker list changes with the route). */
  function update(patch: Partial<PlanValues>) {
    setValues((current) => {
      const next = { ...current, ...patch };
      if (patch.routeId !== undefined && patch.routeId !== current.routeId)
        next.programId = "";
      return next;
    });
    setGone((current) => ({
      route: patch.routeId !== undefined ? false : current.route,
      program:
        patch.programId !== undefined || patch.routeId !== undefined
          ? false
          : current.program,
    }));
  }

  /** Back to the server's values (after a send, or Discard). */
  function reset(next: PlanPage = data) {
    const fresh = normalizePlanValues(serverValues(next), next.options);
    setValues(fresh.values);
    setGone(fresh.gone);
    setRestored(false);
    setOffered(null);
    writePlanDraft(studentId, null);
  }

  /** Prepare replacement: take back an unsent draft typed against this same version. */
  function restoreStored() {
    const stored = readPlanDraft(studentId);
    if (!stored || stored.baseVersion !== version) return;
    if (samePlanValues(stored.values, baseline)) return;
    const next = normalizePlanValues(stored.values, data.options);
    setValues(next.values);
    setGone(next.gone);
    setRestored(true);
  }

  function restoreOffered() {
    if (!offered) return;
    const next = normalizePlanValues(offered.values, data.options);
    setValues(next.values);
    setGone(next.gone);
    setOffered(null);
    setRestored(true);
  }

  return {
    values: locked ? baseline : values,
    gone: locked ? base.gone : gone,
    restored: restored && !locked,
    offered: locked ? null : offered,
    update,
    reset,
    restoreStored,
    restoreOffered,
    discardOffered: () => {
      setOffered(null);
      writePlanDraft(studentId, null);
    },
  };
}
