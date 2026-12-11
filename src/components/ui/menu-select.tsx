"use client";

import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type MenuSelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

/** A choice from a short list, in the same popover as the other dropdown menus. For filters and pickers; form fields stay `NativeSelect`. `id` and `aria-label` go on the trigger, so a `<label>` or the name works as for a select. */
export function MenuSelect({
  value,
  onValueChange,
  options,
  id,
  "aria-label": ariaLabel,
  className,
  wrapperClassName,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: MenuSelectOption[];
  id?: string;
  "aria-label"?: string;
  className?: string;
  wrapperClassName?: string;
}) {
  const selected = options.find((option) => option.value === value);
  return (
    <div className={cn("relative w-full min-w-0", wrapperClassName)}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            aria-label={ariaLabel}
            className={cn(
              "h-10 w-full min-w-0 justify-between px-4 text-base font-normal text-foreground",
              className,
            )}
          >
            <span className="truncate">{selected?.label ?? ""}</span>
            <ChevronDown aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="max-h-72 min-w-(--radix-dropdown-menu-trigger-width) overflow-y-auto"
        >
          {options.map((option) => (
            <DropdownMenuCheckboxItem
              key={option.value}
              checked={option.value === value}
              disabled={option.disabled}
              onSelect={() => onValueChange(option.value)}
            >
              {option.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
