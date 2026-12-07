import { cn } from "@/lib/utils";
import { DueDateChips, type Chip } from "./DueDateChips";

export type SlotDay = { value: string; weekday: string; day: string; disabled?: boolean };

type DaysProps = {
  days: SlotDay[];
  value: string | null;
  onChange: (value: string) => void;
  groupLabel: string;
  className?: string;
};

/** The 5 slot days: weekday over number, selected filled primary (SCREEN-011). */
export function SlotDays({ days, value, onChange, groupLabel, className }: DaysProps) {
  return (
    <div role="group" aria-label={groupLabel} className={cn("grid grid-cols-5 gap-2", className)}>
      {days.map((d) => (
        <button
          key={d.value}
          type="button"
          disabled={d.disabled}
          aria-pressed={d.value === value}
          onClick={() => onChange(d.value)}
          className={cn(
            "flex min-h-16 flex-col items-center justify-center rounded-2xl bg-muted px-1 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
            d.value === value && "bg-primary text-primary-foreground",
          )}
        >
          <span className="text-sm">{d.weekday}</span>
          <span className="text-xl font-semibold">{d.day}</span>
        </button>
      ))}
    </div>
  );
}

/** Open times for the chosen day; same chips as the due date. */
export function SlotTimes(props: { times: Chip[]; value: string | null; onChange: (v: string) => void; groupLabel: string; className?: string }) {
  const { times, ...rest } = props;
  return <DueDateChips options={times} className={cn("grid grid-cols-3 sm:grid-cols-4", props.className)} {...rest} />;
}

type ToggleProps<V extends string> = {
  options: Chip<V>[];
  value: V;
  onChange: (value: V) => void;
  groupLabel: string;
  className?: string;
};

/** Two-way segmented toggle (HOW: Online / At the Yangon office). */
export function SegmentedToggle<V extends string>({ options, value, onChange, groupLabel, className }: ToggleProps<V>) {
  return (
    <div role="group" aria-label={groupLabel} className={cn("grid auto-cols-fr grid-flow-col gap-1 rounded-full bg-muted p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "min-h-11 rounded-full px-3 text-sm font-medium text-muted-foreground outline-none wrap-anywhere focus-visible:ring-2 focus-visible:ring-ring",
            o.value === value && "bg-card text-foreground shadow-sm",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
