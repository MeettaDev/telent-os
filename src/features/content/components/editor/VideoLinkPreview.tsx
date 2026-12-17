"use client";

import { useWatch } from "react-hook-form";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { isTikTokVideo, videoEmbedSrc } from "../../video-embed";
import type { SectionProps } from "./types";

/** The player for the pasted video link, as the website will show it; a note when the host can't be embedded. */
export function VideoLinkPreview({ control }: Pick<SectionProps, "control">) {
  const { dictionary } = useLocale();
  const f = dictionary.content.fields;
  const [link, kind] = useWatch({ control, name: ["videoUrl", "kind"] });
  if (!link || !/^https:\/\/\S+\.\S+\/\S/.test(link.trim())) return null;
  if (isTikTokVideo(link))
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        {f.videoTikTok}{" "}
        <a href={link.trim()} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
          {f.videoOpenTikTok}
        </a>
      </p>
    );
  const src = videoEmbedSrc(link);
  if (!src) return <p className="text-xs leading-relaxed text-muted-foreground">{f.videoNoPreview}</p>;
  return (
    <div
      className={cn(
        "relative mt-1 w-full overflow-hidden rounded-xl border bg-muted",
        kind === "short" ? "aspect-9/16 max-w-60" : "aspect-video max-w-md",
      )}
    >
      <iframe
        key={src}
        src={src}
        title={f.videoPreview}
        className="absolute inset-0 size-full border-0"
        allow="encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
      />
    </div>
  );
}
