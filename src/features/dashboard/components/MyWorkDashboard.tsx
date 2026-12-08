"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";
import { AppSidebar } from "@/common/components/AppSidebar";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AddStudentDialog } from "@/features/students/components/AddStudentDialog";
import { ActionQueue } from "@/features/dashboard/components/ActionQueue";
import { useDashboard } from "@/features/dashboard/queries";
import { headerDate } from "@/features/dashboard/lib/format";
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
  const [search, setSearch] = useState("");

  return (
    <div className="flex min-h-dvh bg-background">
      <AppSidebar />
      <main id="main-content" className="min-w-0 flex-1">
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
                  className="pl-10"
                  value={search}
                  maxLength={MAX_SEARCH_LENGTH}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    // Enter opens the Students list with this search.
                    if (
                      event.key !== "Enter" ||
                      event.nativeEvent.isComposing ||
                      event.keyCode === 229 // Safari IME
                    )
                      return;
                    const q = normalizeSearch(search);
                    router.push(
                      q ? `/students?q=${encodeURIComponent(q)}` : "/students",
                    );
                  }}
                />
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
