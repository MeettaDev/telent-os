import Link from "next/link";
import { ArrowLeft, Info, UserRound } from "lucide-react";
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
  /** "active now" when the student is online. */
  activeNowLabel?: string;
  openStudentHref: string;
  openStudentLabel: string;
  /** Phone: back to the thread list. */
  onBack: () => void;
  backLabel: string;
  /** Phone: opens the side panel sheet. */
  onInfo: () => void;
  infoLabel: string;
};

export function ConversationHeader({
  name,
  studentId,
  image,
  stepLoading,
  stepLine,
  activeNowLabel,
  openStudentHref,
  openStudentLabel,
  onBack,
  backLabel,
  onInfo,
  infoLabel,
}: Props) {
  const subtitle = [stepLine, activeNowLabel].filter(Boolean).join(" · ");
  return (
    <div className="flex shrink-0 items-center gap-2 p-3 sm:gap-3 sm:p-4">
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="md:hidden pointer-coarse:size-11"
        aria-label={backLabel}
        onClick={onBack}
      >
        <ArrowLeft aria-hidden="true" />
      </Button>
      {name ? <ThreadAvatar name={name} studentId={studentId} image={image} /> : <SkeletonBlock className="size-9 shrink-0 rounded-full" />}
      <div className="min-w-0 flex-1">
        {name ? <h2 className="truncate text-base font-semibold">{name}</h2> : <SkeletonBlock className="h-5 w-40 max-w-full" />}
        {stepLoading && !subtitle && <SkeletonBlock className="mt-1 h-3.5 w-48 max-w-full" />}
        {subtitle && (
          <p className="line-clamp-2 text-xs leading-5 text-muted-foreground wrap-anywhere">
            {subtitle}
          </p>
        )}
      </div>
      <Link
        href={openStudentHref}
        className={buttonVariants({
          variant: "outline",
          size: "sm",
          className: "text-sm max-sm:hidden pointer-coarse:min-h-11 max-xl:size-10 max-xl:px-0 pointer-coarse:max-xl:size-11",
        })}
        aria-label={openStudentLabel}
        title={openStudentLabel}
      >
        <UserRound aria-hidden="true" className="xl:hidden" />
        <span className="max-xl:hidden">{openStudentLabel}</span>
      </Link>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="xl:hidden pointer-coarse:size-11"
        aria-label={infoLabel}
        onClick={onInfo}
      >
        <Info aria-hidden="true" />
      </Button>
    </div>
  );
}
