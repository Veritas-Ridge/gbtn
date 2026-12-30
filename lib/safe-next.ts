// Where to send someone after they sign in. Pure.
//
// The address comes from a link, so it may only ever be a path on this site.
// "//evil.com", "/\evil.com" and "@evil.com" all look harmless and all leave it.

const HERE = "http://here.invalid";

export function safeNext(next: string | null | undefined, fallback = "/portal"): string {
  if (!next?.startsWith("/")) return fallback;
  try {
    const url = new URL(next, HERE);
    const path = `${url.pathname}${url.search}${url.hash}`;
    // Checked again after tidying: "/.//evil.com" stays here, then becomes "//evil.com".
    return url.origin === HERE && !path.startsWith("//") ? path : fallback;
  } catch {
    return fallback;
  }
}
