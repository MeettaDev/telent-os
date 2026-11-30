"use client";

// A labelled group of checkboxes over a fixed list of codes.
export function CheckboxGroup({
  legend,
  help,
  options,
  value,
  onChange,
  disabled,
}: {
  legend: string;
  help?: string;
  options: readonly { code: string; label: string }[];
  value: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-1.5">
      <legend className="sr-only">{legend}</legend>
      <div aria-hidden="true" className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm font-semibold">{legend}</span>
        {help && <span className="text-xs text-muted-foreground">{help}</span>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map(({ code, label }) => (
          <label
            key={code}
            className="inline-flex min-h-7 cursor-pointer items-center rounded-full border border-input bg-card px-2.5 text-[13px] transition-colors hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-primary-tint has-[:checked]:font-semibold has-[:checked]:text-primary-hover has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
          >
            <input
              type="checkbox"
              className="sr-only"
              checked={value.includes(code)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...value, code]
                    : value.filter((item) => item !== code),
                )
              }
            />
            <span className="min-w-0 wrap-anywhere">{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
