"use client";

import { useId } from "react";

import { Checkbox } from "@/components/ui/checkbox";

type NotifyStudentCheckboxProps = {
  checked: boolean;
  disabled?: boolean;
  /** "Notify the student". */
  label: string;
  /** "Sends a push notification to the student's phone." */
  helper: string;
  onCheckedChange: (checked: boolean) => void;
};

/** The unticked-by-default tickbox, used inside the confirm dialog and the Fix, Record outcome and Decline dialogs. */
export function NotifyStudentCheckbox({
  checked,
  disabled,
  label,
  helper,
  onCheckedChange,
}: NotifyStudentCheckboxProps) {
  const id = useId();
  return (
    <div className="mt-4 flex items-start gap-3">
      <Checkbox
        aria-describedby={`${id}-helper`}
        checked={checked}
        className="mt-0.5"
        disabled={disabled}
        id={id}
        onCheckedChange={(next) => onCheckedChange(next === true)}
      />
      <div className="min-w-0">
        <label
          className="cursor-pointer text-sm font-semibold leading-relaxed"
          htmlFor={id}
        >
          {label}
        </label>
        <p
          className="text-sm leading-relaxed text-muted-foreground"
          id={`${id}-helper`}
        >
          {helper}
        </p>
      </div>
    </div>
  );
}
