import { NextResponse, type NextRequest } from "next/server";
// Cheap gate: no session cookie → login. Real validation happens server-side on every request.
export function middleware(req: NextRequest) {
  const has = req.cookies.get("demia_session");
  if (!has && !req.nextUrl.pathname.startsWith("/login")) {
    const url = req.nextUrl.clone(); // keeps basePath when deployed under a sub-path
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}
export const config = { matcher: ["/((?!_next|brand|favicon|api/health).*)"] };
