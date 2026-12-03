import Link from "next/link";
import { ArrowLeft, Info } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

type Props = {
  name: string;
  initial: string;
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
  initial,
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
        className="md:hidden"
        aria-label={backLabel}
        onClick={onBack}
      >
        <ArrowLeft aria-hidden="true" />
      </Button>
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-base font-bold text-primary-foreground"
      >
        {initial}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-base font-semibold">{name}</h2>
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
          className: "text-sm max-sm:hidden",
        })}
      >
        {openStudentLabel}
      </Link>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="xl:hidden"
        aria-label={infoLabel}
        onClick={onInfo}
      >
        <Info aria-hidden="true" />
      </Button>
    </div>
  );
}
