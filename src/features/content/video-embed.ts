// The embed address for a video link, or null when the host can't be embedded. Same hosts and rules as the website's
// meetta-landing src/lib/video-embed.ts (change both together), without autoplay: the editor only previews.
// Hosts are matched exactly, and only https links count.

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

function idFrom(url: URL, host: string): string | null {
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "watch") id = url.searchParams.get("v");
    else if (["shorts", "embed", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? null;
  }
  return id !== null && YT_ID.test(id) ? id : null;
}

/** An https link's URL and host (www. and m. dropped), or null for anything else. */
function parse(link: string | null | undefined): { url: URL; host: string } | null {
  if (!link) return null;
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  return { url, host: url.hostname.replace(/^www\./, "").replace(/^m\./, "") };
}

/** The 11-character YouTube video id of a https YouTube link, or null for any other link. */
export function youtubeId(link: string | null | undefined): string | null {
  const p = parse(link);
  return p && idFrom(p.url, p.host);
}

export function videoEmbedSrc(link: string | null | undefined): string | null {
  const p = parse(link);
  if (!p) return null;
  const { url, host } = p;
  const id = idFrom(url, host);
  if (id) return `https://www.youtube-nocookie.com/embed/${id}?rel=0`;
  if (host === "facebook.com") {
    if (!/\/(videos|reel|watch)\b/.test(url.pathname) && !url.searchParams.get("v")) return null;
    const href = encodeURIComponent(`https://www.facebook.com${url.pathname}${url.search}`);
    return `https://www.facebook.com/plugins/video.php?href=${href}&show_text=false`;
  }
  if (host === "tiktok.com") {
    // TikTok's Embed Player (developers.tiktok.com/docs/en/embed-player). rel=0: related videos from the same account.
    // TikTok limits embeds per domain; a limited player shows its own "Watch on TikTok" card, so no fallback here.
    const match = /^\/@[^/]+\/video\/(\d{5,25})\/?$/.exec(url.pathname);
    return match ? `https://www.tiktok.com/player/v1/${match[1]}?rel=0` : null;
  }
  // vm.tiktok.com, vt.tiktok.com, fb.watch and anything else: no embed.
  return null;
}
