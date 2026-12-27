import type { Metadata } from "next";
import localFont from "next/font/local";
import { SiteAnalytics } from "@/components/analytics";
import "./globals.css";
import { site } from "@/lib/site";

// Font files live in app/fonts, not next/font/google: Google's CSS sometimes
// returns font links with no file extension, which crashes the build. Latin
// subset only; other scripts use the fallback fonts in globals.css.

// Oswald — condensed display for the wordmark, labels, and numerals.
const oswald = localFont({
  src: "./fonts/oswald-latin-variable.woff2",
  weight: "300 700",
  style: "normal",
  display: "swap",
  variable: "--font-oswald",
});

// Spectral — literary serif for headings and body.
const spectral = localFont({
  src: [
    { path: "./fonts/spectral-latin-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/spectral-latin-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/spectral-latin-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/spectral-latin-700.woff2", weight: "700", style: "normal" },
    { path: "./fonts/spectral-latin-400-italic.woff2", weight: "400", style: "italic" },
    { path: "./fonts/spectral-latin-500-italic.woff2", weight: "500", style: "italic" },
    { path: "./fonts/spectral-latin-600-italic.woff2", weight: "600", style: "italic" },
    { path: "./fonts/spectral-latin-700-italic.woff2", weight: "700", style: "italic" },
  ],
  display: "swap",
  adjustFontFallback: "Times New Roman",
  variable: "--font-spectral",
});

export const metadata: Metadata = {
  metadataBase: new URL(site.canonicalUrl),
  title: {
    default: `${site.name} · Fractional CFO, COO and Software`,
    template: `%s · ${site.name}`,
  },
  description:
    "Fractional CFO, COO and software for HVAC, plumbing, electrical and roofing companies doing $5M to $50M. Margin by job, crew and branch, 13 week cash forecasts and a weekly scorecard, led by Tyler Briggs, former President and CFO of a PE-backed HVAC company he scaled from $30M to $100M+.",
  keywords: [
    "fractional CFO",
    "fractional COO",
    "home services CFO",
    "fractional CFO for HVAC",
    "plumbing company CFO",
    "electrical contractor CFO",
    "roofing company CFO",
    "ServiceTitan financial reporting",
    "job costing",
    "home services private equity",
    "EBITDA growth",
    "Tyler Briggs",
  ],
  openGraph: {
    title: `${site.name} · Fractional CFO, COO and Software`,
    description:
      "Fractional CFO, COO and software for home service companies doing $5M to $50M. Led by the former President and CFO of a PE-backed HVAC company he scaled past $100M.",
    siteName: site.name,
    type: "website",
    images: ["/brand/social/og-card-1200x630.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: `${site.name} · Fractional CFO, COO and Software`,
    description:
      "Fractional CFO, COO and software for HVAC, plumbing, electrical and roofing companies. Know your margin by job, crew and branch.",
    images: ["/brand/social/og-card-1200x630.png"],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${oswald.variable} ${spectral.variable}`}>
      <body className="min-h-screen antialiased">
        {children}
        <SiteAnalytics />
      </body>
    </html>
  );
}
