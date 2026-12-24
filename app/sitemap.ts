import type { MetadataRoute } from "next";
import { site } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [
    "",
    "/about",
    "/services",
    "/fractional-cfo-for-hvac",
    "/guides/hvac-business-valuation",
    "/guides/13-week-cash-flow-forecast",
    "/results",
    "/contact",
    "/metrics",
    "/gut-check",
    "/privacy",
    "/terms",
    "/sms",
  ];
  return routes.map((route) => ({
    url: `${site.canonicalUrl}${route}`,
    changeFrequency: "monthly" as const,
    priority: route === "" ? 1 : 0.8,
  }));
}
