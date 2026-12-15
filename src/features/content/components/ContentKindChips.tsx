import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Filter chips: wrap on desktop, one line that scrolls sideways on phones. Counts come with the page. */
export function ContentKindChips<K extends string>({
  label,
  chips,
  value,
  onChange,
}: {
  label: string;
  chips: readonly { key: K; label: string; count: number | undefined }[];
  value: K;
  onChange: (key: K) => void;
}) {
  return (
    <nav
      aria-label={label}
      className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0"
    >
      {chips.map((chip) => (
        <Button
          key={chip.key}
          type="button"
          variant="outline"
          aria-pressed={chip.key === value}
          className={cn(
            "h-8 shrink-0 rounded-full px-3 text-sm",
            chip.key === value &&
              "border-foreground bg-foreground text-background hover:bg-foreground/90",
          )}
          onClick={() => chip.key !== value && onChange(chip.key)}
        >
          {chip.label}{" "}
          <span className="tabular-nums">{chip.count}</span>
        </Button>
      ))}
    </nav>
  );
}
