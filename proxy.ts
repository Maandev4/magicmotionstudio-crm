import { NextResponse, type NextRequest } from "next/server";

const NOINDEX = "noindex, nofollow, noarchive";

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname === "/robots.txt") {
    return new NextResponse("User-agent: *\nDisallow: /\n", {
      status: 200,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "X-Robots-Tag": NOINDEX,
        "Cache-Control": "private, no-store",
      },
    });
  }

  // Redirect legacy /crm or /crm/login paths cleanly to root "/" and "/login".
  if (pathname === "/crm" || pathname === "/crm/") {
    const dest = new URL("/" + req.nextUrl.search, req.url);
    const res = NextResponse.redirect(dest, 307);
    res.headers.set("X-Robots-Tag", NOINDEX);
    return res;
  }
  if (pathname === "/crm/login" || pathname === "/crm/login/") {
    const dest = new URL("/login" + req.nextUrl.search, req.url);
    const res = NextResponse.redirect(dest, 307);
    res.headers.set("X-Robots-Tag", NOINDEX);
    return res;
  }

  const res = NextResponse.next();
  res.headers.set("X-Robots-Tag", NOINDEX);
  const isStatic = pathname.startsWith("/_next/") || /\.[a-z0-9]{2,5}$/i.test(pathname);
  if (!isStatic) {
    res.headers.set("Cache-Control", "private, no-store");
  }
  return res;
}

export const config = {
  matcher: "/:path*",
};
