"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";
import { setRouteProgram } from "../actions";
import { invalidateProgramTypes } from "../queries";
import {
  type ProgramRouteCandidate,
  type ProgramRouteRef,
  type ProgramTypeRow,
} from "../program-types";
import { useRouteNames } from "../route-names";

/**
 * The routes of one program: the connected list (Remove) and a picker of the routes not in it
 * (Add; a route in another program shows "In <program>" and the action is Move). Connect, move and
 * remove check the route's current program on the server: a stale list answers ROUTE_CHANGED.
 */
export function ProgramTypeRoutes({
  program,
  routes,
  candidates,
  busyRef,
  onGone,
}: {
  program: ProgramTypeRow;
  routes: ProgramRouteRef[];
  candidates: ProgramRouteCandidate[];
  /** One write at a time across the whole modal. */
  busyRef: { current: boolean };
  /** The program no longer exists: the modal closes. */
  onGone: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.programTypes;
  const queryClient = useQueryClient();
  const { routeName } = useRouteNames();
  const [picked, setPicked] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const candidate = candidates.find((row) => row.id === picked);
  const display = (row: { id: string }) => routeName(row.id);

  const optionLabel = (row: ProgramRouteCandidate) => {
    const parts = [`${display(row)} (${row.code})`];
    if (!row.active) parts.push(t.inactiveSuffix);
    if (row.programTypeId)
      parts.push(t.inProgram.replace("{program}", row.programName ?? "—"));
    return parts.join(" · ");
  };

  async function change(
    routeId: string,
    expectedFrom: string | null,
    to: string | null,
    done: string,
  ) {
    if (busyRef.current) return; // double-click guard
    busyRef.current = true;
    setPendingId(routeId);
    setNotice("");
    try {
      const result = await setRouteProgram({ routeId, expectedFrom, to });
      if (result.ok) {
        toast.success(done);
        setPicked("");
        void invalidateProgramTypes(queryClient);
      } else if (result.code === "ROUTE_CHANGED" && result.current?.id === to) {
        // Another tab already made this very change.
        toast.success(done);
        setPicked("");
        void invalidateProgramTypes(queryClient);
      } else if (result.code === "ROUTE_CHANGED") {
        // Someone else moved it first: say where it is now, and show the fresh lists.
        setNotice(
          result.current
            ? t.routeChanged
                .replace("{route}", display({ id: routeId }))
                .replace("{program}", result.current.nameEn)
            : t.routeChangedNone.replace("{route}", display({ id: routeId })),
        );
        setPicked("");
        void invalidateProgramTypes(queryClient);
      } else if (result.code === "PROGRAM_INACTIVE") {
        setNotice(t.programInactive);
        void invalidateProgramTypes(queryClient);
      } else if (result.code === "NOT_FOUND") {
        toast.error(t.gone);
        void invalidateProgramTypes(queryClient);
        onGone();
        return;
      } else setNotice(t.routeFailed);
    } catch {
      setNotice(t.routeFailed);
      void invalidateProgramTypes(queryClient);
    }
    busyRef.current = false;
    setPendingId(null);
  }

  const busy = pendingId !== null;
  const locked = busy || !program.active;
  return (
    <section aria-labelledby="program-routes-title" className="space-y-4">
      <div>
        <h3 id="program-routes-title" className="text-base font-semibold">
          {t.routesTitle}
        </h3>
        <p className="text-sm text-muted-foreground">{t.routesHelp}</p>
      </div>
      {routes.length === 0 ? (
        <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
          {t.routesEmpty}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {routes.map((route) => (
            <li
              key={route.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
            >
              <div className="min-w-0">
                <Link
                  href={`/routes/${encodeURIComponent(route.id)}`}
                  className="font-semibold text-primary-hover wrap-anywhere hover:underline"
                >
                  {display(route)}
                </Link>
                <p className="text-xs text-muted-foreground">{route.code}</p>
              </div>
              <div className="flex items-center gap-2">
                {!route.active && (
                  <Badge variant="secondary" className="text-xs">
                    {dictionary.universityWorkspace.inactive}
                  </Badge>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  aria-label={t.removeRoute.replace("{route}", display(route))}
                  onClick={() =>
                    change(route.id, program.id, null, t.removed)
                  }
                >
                  {pendingId === route.id && (
                    <LoaderCircle className="animate-spin motion-reduce:animate-none" />
                  )}
                  {t.remove}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {notice && (
        <p role="alert" className="text-sm text-destructive">
          {notice}
        </p>
      )}
      <div className="space-y-1.5">
        <label htmlFor="program-route-picker" className="block text-sm font-semibold">
          {t.addRouteLabel}
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="min-w-0 flex-1">
            <SelectDropdown
              id="program-route-picker"
              value={picked}
              onValueChange={(next) => {
                setPicked(next);
                setNotice("");
              }}
              emptyLabel={
                candidates.length ? t.pickRoute : t.noCandidates
              }
              disabled={locked || candidates.length === 0}
              options={candidates.map((row) => ({
                value: row.id,
                label: optionLabel(row),
              }))}
            />
          </div>
          <Button
            type="button"
            disabled={locked || !candidate}
            onClick={() =>
              candidate &&
              change(
                candidate.id,
                candidate.programTypeId,
                program.id,
                candidate.programTypeId ? t.moved : t.added,
              )
            }
          >
            {pendingId !== null && pendingId === picked && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {candidate?.programTypeId ? t.move : t.add}
          </Button>
        </div>
        {!program.active && (
          <p className="text-sm text-muted-foreground">{t.reactivateToAdd}</p>
        )}
        {candidate?.programTypeId && (
          <p className="text-sm text-muted-foreground">
            {t.moveHelp
              .replace("{route}", display(candidate))
              .replaceAll("{from}", candidate.programName ?? "—")}
          </p>
        )}
      </div>
    </section>
  );
}
