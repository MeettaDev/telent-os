"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

const tabs = [
  { key: "universities", href: "/universities" },
  { key: "routes", href: "/universities/routes" },
] as const;

export function CatalogTabs({
  active,
}: {
  active: (typeof tabs)[number]["key"];
}) {
  const t = useLocale().dictionary.universityWorkspace;
  return (
    <nav aria-label={t.tabsLabel} className="flex flex-wrap gap-2">
      {tabs.map(({ key, href }) => (
        <Link
          key={key}
          href={href}
          aria-current={key === active ? "page" : undefined}
          className={cn(
            "inline-flex min-h-9 items-center rounded-full border px-4 py-1 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            key === active
              ? "border-foreground bg-foreground text-background"
              : "bg-background hover:bg-muted",
          )}
        >
          {t.tabs[key]}
        </Link>
      ))}
    </nav>
  );
}
