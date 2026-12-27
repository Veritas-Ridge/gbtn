import type { Metadata } from "next";
import { Oswald, Spectral } from "next/font/google";
import { SiteAnalytics } from "@/components/analytics";
import "./globals.css";
import { site } from "@/lib/site";

// Oswald — condensed display for the wordmark, labels, and numerals.
const oswald = Oswald({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
  variable: "--font-oswald",
});

// Spectral — literary serif for headings and body.
const spectral = Spectral({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  display: "swap",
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
