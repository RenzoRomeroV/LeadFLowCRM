// Resolves the app's own public base URL from a request, for building
// absolute links (invite URLs, OAuth redirect URIs) that must be correct
// regardless of how the app is deployed (Vercel, a bare VPS, behind a
// reverse proxy).
//
// Resolution order:
//   1. NEXT_PUBLIC_SITE_URL, trailing slashes stripped — the explicit,
//      operator-set value. Always wins when present.
//   2. x-forwarded-host / x-forwarded-proto — set by most proxies
//      (Vercel, Cloudflare, nginx) and trustworthy in that setup.
//   3. The Host header + the request's own protocol — works on a bare
//      deployment with no proxy in front of it.
//   4. https://wacrm.tech — last-resort fallback (logged), so an
//      unconfigured fork fails loudly instead of linking into the void.
//
// Extracted from `api/account/invitations/route.ts` (originally
// private to that file) so `api/social/connect` and `api/social/callback`
// can build their Meta-facing redirect_uri the same way, instead of
// reading `NEXT_PUBLIC_SITE_URL` directly and breaking when it's unset.
function parseAllowedHosts(): readonly string[] | null {
  const raw = process.env.ALLOWED_INVITE_HOSTS?.trim();
  if (!raw) return null;
  const list = raw
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return list.length > 0 ? list : null;
}

function isHostAllowed(
  hostname: string,
  allowList: readonly string[] | null,
): boolean {
  if (!allowList) return true; // No allow-list → permissive (legacy behavior).
  return allowList.includes(hostname.toLowerCase());
}

export function getBaseUrl(request: Request): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");

  const allowList = parseAllowedHosts();
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost && isHostAllowed(forwardedHost, allowList)) {
    return `${forwardedProto || "https"}://${forwardedHost}`;
  }

  const host = request.headers.get("host")?.trim();
  if (host && isHostAllowed(host, allowList)) {
    // The protocol on `request.url` is whatever the framework saw —
    // reliable for bare deployments where no proxy is rewriting it.
    const reqProto = new URL(request.url).protocol.replace(":", "");
    return `${reqProto}://${host}`;
  }

  // We fall through here when EITHER no Host header was present at
  // all (essentially impossible from a real browser) OR an
  // ALLOWED_INVITE_HOSTS list was set and neither candidate matched
  // it. The warning is the operator's signal that someone is
  // probing the API with a spoofed Host header.
  if (allowList && (forwardedHost || host)) {
    console.warn(
      "[getBaseUrl] rejected non-allow-listed host:",
      { forwardedHost, host, allowList },
    );
  } else {
    console.warn(
      "[getBaseUrl] could not derive base URL from request; falling back to marketing domain",
    );
  }
  return "https://wacrm.tech";
}
