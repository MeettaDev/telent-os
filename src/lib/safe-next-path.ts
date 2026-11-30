const ORIGIN = "http://next.invalid";

/** Returns `value` as a same-origin path, else "/". Safe for open-redirect checks. */
export function safeNextPath(value: string | null): string {
  if (!value?.startsWith("/")) return "/";
  // The URL parser applies browser rules (backslashes, stripped tabs, dot segments).
  const url = new URL(value, ORIGIN);
  // Dot segments can normalize to "//host", which a browser treats as another origin.
  if (url.origin !== ORIGIN || url.pathname.startsWith("//")) return "/";
  return url.pathname + url.search + url.hash;
}
