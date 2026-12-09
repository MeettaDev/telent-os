import { cn } from "@/lib/utils";

function initials(name: string) {
  return (Array.from(name.trim())[0] ?? "?").toUpperCase();
}

/** Round avatar: the photo when there is one, else the first letter of the name. Decorative; callers label it. */
export function OwnerAvatar({
  name,
  image,
  className,
}: {
  name: string;
  image?: string | null;
  className?: string;
}) {
  const base = "size-8 shrink-0 rounded-full";
  if (image)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- remote Google photo, no loader configured
      <img
        src={image}
        alt=""
        referrerPolicy="no-referrer"
        className={cn(base, "object-cover", className)}
      />
    );
  return (
    <span
      aria-hidden="true"
      className={cn(
        base,
        "inline-flex items-center justify-center bg-primary text-sm font-semibold text-white",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
