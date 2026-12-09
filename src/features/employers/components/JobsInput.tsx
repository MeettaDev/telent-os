"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { useLocale } from "@/providers/locale-provider";
import { MAX_JOBS } from "../schemas";

export const MAX_JOB_LENGTH = 80;

/** Tag input: Enter (or leaving the box) adds the typed title; × removes one. Duplicates are ignored case-insensitively. */
export function JobsInput({
  id,
  value,
  onChange,
  placeholder,
  invalid,
  "aria-describedby": describedBy,
}: {
  id: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  invalid?: boolean;
  "aria-describedby"?: string;
}) {
  const t = useLocale().dictionary.employers.form;
  const [text, setText] = useState("");
  const full = value.length >= MAX_JOBS;

  function add() {
    const title = text.trim().replace(/\s+/g, " ");
    setText("");
    if (
      !title ||
      full ||
      value.some((job) => job.toLowerCase() === title.toLowerCase())
    )
      return;
    onChange([...value, title]);
  }

  return (
    <div
      className="flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-input bg-card px-1.5 py-1 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 has-[[aria-invalid=true]]:border-destructive"
      aria-invalid={invalid}
    >
      {value.map((job) => (
        <span
          key={job}
          className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary-tint py-0.5 ps-2 pe-1 text-xs font-medium text-primary-hover"
        >
          <span className="min-w-0 truncate">{job}</span>
          <button
            type="button"
            aria-label={t.removeJob.replace("{name}", job)}
            className="grid size-4 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-primary/15"
            onClick={() => onChange(value.filter((item) => item !== job))}
          >
            <X aria-hidden="true" className="size-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={text}
        maxLength={MAX_JOB_LENGTH}
        disabled={full}
        autoComplete="off"
        placeholder={value.length ? undefined : placeholder}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        className="h-6 min-w-24 flex-1 bg-transparent px-1.5 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault(); // add the tag, not submit the form
            add();
          } else if (event.key === "Backspace" && !text && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={add}
      />
    </div>
  );
}
