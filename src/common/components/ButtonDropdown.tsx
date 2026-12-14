"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type ButtonDropdownItem = {
  key: string;
  label: string;
  /** A link item; with `download` the browser saves the file. */
  href?: string;
  download?: boolean;
  onSelect?: () => void;
};

/** An outline button that opens a menu of items. The one look for "pick an action" dropdowns. */
export function ButtonDropdown({
  icon,
  label,
  ariaLabel,
  items,
  align = "end",
  className,
}: {
  icon?: ReactNode;
  label: string;
  ariaLabel?: string;
  items: ButtonDropdownItem[];
  align?: "start" | "center" | "end";
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={ariaLabel}
          className={className}
        >
          {icon}
          {label}
          <ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align}>
        {items.map((item) =>
          item.href ? (
            <DropdownMenuItem key={item.key} asChild>
              <a href={item.href} download={item.download}>
                {item.label}
              </a>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem key={item.key} onSelect={item.onSelect}>
              {item.label}
            </DropdownMenuItem>
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
