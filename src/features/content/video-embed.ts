// The embed address for a video link, or null when the host can't be embedded. Same hosts and rules as the website's
// meetta-landing src/lib/video-embed.ts (change both together), without autoplay: the editor only previews.
// Hosts are matched exactly, and only https links count.

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

function youtubeId(url: URL, host: string): string | null {
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "watch") id = url.searchParams.get("v");
    else if (["shorts", "embed", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? null;
  }
  return id !== null && YT_ID.test(id) ? id : null;
}

/** A TikTok video's own address (the website opens it on TikTok instead of embedding it). */
export function isTikTokVideo(link: string | null | undefined): boolean {
  try {
    const url = new URL((link ?? "").trim());
    const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");
    return url.protocol === "https:" && (host === "tiktok.com" || host === "vm.tiktok.com" || host === "vt.tiktok.com");
  } catch {
    return false;
  }
}

export function videoEmbedSrc(link: string | null | undefined): string | null {
  if (!link) return null;
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");
  const id = youtubeId(url, host);
  if (id) return `https://www.youtube-nocookie.com/embed/${id}?rel=0`;
  if (host === "facebook.com") {
    if (!/\/(videos|reel|watch)\b/.test(url.pathname) && !url.searchParams.get("v")) return null;
    const href = encodeURIComponent(`https://www.facebook.com${url.pathname}${url.search}`);
    return `https://www.facebook.com/plugins/video.php?href=${href}&show_text=false`;
  }
  // TikTok: no embed. Its player refuses some networks (429 from the dev machine in Yangon, 2026-12-17), so the website
  // shows the cover and opens TikTok instead (user's call, 2026-12-17).
  // vm.tiktok.com, vt.tiktok.com, fb.watch and anything else: no embed.
  return null;
}
