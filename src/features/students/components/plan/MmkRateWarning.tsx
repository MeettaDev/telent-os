"use client";
import Link from "next/link";
import { useCurrencyRate } from "@/features/universities/queries";
import { useLocale } from "@/providers/locale-provider";

/** Warns on the plan page when no MMK rate is set: a new plan then keeps the old bank steps. */
export function MmkRateWarning() {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  const { data } = useCurrencyRate();
  // undefined: still loading (or failed); a rate exists: nothing to warn about.
  if (data !== null) return null;
  return (
    <p
      role="status"
      className="mx-4 mt-4 rounded-xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-800 md:mx-6 xl:mx-8 dark:bg-amber-950/40 dark:text-amber-300"
    >
      {t.mmkRateMissing}{" "}
      <Link href="/routes" className="font-medium underline underline-offset-2">
        {t.mmkRateLink}
      </Link>
    </p>
  );
}
