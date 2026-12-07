import { cn } from "@/lib/utils";

export type Chip<V extends string = string> = { value: V; label: string };

type Props<V extends string> = {
  options: Chip<V>[];
  value: V | null;
  onChange: (value: V) => void;
  /** Accessible group name ("Due date"). */
  groupLabel: string;
  className?: string;
};

/** Wrapping chip group with one selected chip (DUE DATE in SCREEN-009; "In 3 days · Oct 4", "Pick a date"). */
export function DueDateChips<V extends string>({ options, value, onChange, groupLabel, className }: Props<V>) {
  return (
    <div role="group" aria-label={groupLabel} className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "min-h-11 rounded-full border border-transparent bg-muted px-4 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
            o.value === value && "border-primary bg-primary-tint text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
