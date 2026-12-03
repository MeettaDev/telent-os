import { isStreamCdnUrl } from "./attachment-rules";

/** iPhone, iPad (including iPadOS, which reports as a Mac with touch). */
function isIosBrowser() {
  return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

async function save(url: string, name: string, signal?: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(String(response.status));
  const href = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

/**
 * Saves a file through the browser: fetch it and save the blob. A failed fetch (an expired link)
 * asks `refresh` for a new link once and tries again; if that fails too the file opens in a new
 * tab. Every URL must be a Stream CDN link. Returns false when nothing could be done.
 */
export async function downloadFile(
  url: string,
  name: string,
  signal?: AbortSignal,
  refresh?: () => Promise<string | null>,
): Promise<boolean> {
  if (!isStreamCdnUrl(url)) return false;
  if (isIosBrowser()) {
    // iPhone and iPad Safari cannot save a blob from a page: open the file so staff can share or
    // save it. The tab must open inside the tap, before any await.
    const tab = window.open(url, "_blank");
    if (!tab) return false;
    tab.opener = null;
    return true;
  }
  try {
    await save(url, name, signal);
    return true;
  } catch {
    if (signal?.aborted) return true;
  }
  const fresh = refresh ? await refresh().catch(() => null) : null;
  const next = fresh && isStreamCdnUrl(fresh) ? fresh : url;
  try {
    if (next !== url) {
      await save(next, name, signal);
      return true;
    }
  } catch {
    if (signal?.aborted) return true;
  }
  // Not "noopener" in the features string: that makes window.open return null even when it worked.
  const tab = window.open(next, "_blank");
  if (!tab) return false;
  tab.opener = null;
  return true;
}
