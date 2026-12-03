"use client";
import { buttonVariants } from "@/components/ui/button";
import { localized } from "@/features/task-templates/labels";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export const chipClass =
  "h-auto min-h-9 whitespace-normal rounded-full px-3 py-1.5 text-sm";
export const selectedClass =
  "border-primary bg-primary-tint font-bold text-primary-hover";

type Check = { id: string; label: { en: string; mm: string } };

/** The reason chips of the fix dialog: the checks marked Fix (read-only), or every check to pick from, plus Other. */
export function ReviewFixReasons({
  checks,
  fixes,
  selected,
  onSelectedChange,
  other,
  onOtherChange,
  onChange,
}: {
  checks: Check[];
  fixes: Check[];
  selected: string[];
  onSelectedChange?: (ids: string[]) => void;
  other: boolean;
  onOtherChange: (other: boolean) => void;
  /** Called on any change, so the dialog can clear its error. */
  onChange: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const copy = dictionary.studentWorkspace.review.passport.fixDialog;
  return (
    <fieldset className="min-w-0">
      <legend className="mb-3 text-xs font-bold uppercase text-primary-hover">
        {onSelectedChange ? copy.reasonsPick : copy.reasons}
      </legend>
      <div className="flex flex-wrap gap-2">
        {(onSelectedChange ? checks : fixes).map((check) => {
          const on = selected.includes(check.id);
          const className = buttonVariants({
            variant: "outline",
            className: cn(
              chipClass,
              on && selectedClass,
              "h-auto max-w-full text-left",
            ),
          });
          return onSelectedChange ? (
            <button
              key={check.id}
              type="button"
              aria-pressed={on}
              className={cn(className, "cursor-pointer")}
              onClick={() => {
                onSelectedChange(
                  on
                    ? selected.filter((id) => id !== check.id)
                    : [...selected, check.id],
                );
                onChange();
              }}
            >
              {localized(check.label, locale)}
            </button>
          ) : (
            <span key={check.id} className={cn(className, "cursor-default")}>
              {localized(check.label, locale)}
            </span>
          );
        })}
        <label>
          <input
            type="checkbox"
            checked={other}
            className="peer sr-only"
            onChange={(event) => {
              onOtherChange(event.target.checked);
              onChange();
            }}
          />
          <span
            className={buttonVariants({
              variant: "outline",
              className: cn(
                chipClass,
                "cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                other && selectedClass,
              ),
            })}
          >
            {copy.other}
          </span>
        </label>
      </div>
      {fixes.length === 0 && !other && !onSelectedChange && (
        <p className="mt-2 text-xs text-muted-foreground">
          {copy.reasonsEmpty}
        </p>
      )}
    </fieldset>
  );
}
