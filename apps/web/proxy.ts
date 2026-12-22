import { type NextRequest, NextResponse } from "next/server";
import { apiTarget } from "@/lib/api-target";

/**
 * In the deployed app the browser calls /api/* on the same site, and this proxy
 * forwards it to the private API with the shared access key. Locally, when
 * API_ORIGIN is not set, it does nothing and the browser calls the API directly.
 */
export function proxy(request: NextRequest) {
  const origin = process.env.API_ORIGIN;
  const key = process.env.API_ACCESS_KEY;
  if (!origin || !key) return NextResponse.next();

  const target = apiTarget(request.nextUrl.pathname, request.nextUrl.search, origin);
  if (!target) return NextResponse.json({ message: "Not found" }, { status: 404 });
  const headers = new Headers(request.headers);
  // Don't leak the viewer's Cloudflare Access session (cookie / CF-Access-* / authorization) to the
  // API: it authenticates at the Access edge, and the API trusts only x-leadlens-key.
  for (const name of ["cookie", "authorization", "cf-access-jwt-assertion", "cf-access-authenticated-user-email"]) {
    headers.delete(name);
  }
  headers.set("x-leadlens-key", key);
  return NextResponse.rewrite(target, { request: { headers } });
}

export const config = { matcher: "/api/:path*" };
