"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, LoaderCircle, Search } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import { cn } from "@/lib/utils";
import { label } from "@/features/universities/format";
import { programName } from "@/features/universities/program-types";
import { useUniversities } from "@/features/universities/queries";
import { linkDepartment } from "../actions";
import { invalidateDepartments, useDepartmentOfferings } from "../queries";
import { MAX_OFFERING_DEPARTMENTS } from "@/features/universities/catalog-schemas";

/** "Link to a university": pick a university, then one of its live offerings, and save the link. */
export function DepartmentLinkForm({
  department,
  onDone,
}: {
  department: { id: string; name: string };
  onDone: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.departmentsPage;
  const queryClient = useQueryClient();
  const searchId = useId();
  const pendingRef = useRef(false);
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [university, setUniversity] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [offeringId, setOfferingId] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [formError, setFormError] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim().normalize("NFC")), 500);
    return () => clearTimeout(timer);
  }, [input]);
  const universities = useUniversities({
    page: 1,
    pageSize: 5,
    q,
    filter: "all",
  });
  const offerings = useDepartmentOfferings(department.id, university?.id);
  const chosen = offerings.data?.offerings.find(
    (offering) => offering.offeringId === offeringId,
  );

  async function save() {
    if (!chosen || pendingRef.current) return;
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await linkDepartment({
        departmentId: department.id,
        expectedName: department.name,
        offeringId: chosen.offeringId,
        expectedVersion: chosen.version,
      });
      if (result.ok) {
        await invalidateDepartments(queryClient);
        toast.success(t.linked);
        pendingRef.current = false;
        onDone();
        return;
      }
      // Whatever the refusal, show what the server has now.
      void invalidateDepartments(queryClient);
      setOfferingId(null);
      const messages = {
        STALE: t.errors.linkStale,
        ALREADY_LINKED: t.errors.alreadyLinked,
        LIMIT: t.errors.limit.replace(
          "{max}",
          String(MAX_OFFERING_DEPARTMENTS),
        ),
        NOT_FOUND: t.errors.linkNotFound,
        INVALID: t.errors.linkInvalid,
      } as const;
      setFormError(messages[result.code]);
    } catch {
      void invalidateDepartments(queryClient);
      setFormError(t.errors.failed);
    }
    pendingRef.current = false;
    setIsPending(false);
  }

  const searching =
    input.trim().normalize("NFC") !== q ||
    (universities.isFetching && !universities.data);

  return (
    <div className="space-y-5">
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-muted-foreground hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        disabled={isPending}
        onClick={onDone}
      >
        <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
        {t.backToUsage}
      </button>
      <fieldset disabled={isPending} className="min-w-0 space-y-5">
        {university ? (
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">{t.universityLabel}</p>
            <div className="flex items-center justify-between gap-3 rounded-xl border bg-primary-tint px-4 py-2.5 text-sm">
              <span className="font-semibold wrap-anywhere">
                {university.name}
              </span>
              <Button
                type="button"
                variant="ghost"
                className="h-7 shrink-0 px-2 text-xs"
                onClick={() => {
                  setUniversity(null);
                  setOfferingId(null);
                  setFormError("");
                }}
              >
                {t.changeUniversity}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <label htmlFor={searchId} className="block text-sm font-semibold">
              {t.universityLabel}
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground"
              />
              <Input
                id={searchId}
                type="search"
                className="pl-10"
                placeholder={t.universitySearch}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                aria-busy={searching}
              />
            </div>
            {universities.error ? (
              <p role="alert" className="text-sm text-destructive">
                {t.loadFailed}
              </p>
            ) : (
              <ul
                aria-label={t.universityLabel}
                className="divide-y rounded-xl border"
              >
                {universities.data?.rows.map((row) => {
                  return (
                    <li key={row.id}>
                      <button
                        type="button"
                        className="w-full px-4 py-2.5 text-left text-sm hover:bg-primary-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => {
                          setUniversity({ id: row.id, name: row.name });
                          setOfferingId(null);
                          setFormError("");
                        }}
                      >
                        {row.name}
                      </button>
                    </li>
                  );
                })}
                {universities.data?.rows.length === 0 && (
                  <li className="px-4 py-3 text-sm text-muted-foreground">
                    {t.noUniversities}
                  </li>
                )}
                {!universities.data && (
                  <li
                    role="status"
                    className="px-4 py-3 text-sm text-muted-foreground"
                  >
                    {t.searching}
                  </li>
                )}
              </ul>
            )}
          </div>
        )}
        {university && (
          <div className="space-y-1.5">
            <p className="text-sm font-semibold" id={`${searchId}-offerings`}>
              {t.offeringLabel.replace("{name}", university.name)}
            </p>
            {offerings.error ? (
              <p role="alert" className="text-sm text-destructive">
                {t.loadFailed}
              </p>
            ) : !offerings.data ? (
              <div
                role="status"
                className="h-12 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"
              >
                <span className="sr-only">{t.loadingOfferings}</span>
              </div>
            ) : offerings.data.offerings.length === 0 ? (
              <p className="rounded-xl border px-4 py-3 text-sm text-muted-foreground">
                {t.noOfferings}
              </p>
            ) : (
              <ul
                role="radiogroup"
                aria-labelledby={`${searchId}-offerings`}
                className="divide-y rounded-xl border"
              >
                {offerings.data.offerings.map((offering) => {
                  const full =
                    offering.departmentCount >= MAX_OFFERING_DEPARTMENTS;
                  const reason = offering.linked
                    ? t.alreadyLinkedBadge
                    : full
                      ? t.offeringFull.replace(
                          "{max}",
                          String(MAX_OFFERING_DEPARTMENTS),
                        )
                      : null;
                  const name = [
                    offering.routeName ?? t.noRoute,
                    offering.degree
                      ? label(
                          dictionary.universityWorkspace.degrees,
                          offering.degree,
                        )
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <li key={offering.offeringId}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={offeringId === offering.offeringId}
                        disabled={reason !== null}
                        className={cn(
                          "flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5 text-left text-sm hover:bg-primary-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent",
                          offeringId === offering.offeringId &&
                            "bg-primary-tint font-semibold",
                        )}
                        onClick={() => {
                          setOfferingId(offering.offeringId);
                          setFormError("");
                        }}
                      >
                        <span className="wrap-anywhere">{name}</span>
                        <Badge variant="secondary" className="text-xs">
                          {offering.programType
                            ? programName(offering.programType, locale)
                            : t.noProgramType}
                        </Badge>
                        {reason && (
                          <span className="text-xs font-normal text-muted-foreground">
                            {reason}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </fieldset>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <div className="flex justify-end gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={onDone}
        >
          {t.cancel}
        </Button>
        <Button
          type="button"
          disabled={isPending || !chosen}
          onClick={() => void save()}
        >
          {isPending && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {isPending ? t.linking : t.link}
        </Button>
      </div>
    </div>
  );
}
