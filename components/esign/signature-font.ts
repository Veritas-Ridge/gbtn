import localFont from "next/font/local";

// The typed-signature face (addendum C23). The file is the server-side stamp's
// own TTF (lib/esign/fonts/great-vibes.ts) recompressed as woff2, with every
// glyph kept, so the browser preview can draw whatever the seal accepts. If one
// changes, regenerate the other. License: lib/esign/fonts/OFL.txt. Used by
// app/sign/layout.tsx (the --font-signature variable) and TypedSignaturePreview.
export const greatVibes = localFont({
  src: "../../app/fonts/great-vibes-full.woff2",
  weight: "400",
  style: "normal",
  display: "swap",
  variable: "--font-signature",
});
