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
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map(({ code, label }) => (
          <label
            key={code}
            className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2 text-sm"
          >
            <input
              type="checkbox"
              className="size-4 accent-primary"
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
