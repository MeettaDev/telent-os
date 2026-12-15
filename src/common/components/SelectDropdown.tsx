"use client";

import { ComboboxDropdown } from "@/common/components/ComboboxDropdown";
import { useLocale } from "@/providers/locale-provider";

export type SelectOption = { value: string; label: string };

/**
 * The form-field replacement for a native select: a typeable pick-one list in the shared
 * dropdown look. `value` "" means nothing picked. With `emptyLabel` the field may be cleared
 * (clearing the text sets ""); without it a value is always kept.
 */
export function SelectDropdown({
  id,
  value,
  onValueChange,
  options,
  emptyLabel,
  disabled,
  invalid,
  describedBy,
  ariaLabel,
  className,
  wrap,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  /** Shown as the placeholder when nothing is picked; its presence allows clearing. */
  emptyLabel?: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  ariaLabel?: string;
  /** Extra classes for the input, e.g. a compact height. */
  className?: string;
  /** Show a long picked label wrapped instead of clipped (see ComboboxDropdown). */
  wrap?: boolean;
}) {
  const t = useLocale().dictionary.select;
  return (
    <ComboboxDropdown
      id={id ?? ""}
      value={value || undefined}
      options={options.map((o) => ({ id: o.value, label: o.label }))}
      fallbackLabel={value}
      placeholder={emptyLabel ?? ""}
      disabled={disabled}
      invalid={invalid}
      describedBy={describedBy}
      ariaLabel={ariaLabel}
      inputClassName={className}
      wrap={wrap}
      listLabel={t.listLabel}
      noMatchesLabel={t.noMatches}
      onChange={(next) => {
        if (next !== undefined) onValueChange(next);
        else if (emptyLabel !== undefined) onValueChange("");
      }}
    />
  );
}
