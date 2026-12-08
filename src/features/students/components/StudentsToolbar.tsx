"use client";
import { useEffect, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import {
  MAX_SEARCH_LENGTH,
  normalizeSearch,
  STUDENT_TURNS,
  type StudentsOwner,
  type StudentsTurn,
} from "@/features/students/hooks/useStudentsUrlState";
import { cn } from "@/lib/utils";

const SEARCH_DELAY_MS = 1800;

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
        "h-9 rounded-full px-4 text-sm",
        on
          ? "border-foreground bg-foreground text-background hover:bg-foreground/90"
          : "text-foreground/80",
      )}
    >
      {children}
    </Button>
  );
}

export function StudentsToolbar({
  q,
  onSearch,
  loading,
  turn,
  onTurnChange,
  attention,
  onClearAttention,
  changes,
  onClearChanges,
  plans,
  onClearPlans,
  review,
  onClearReview,
  deactivated,
  onSetDeactivated,
  owner,
  onOwnerChange,
}: {
  /** The search text currently in the URL (what the list shows). */
  q: string;
  onSearch: (q: string) => void;
  /** A search is waiting for results (a new `q` is loading). */
  loading: boolean;
  turn: StudentsTurn;
  onTurnChange: (turn: StudentsTurn) => void;
  /** The My Work "No next action" filter is on. */
  attention: boolean;
  onClearAttention: () => void;
  /** The My Work "Change requests" filter is on. */
  changes: boolean;
  onClearChanges: () => void;
  /** The Today "Plans" filter is on. */
  plans: boolean;
  onClearPlans: () => void;
  /** The My Work "Documents to review" filter is on. */
  review: boolean;
  onClearReview: () => void;
  /** The Deactivated filter is on: only deactivated students show. */
  deactivated: boolean;
  onSetDeactivated: (on: boolean) => void;
  /** The Owner pill that is on (one param); undefined = everyone. */
  owner: StudentsOwner;
  onOwnerChange: (owner: StudentsOwner) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const s = dictionary.students;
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
  return (
    <div className="flex flex-col gap-3">
      <label ref={searchInput} className="relative block sm:w-96">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground"
        />
        <span className="sr-only">{s.listSearch}</span>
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
          placeholder={s.listSearch}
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
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <div
          role="group"
          aria-label={t.columns.turn}
          className="flex flex-wrap gap-2"
        >
          {STUDENT_TURNS.map((key) => (
            <Pill key={key} on={key === turn} onClick={() => onTurnChange(key)}>
              {t.filters[key]}
            </Pill>
          ))}
          {attention && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onClearAttention();
                searchInput.current?.querySelector("input")?.focus(); // the chip unmounts; keep focus on a stable control
              }}
              className="h-9 rounded-full border-primary-hover px-4 text-sm text-primary-hover"
            >
              {t.filters.attention}
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">{t.filters.removeAttention}</span>
            </Button>
          )}
          {changes && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onClearChanges();
                searchInput.current?.querySelector("input")?.focus();
              }}
              className="h-9 rounded-full border-primary-hover px-4 text-sm text-primary-hover"
            >
              {t.filters.changes}
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">{t.filters.removeChanges}</span>
            </Button>
          )}
          {plans && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onClearPlans();
                searchInput.current?.querySelector("input")?.focus();
              }}
              className="h-9 rounded-full border-primary-hover px-4 text-sm text-primary-hover"
            >
              {t.filters.plans}
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">{t.filters.removePlans}</span>
            </Button>
          )}
          {review && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onClearReview();
                searchInput.current?.querySelector("input")?.focus();
              }}
              className="h-9 rounded-full border-primary-hover px-4 text-sm text-primary-hover"
            >
              {t.filters.review}
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">{t.filters.removeReview}</span>
            </Button>
          )}
        </div>
        <div
          role="group"
          aria-label={s.owner.groupLabel}
          className="flex flex-wrap gap-2"
        >
          {(["me", "none"] as const).map((key) => (
            <Pill
              key={key}
              on={key === owner}
              // Tapping the active pill turns it off.
              onClick={() => onOwnerChange(key === owner ? undefined : key)}
            >
              {key === "me" ? s.owner.mine : s.owner.unassigned}
            </Pill>
          ))}
        </div>
        {/* A modifier, not a turn or an owner: its own group so "All" stays the turn it is. */}
        <Pill on={deactivated} onClick={() => onSetDeactivated(!deactivated)}>
          {t.filters.deactivated}
        </Pill>
      </div>
    </div>
  );
}
