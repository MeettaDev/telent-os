import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  /** Field name, e.g. "Title". */
  label: string;
  /** Localized "Optional" hint shown on the Myanmar side. */
  optionalLabel: string;
  enLabel: string;
  mmLabel: string;
  multiline?: boolean;
  rows?: number;
  maxLength: number;
  en: string;
  mm: string;
  onEnChange: (value: string) => void;
  onMmChange: (value: string) => void;
  /** Error under the English input (required). */
  enError?: string;
  idPrefix: string;
};

/** English (required) and Myanmar (optional) inputs: side by side from 768 px, stacked below. */
export function BilingualField({
  label,
  optionalLabel,
  enLabel,
  mmLabel,
  multiline,
  rows = 4,
  maxLength,
  en,
  mm,
  onEnChange,
  onMmChange,
  enError,
  idPrefix,
}: Props) {
  const side = (
    id: string,
    sideLabel: string,
    hint: string | null,
    value: string,
    onChange: (v: string) => void,
    error?: string,
    lang?: string,
  ) => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label} · {sideLabel}
          {hint ? <span className="ml-1 font-normal text-muted-foreground">({hint})</span> : null}
        </label>
        <span className="text-xs tabular-nums text-muted-foreground">
          {value.length}/{maxLength}
        </span>
      </div>
      {multiline ? (
        <Textarea
          id={id}
          lang={lang}
          rows={rows}
          maxLength={maxLength}
          value={value}
          aria-invalid={error ? true : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input
          id={id}
          lang={lang}
          maxLength={maxLength}
          value={value}
          aria-invalid={error ? true : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {side(`${idPrefix}-en`, enLabel, null, en, onEnChange, enError, "en")}
      {side(`${idPrefix}-mm`, mmLabel, optionalLabel, mm, onMmChange, undefined, "my")}
    </div>
  );
}
