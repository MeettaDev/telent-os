"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import {
  MAX_SEARCH_LENGTH,
  normalizeSearch,
  type ListState,
} from "@/features/students/hooks/useStudentsUrlState";
import {
  routeGroups,
  type StudentCounts,
} from "@/features/students/types/list";
import { cn } from "@/lib/utils";

const SEARCH_DELAY_MS = 1800;
const GROUP =
  "flex w-full gap-2 overflow-x-auto py-1 -my-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:w-auto md:flex-wrap md:overflow-visible md:py-0 md:my-0";
const STATUSES = ["all", "meetta", "student", "office", "attention"] as const;

export function Pill({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "h-9 shrink-0 rounded-full px-4 text-sm",
        on
          ? "border-foreground bg-foreground text-background hover:bg-foreground/90"
          : "text-foreground/80",
      )}
    >
      {children}
    </Button>
  );
}

/** A chip label with its count; the count is left out until the first response arrives. */
function CountLabel({ label, n }: { label: string; n: number | undefined }) {
  return (
    <>
      {label}
      {n !== undefined && (
        <span className="ml-1.5 tabular-nums opacity-70">{n}</span>
      )}
    </>
  );
}

export function StudentsToolbar({
  q,
  onSearch,
  loading,
  state,
  onChange,
  counts,
  view,
}: {
  /** Board shows the route chips, List the status chips (the user's designs). */
  view: ListState["view"];
  /** The search text currently in the URL (what the list shows). */
  q: string;
  onSearch: (q: string) => void;
  /** A search is waiting for results (a new `q` is loading). */
  loading: boolean;
  state: Pick<
    ListState,
    | "route"
    | "turn"
    | "attention"
    | "changes"
    | "plans"
    | "review"
    | "deactivated"
    | "owner"
    | "confirm"
    | "deadline"
  >;
  onChange: (patch: Partial<ListState>) => void;
  /** From the loaded Board or List response; undefined while the first one loads. */
  counts: StudentCounts | undefined;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const s = dictionary.students;
  const {
    route,
    turn,
    attention,
    changes,
    plans,
    review,
    deactivated,
    owner,
    confirm,
    deadline,
  } = state;
  const [text, setText] = useState(q);
  const searchInput = useRef<HTMLLabelElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clearTimer, []);
  // Back or a reload changes the URL text under us: show it, unless the user is mid-typing.
  useEffect(() => {
    if (!timer.current) setText(q);
  }, [q]);

  const waiting = normalizeSearch(text) !== q || loading;
  // The status chips are one single-select group; "No one" has no chip, so it reads as All.
  const status = attention ? "attention" : turn === "noOne" ? "all" : turn;
  const statusCount = {
    all: counts?.turn.all,
    meetta: counts?.turn.meetta,
    student: counts?.turn.student,
    office: counts?.turn.office,
    attention: counts?.turn.attention,
  };
  const statusLabel = {
    all: t.filters.all,
    meetta: t.filters.meetta,
    student: t.filters.student,
    office: t.filters.office,
    attention: t.filters.noAction,
  };
  const routeLabel = {
    e7m: t.filters.e7m,
    root: t.filters.root,
    caregiver: t.filters.caregiver,
    other: t.filters.otherRoutes,
  };
  const chooseStatus = (key: (typeof STATUSES)[number]) =>
    key === "attention"
      ? onChange({ attention: true })
      : onChange({ turn: key, attention: false });
  const menuCount = [
    changes,
    plans,
    review,
    deactivated,
    owner !== undefined,
  ].filter(Boolean).length;
  // An active-filter chip unmounts when cleared: keep focus on a stable control.
  const clear = (patch: Partial<ListState>) => {
    onChange(patch);
    searchInput.current?.querySelector("input")?.focus();
  };
  const activeChips = [
    changes && {
      key: "changes",
      label: t.filters.changes,
      remove: t.filters.removeChanges,
      patch: { changes: false },
    },
    plans && {
      key: "plans",
      label: t.filters.plans,
      remove: t.filters.removePlans,
      patch: { plans: false },
    },
    review && {
      key: "review",
      label: t.filters.review,
      remove: t.filters.removeReview,
      patch: { review: false },
    },
    // Board already shows Mine as the pressed My students chip.
    owner === "me" && view === "list" && {
      key: "mine",
      label: s.owner.mine,
      remove: t.filters.removeUnassigned,
      patch: { owner: undefined },
    },
    owner === "none" && {
      key: "none",
      label: s.owner.unassigned,
      remove: t.filters.removeUnassigned,
      patch: { owner: undefined },
    },
    deactivated && {
      key: "deactivated",
      label: t.filters.deactivated,
      remove: t.filters.removeDeactivated,
      patch: { deactivated: false },
    },
    confirm && {
      key: "confirm",
      label: t.filters.confirm,
      remove: t.filters.removeConfirm,
      patch: { confirm: false },
    },
    deadline && {
      key: "deadline",
      label: t.filters.deadline,
      remove: t.filters.removeDeadline,
      patch: { deadline: false },
    },
  ].flatMap((chip) => (chip ? [chip] : []));

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-3 md:gap-x-6">
      <label
        ref={searchInput}
        className="relative order-1 block min-w-0 flex-1 md:w-96 md:flex-none"
      >
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground"
        />
        <span className="sr-only">{t.search}</span>
        <Input
          type="text"
          inputMode="search"
          value={text}
          maxLength={MAX_SEARCH_LENGTH}
          onChange={(event) => {
            const value = event.target.value;
            setText(value);
            clearTimer();
            // Skip the request when the trimmed text matches what is already shown.
            if (normalizeSearch(value) === q) return;
            timer.current = setTimeout(() => {
              timer.current = null;
              onSearch(value);
            }, SEARCH_DELAY_MS);
          }}
          placeholder={t.search}
          className="pl-10 pr-10"
        />
        {waiting ? (
          <Loader2
            role="status"
            aria-label={s.searching}
            className="absolute right-3 top-3 size-4 text-muted-foreground motion-safe:animate-spin"
          />
        ) : (
          text && (
            <button
              type="button"
              aria-label={s.listSearchClear}
              className="absolute right-2 top-2 grid size-6 place-items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                clearTimer();
                setText("");
                onSearch("");
              }}
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          )
        )}
      </label>
      <span
        aria-hidden="true"
        className="order-1 hidden h-0 basis-full md:block"
      />
      {/* Phones: each chip group is one line that scrolls sideways inside its own row. */}
      {view === "board" ? (
      <div
        role="group"
        aria-label={t.filters.routeGroup}
        className={`${GROUP} order-3`}
      >
        <Pill on={!route} onClick={() => onChange({ route: undefined })}>
          {t.filters.all}
        </Pill>
        {routeGroups.map((key) => (
          <Pill
            key={key}
            on={route === key}
            onClick={() => onChange({ route: key })}
          >
            {routeLabel[key]}
          </Pill>
        ))}
        <Pill
          on={owner === "me"}
          onClick={() => onChange({ owner: owner === "me" ? undefined : "me" })}
        >
          {t.filters.myStudents}
        </Pill>
      </div>
      ) : (
      <div
        role="group"
        aria-label={t.filters.statusGroup}
        className={`${GROUP} order-4`}
      >
        {STATUSES.map((key) => (
          <Pill key={key} on={key === status} onClick={() => chooseStatus(key)}>
            <CountLabel label={statusLabel[key]} n={statusCount[key]} />
          </Pill>
        ))}
      </div>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="order-2 h-9 shrink-0 rounded-full px-4 text-sm text-foreground/80 md:order-5"
          >
            {t.filters.menu}
            {menuCount > 0 && (
              <span className="tabular-nums text-primary-hover">
                {menuCount}
              </span>
            )}
            <ChevronDown aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56">
          <DropdownMenuCheckboxItem
            checked={changes}
            onSelect={() => onChange({ changes: !changes })}
          >
            {t.filters.changes}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={plans}
            onSelect={() => onChange({ plans: !plans })}
          >
            {t.filters.plans}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={review}
            onSelect={() => onChange({ review: !review })}
          >
            {t.filters.review}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={owner === "me"}
            onSelect={() =>
              onChange({ owner: owner === "me" ? undefined : "me" })
            }
          >
            {s.owner.mine}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={owner === "none"}
            onSelect={() =>
              onChange({ owner: owner === "none" ? undefined : "none" })
            }
          >
            {s.owner.unassigned}
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={deactivated}
            onSelect={() => onChange({ deactivated: !deactivated })}
          >
            {t.filters.deactivated}
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {activeChips.map((chip) => (
        <Button
          key={chip.key}
          type="button"
          variant="outline"
          onClick={() => clear(chip.patch)}
          className="order-6 h-9 rounded-full border-primary-hover px-4 text-sm text-primary-hover"
        >
          {chip.label}
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">{chip.remove}</span>
        </Button>
      ))}
    </div>
  );
}
