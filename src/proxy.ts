import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

// Optimistic check only: no cookie means no session. Authorization is requireStaff() on the server.
export function proxy(request: NextRequest) {
  if (getSessionCookie(request, { cookiePrefix: "meetta-admin" })) return NextResponse.next();
  // API callers get a 401 they can act on, not a redirect to the HTML sign-in page.
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except sign-in, the auth API, the Expo confirm-plan endpoint (it checks its own
  // service token), and Next internals. Dotted paths are not skipped: there is no public/
  // folder, and a dot in a route segment must not bypass the check.
  matcher: ["/((?!login(?:/|$)|api/auth(?:/|$)|api/internal/consultation/confirm-plan$|_next/|favicon\\.ico$).*)"],
};
