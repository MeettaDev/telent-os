import { cn } from "@/lib/utils";

// Solid tones picked from the student id; white initials read on light and dark cards.
const TONES = [
  "bg-blue-500",
  "bg-orange-700",
  "bg-green-700",
  "bg-violet-600",
  "bg-zinc-600",
  "bg-teal-600",
  "bg-rose-600",
  "bg-indigo-600",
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
  const base = "size-10 shrink-0 rounded-full";
  if (image)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- remote Google photo, no loader configured
      <img src={image} alt="" referrerPolicy="no-referrer" className={cn(base, "object-cover", className)} />
    );
  return (
    <span
      aria-hidden="true"
      className={cn(base, "flex items-center justify-center text-base font-semibold text-white", TONES[Math.abs(studentId) % TONES.length], className)}
    >
      {(Array.from(name.trim())[0] ?? "?").toUpperCase()}
    </span>
  );
}
