"use client";
import { useEffect, useRef, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { Card, CardContent } from "@/components/ui/card";
import { StudentsTable } from "@/features/students/components/StudentsTable";
import { StudentsToolbar } from "@/features/students/components/StudentsToolbar";
import { AddStudentDialog } from "@/features/students/components/AddStudentDialog";
import { filterStudents } from "@/features/students/lib/student-workflow";
import { useStudentsListParams } from "@/features/students/lib/students-list-params";
import { useStudentsStore } from "@/features/students/stores/students-store";
import { useLocale } from "@/providers/locale-provider";

export function StudentJourneys({
  initialQuery = "",
}: {
  initialQuery?: string;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const students = useStudentsStore((state) => state.students);
  const hydrated = useStudentsStore((state) => state.hydrated);
  const list = useStudentsListParams();
  // Typing filters at once; the URL is written once, after a short pause.
  const [query, setQuery] = useState(list.q || initialQuery);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={t.title}
        description={t.description}
        actions={
          <>
            <label className="relative min-w-0 basis-full sm:w-80 sm:flex-1 sm:basis-auto">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground"
              />
              <span className="sr-only">{t.search}</span>
              <Input
                type="search"
                value={query}
                onChange={(event) => {
                  const value = event.target.value;
                  setQuery(value);
                  if (searchTimer.current) clearTimeout(searchTimer.current);
                  searchTimer.current = setTimeout(
                    () => list.update({ q: value }),
                    300,
                  );
                }}
                placeholder={t.search}
                className="pl-10"
              />
            </label>
            <Button
              type="button"
              className="w-full sm:w-auto"
              onClick={(event) => {
                addButton.current = event.currentTarget;
                setAdding(true);
              }}
            >
              <Plus aria-hidden="true" />
              {t.addStudent}
            </Button>
          </>
        }
        toolbar={
          <StudentsToolbar
            filter={list.filter}
            onFilterChange={(filter) => list.update({ filter })}
            students={students}
            loading={!hydrated}
          />
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        {hydrated ? (
          <StudentsTable
            students={filterStudents(students, query, list.filter)}
            page={list.page}
            pageSize={list.pageSize}
            onPageChange={(page) => list.update({ page })}
            onPageSizeChange={(pageSize) => list.update({ pageSize })}
          />
        ) : (
          <Card>
            <CardContent className="p-0">
              <TableSkeleton
                label={t.title}
                rows={list.pageSize}
                className="min-w-5xl"
                compact
                columns={[
                  {
                    label: t.columns.student,
                    placeholder: "text",
                    width: "w-36",
                  },
                  {
                    label: t.columns.school,
                    placeholder: "text",
                    width: "w-32",
                  },
                  {
                    label: t.columns.journey,
                    placeholder: "text",
                    width: "w-24",
                  },
                  { label: t.columns.now, placeholder: "text", width: "w-44" },
                  {
                    label: t.columns.turn,
                    placeholder: "badge",
                    width: "w-20",
                  },
                  {
                    label: t.columns.nextCheck,
                    placeholder: "text",
                    width: "w-20",
                  },
                  {
                    label: t.columns.owner,
                    placeholder: "badge",
                    width: "w-8",
                  },
                ]}
              />
            </CardContent>
          </Card>
        )}
      </div>
      {adding && (
        <AddStudentDialog
          onClose={() => setAdding(false)}
          returnFocus={() => addButton.current?.focus()}
        />
      )}
    </main>
  );
}
