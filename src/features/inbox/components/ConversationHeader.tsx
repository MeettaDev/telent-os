import Link from "next/link";
import { Info, MessagesSquare, UserRound } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { ThreadAvatar } from "./ThreadAvatar";

type Props = {
  name: string;
  studentId: number;
  image?: string | null;
  /** The step line is still loading: show a placeholder under the name. */
  stepLoading?: boolean;
  /** e.g. "Documents · Legalized papers step 1 · app" */
  stepLine?: string;
  /** "Active now" when the student is online. */
  activeNowLabel?: string;
  openStudentHref: string;
  openStudentLabel: string;
  /** Phone: opens the conversation list drawer. */
  onList: () => void;
  listLabel: string;
  /** Below xl: opens the side panel sheet. */
  onInfo: () => void;
  infoLabel: string;
};

/** One compact row: conversation list (phone), avatar, name with a one-line status under it, icon actions. */
export function ConversationHeader({
  name,
  studentId,
  image,
  stepLoading,
  stepLine,
  activeNowLabel,
  openStudentHref,
  openStudentLabel,
  onList,
  listLabel,
  onInfo,
  infoLabel,
}: Props) {
  const icon = "size-9 pointer-coarse:size-11";
  return (
    <div className="flex shrink-0 items-center gap-2 border-b px-2.5 py-2 sm:gap-3 sm:px-5 sm:py-4">
      <Button type="button" size="icon" variant="ghost" className={`${icon} -ms-1 md:hidden`} aria-label={listLabel} title={listLabel} onClick={onList}>
        <MessagesSquare aria-hidden="true" />
      </Button>
      {name ? (
        <ThreadAvatar name={name} studentId={studentId} image={image} className="size-9 text-sm sm:size-10 sm:text-base" />
      ) : (
        <SkeletonBlock className="size-9 shrink-0 rounded-full sm:size-10" />
      )}
      <div className="min-w-0 flex-1">
        {name ? <h2 className="truncate text-[15px] font-semibold leading-5 sm:text-lg sm:leading-6">{name}</h2> : <SkeletonBlock className="h-5 w-40 max-w-full" />}
        {stepLoading && !stepLine && !activeNowLabel ? (
          <SkeletonBlock className="mt-1 h-3.5 w-48 max-w-full" />
        ) : (
          (stepLine || activeNowLabel) && (
            <p className="flex items-center gap-1.5 text-xs leading-4 text-muted-foreground">
              {activeNowLabel && (
                <span className="inline-flex shrink-0 items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
                  {activeNowLabel}
                </span>
              )}
              {stepLine && <span className="min-w-0 truncate">{stepLine}</span>}
            </p>
          )
        )}
      </div>
      <Link
        href={openStudentHref}
        className={buttonVariants({
          variant: "outline",
          size: "sm",
          className:
            "rounded-full border-primary px-5 text-sm font-semibold text-primary-hover hover:bg-primary-tint max-xl:size-9 max-xl:px-0 xl:h-11 pointer-coarse:max-xl:size-11 pointer-coarse:min-h-11",
        })}
        aria-label={openStudentLabel}
        title={openStudentLabel}
      >
        <UserRound aria-hidden="true" className="xl:hidden" />
        <span className="max-xl:hidden">{openStudentLabel}</span>
      </Link>
      <Button type="button" size="icon" variant="ghost" className={`${icon} xl:hidden`} aria-label={infoLabel} onClick={onInfo}>
        <Info aria-hidden="true" />
      </Button>
    </div>
  );
}
