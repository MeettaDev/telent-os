import { cn } from "@/lib/utils";

// Soft tones picked from the student id; each pair reads on light and dark cards.
const TONES = [
  "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  "bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300",
  "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300",
  "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
] as const;

type Props = {
  name: string;
  studentId: number;
  /** Google profile photo; initials on a soft tone when null. */
  image?: string | null;
  className?: string;
};

/** Student avatar for the Inbox list and conversation header. */
export function ThreadAvatar({ name, studentId, image, className }: Props) {
  const base = "size-9 shrink-0 rounded-full";
  if (image)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- remote Google photo, no loader configured
      <img src={image} alt="" referrerPolicy="no-referrer" className={cn(base, "object-cover", className)} />
    );
  return (
    <span
      aria-hidden="true"
      className={cn(base, "flex items-center justify-center text-base font-bold", TONES[Math.abs(studentId) % TONES.length], className)}
    >
      {(Array.from(name.trim())[0] ?? "?").toUpperCase()}
    </span>
  );
}
