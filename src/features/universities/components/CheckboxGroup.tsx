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
    <fieldset disabled={disabled} className="min-w-0 space-y-2">
      <legend className="text-sm font-semibold">{legend}</legend>
      {help && <p className="text-sm text-muted-foreground">{help}</p>}
      <div className="flex flex-wrap gap-2">
        {options.map(({ code, label }) => (
          <label
            key={code}
            className="inline-flex min-h-8 cursor-pointer items-center rounded-full border border-input bg-card px-3 text-sm transition-colors hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-primary-tint has-[:checked]:font-semibold has-[:checked]:text-primary-hover has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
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
