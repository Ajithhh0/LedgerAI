import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends visitors with no session cookie to sign-in before the app loads. This is only a
 * shortcut: the backend checks the session on every request. There is deliberately no
 * reverse redirect, because an expired cookie would then loop between the two pages.
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has("budget_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
}

export const config = {
  matcher: [
    "/",
    "/accounts",
    "/activity",
    "/budget",
    "/import",
    "/savings",
    "/settings",
    "/spending",
    "/split",
  ],
};
