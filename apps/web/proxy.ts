import { type NextRequest, NextResponse } from "next/server";

/**
 * In the deployed app the browser calls /api/* on the same site, and this proxy
 * forwards it to the private API with the shared access key. Locally, when
 * API_ORIGIN is not set, it does nothing and the browser calls the API directly.
 */
export function proxy(request: NextRequest) {
  const origin = process.env.API_ORIGIN;
  const key = process.env.API_ACCESS_KEY;
  if (!origin || !key) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  const target = new URL(pathname.slice("/api".length) + search, origin);
  const headers = new Headers(request.headers);
  headers.set("x-leadlens-key", key);
  return NextResponse.rewrite(target, { request: { headers } });
}

export const config = { matcher: "/api/:path*" };
