"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle, Plus, Search, X } from "lucide-react";
import { AppSidebar } from "@/common/components/AppSidebar";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AddStudentDialog } from "@/features/students/components/AddStudentDialog";
import { ActionQueue } from "@/features/dashboard/components/ActionQueue";
import { useDashboard } from "@/features/dashboard/queries";
import { headerDate } from "@/features/dashboard/lib/format";
import { withParam } from "@/features/dashboard/lib/url";
import { SummaryMetrics } from "@/features/dashboard/components/SummaryMetrics";
import {
  MAX_SEARCH_LENGTH,
  normalizeSearch,
} from "@/features/students/hooks/useStudentsUrlState";
import { useLocale } from "@/providers/locale-provider";

export function MyWorkDashboard() {
  const { dictionary, locale } = useLocale();
  const dashboard = useDashboard({ staleTime: 0 });
  const t = dictionary.today;
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  // As on Universities: the search filters this page's queue, lives in the URL, and the clear button
  // or a spinner sits in the field. The queue is already loaded, so the wait is short.
  const params = useSearchParams();
  const q = normalizeSearch(params.get("q") ?? "");
  const [input, setInput] = useState(q);
  // A search that changed from outside (Back, a link) replaces the typed text.
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) {
    setSeenQ(q);
    setInput(q);
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = normalizeSearch(input);
      if (next !== q) router.replace(withParam(params, "q", next), { scroll: false });
    }, 300);
    return () => clearTimeout(timer);
  }, [input, q, params, router]);
  const searching = normalizeSearch(input) !== q;

  return (
    <div className="flex min-h-dvh bg-background">
      <AppSidebar />
      <main id="main-content" className="min-w-0 flex-1 md:px-6 xl:px-12">
        <WorkspacePageHeader
          title={dashboard.data ? headerDate(dashboard.data.today, locale) : t.title}
          actions={
            <>
              <label className="relative min-w-0 flex-1 sm:w-80 sm:flex-none">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground"
                />
                <span className="sr-only">{t.searchPlaceholder}</span>
                <Input
                  type="search"
                  placeholder={t.searchPlaceholder}
                  className="pl-10 pr-10 [&::-webkit-search-cancel-button]:hidden"
                  value={input}
                  maxLength={MAX_SEARCH_LENGTH}
                  onChange={(event) => setInput(event.target.value)}
                  aria-busy={searching}
                />
                {!searching && input && (
                  <button
                    type="button"
                    aria-label={t.clearSearch}
                    className="absolute right-2 top-1.5 flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => setInput("")}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                )}
                {searching && (
                  <span role="status" aria-label={t.searching} className="absolute right-3 top-3 text-muted-foreground">
                    <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
                  </span>
                )}
              </label>
              <Button
                ref={addButton}
                type="button"
                aria-label={t.addStudent}
                className="max-sm:size-10 max-sm:px-0"
                onClick={() => setAdding(true)}
              >
                <Plus aria-hidden="true" />
                <span className="max-sm:sr-only">{t.addStudent}</span>
              </Button>
            </>
          }
        />
        <div className="space-y-4 px-4 pb-6 md:px-6 xl:px-8">
          <SummaryMetrics dictionary={dictionary} />
          <ActionQueue />
        </div>
      </main>
      {adding && (
        <AddStudentDialog
          onClose={() => setAdding(false)}
          returnFocus={() => addButton.current?.focus()}
        />
      )}
    </div>
  );
}
