"use client";

import { useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Pencil } from "lucide-react";
import { toast } from "sonner";
import { FormField } from "@/common/components/FormField";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import { saveCurrencyRate } from "../actions";
import { formatTimestamp } from "../format";
import { universityKeys, useCurrencyRate } from "../queries";

// 3 shows as "3.0"; 3.25 stays "3.25".
const showRate = (perKrw: number) =>
  Number.isInteger(perKrw) ? perKrw.toFixed(1) : String(perKrw);

/** "1 KRW = 3.0 MMK, updated by X on date" with an Edit dialog. */
export function RatePanel() {
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace.rate;
  const queryClient = useQueryClient();
  const { data, error } = useCurrencyRate();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [isPending, setIsPending] = useState(false);
  const pending = useRef(false); // sync guard; state is stale inside handlers
  const [fieldError, setFieldError] = useState("");
  const [formError, setFormError] = useState("");
  // null data means no rate is set yet; undefined means still loading.
  const noRate = data === null;
  if (error) throw error;

  function close(next: boolean) {
    if (pending.current) return;
    setOpen(next);
    if (next) setValue(data ? showRate(data.perKrw) : "");
    setFieldError("");
    setFormError("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    const perKrw = Number(value);
    if (
      !value.trim() ||
      !Number.isFinite(perKrw) ||
      perKrw <= 0 ||
      perKrw > 1000
    ) {
      setFieldError(t.errors.positive);
      return;
    }
    pending.current = true;
    setIsPending(true);
    setFieldError("");
    setFormError("");
    try {
      const result = await saveCurrencyRate({ perKrw });
      if (result.ok) {
        pending.current = false;
        setIsPending(false);
        setOpen(false);
        void queryClient.invalidateQueries({ queryKey: universityKeys.rate() });
        toast.success(t.success);
        return;
      }
      setFieldError(t.errors.positive);
    } catch {
      setFormError(t.errors.failed);
    }
    pending.current = false;
    setIsPending(false);
  }

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div aria-busy={data === undefined} className="min-w-0">
          <p className="text-sm font-semibold text-primary-hover">{t.title}</p>
          {data ? (
            <p className="text-sm">
              {t.summary.replace("{rate}", showRate(data.perKrw))}
              {", "}
              {(data.updatedByName ? t.updated : t.updatedNoName)
                .replace("{name}", data.updatedByName ?? "")
                .replace("{date}", formatTimestamp(data.updatedAt))}
            </p>
          ) : noRate ? (
            <p className="text-sm">{t.none}</p>
          ) : (
            <span
              aria-hidden="true"
              className="mt-1 block h-5 w-72 max-w-full rounded bg-muted motion-safe:animate-pulse"
            />
          )}
        </div>
        <Dialog open={open} onOpenChange={close}>
          <DialogTrigger asChild>
            <Button
              type="button"
              variant="outline"
              disabled={data === undefined}
            >
              <Pencil aria-hidden="true" />
              {t.edit}
            </Button>
          </DialogTrigger>
          <DialogContent closeLabel={t.close} className="max-w-md">
            <DialogTitle className="pr-6 text-lg font-semibold">
              {t.dialogTitle}
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              {t.dialogDescription}
            </DialogDescription>
            <form noValidate className="mt-5 space-y-4" onSubmit={submit}>
              <fieldset disabled={isPending} className="min-w-0">
                <FormField id={id} label={t.field} error={fieldError}>
                  <Input
                    id={id}
                    inputMode="decimal"
                    autoComplete="off"
                    value={value}
                    aria-invalid={!!fieldError}
                    aria-describedby={fieldError ? `${id}-error` : undefined}
                    onChange={(event) => setValue(event.target.value)}
                  />
                </FormField>
              </fieldset>
              {formError && (
                <p role="alert" className="text-sm text-destructive">
                  {formError}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => close(false)}
                >
                  {t.cancel}
                </Button>
                <Button type="submit" disabled={isPending}>
                  {isPending && (
                    <LoaderCircle className="animate-spin motion-reduce:animate-none" />
                  )}
                  {isPending ? t.submitting : t.submit}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
