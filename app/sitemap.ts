import type { MetadataRoute } from "next";
import { site } from "@/lib/site";

// When each page's content last changed. Change a date only when the words on
// that page change: search engines stop trusting dates that move on their own.
const pages: Record<string, string> = {
  "": "2026-12-31",
  "/about": "2026-12-31",
  "/services": "2026-12-31",
  "/fractional-cfo": "2026-12-31",
  "/fractional-coo": "2026-12-31",
  "/fractional-cfo-for-hvac": "2026-12-26",
  "/guides/hvac-business-valuation": "2026-12-24",
  "/guides/13-week-cash-flow-forecast": "2026-12-24",
  "/results": "2026-12-31",
  "/contact": "2026-12-26",
  "/metrics": "2026-12-26",
  "/gut-check": "2026-12-30",
  "/privacy": "2026-12-30",
  "/terms": "2026-08-26",
  "/sms": "2026-08-26",
};

export default function sitemap(): MetadataRoute.Sitemap {
  return Object.entries(pages).map(([route, lastModified]) => ({
    url: `${site.canonicalUrl}${route}`,
    lastModified,
    changeFrequency: "monthly" as const,
    priority: route === "" ? 1 : 0.8,
  }));
}
