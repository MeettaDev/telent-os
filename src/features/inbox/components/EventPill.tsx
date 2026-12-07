import { cn } from "@/lib/utils";

type Props = {
  /** Finished, localized text ("Father's NRC v2 received · in Nway Nway's review"). */
  text: string;
  /** Staff name where a staff action caused it ("Hsu Wai marked the consultation complete"). */
  actor?: string;
  /** Already formatted ("08:40"). */
  time?: string;
  className?: string;
};

/** Centred system event in the conversation. Never counts as unread or Waiting. */
export function EventPill({ text, actor, time, className }: Props) {
  return (
    <div className={cn("flex justify-center px-2", className)}>
      <p className="max-w-full rounded-full bg-emerald-50 px-3 py-1 text-center text-xs font-medium text-emerald-700 wrap-anywhere dark:bg-emerald-950/40 dark:text-emerald-300">
        {[actor ? `${actor} ${text}` : text, time].filter(Boolean).join(" · ")}
      </p>
    </div>
  );
}
