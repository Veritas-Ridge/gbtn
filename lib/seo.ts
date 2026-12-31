import type { Metadata } from "next";
import { site } from "./site";

const OG_IMAGE = "/brand/social/og-card-1200x630.png";

/**
 * Metadata for one public marketing page: canonical URL plus share cards that
 * describe this page. Next replaces a parent's openGraph object wholesale
 * rather than merging it, so every field has to be restated here.
 */
export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  /** Site-relative path, e.g. "/services". */
  path: string;
}): Metadata {
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      url: path,
      siteName: site.name,
      type: "website",
      images: [OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [OG_IMAGE],
    },
  };
}

const ORG_ID = `${site.canonicalUrl}/#organization`;
const FOUNDER_ID = `${site.canonicalUrl}/#founder`;

/** schema.org description of the firm, its founder and the site. */
export const firmSchema = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "ProfessionalService",
      "@id": ORG_ID,
      name: site.name,
      alternateName: site.shortName,
      legalName: site.legalName,
      url: site.canonicalUrl,
      logo: `${site.canonicalUrl}/brand/favicon/icon-512.png`,
      image: `${site.canonicalUrl}${OG_IMAGE}`,
      description: site.tagline,
      telephone: "+1-480-407-8503",
      email: site.founder.email,
      address: { "@type": "PostalAddress", addressLocality: site.city, addressRegion: "AZ", addressCountry: "US" },
      areaServed: { "@type": "Country", name: "United States" },
      founder: { "@id": FOUNDER_ID },
      sameAs: [site.founder.youtube, site.profiles.instagram, site.profiles.podcast],
    },
    {
      "@type": "Person",
      "@id": FOUNDER_ID,
      name: site.founder.name,
      jobTitle: site.founder.title,
      url: `${site.canonicalUrl}/about`,
      worksFor: { "@id": ORG_ID },
      sameAs: [site.founder.linkedin],
    },
    {
      "@type": "WebSite",
      "@id": `${site.canonicalUrl}/#website`,
      name: site.name,
      url: site.canonicalUrl,
      publisher: { "@id": ORG_ID },
    },
  ],
};

/** schema.org description of one service page, tied back to the firm. */
export function serviceSchema({
  name,
  description,
  path,
  audience,
  serviceType = "Fractional CFO",
}: {
  name: string;
  description: string;
  path: string;
  audience: string;
  serviceType?: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name,
    description,
    serviceType,
    url: `${site.canonicalUrl}${path}`,
    provider: { "@id": ORG_ID },
    areaServed: { "@type": "Country", name: "United States" },
    audience: { "@type": "BusinessAudience", audienceType: audience },
  };
}

/** schema.org description of a guide, written by the founder and published by the firm. */
export function articleSchema({
  headline,
  description,
  path,
  published,
  modified,
}: {
  headline: string;
  description: string;
  path: string;
  /** ISO dates, e.g. "2026-12-24". */
  published: string;
  modified: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline,
    description,
    image: `${site.canonicalUrl}${OG_IMAGE}`,
    datePublished: published,
    dateModified: modified,
    mainEntityOfPage: `${site.canonicalUrl}${path}`,
    author: {
      "@type": "Person",
      "@id": FOUNDER_ID,
      name: site.founder.name,
      url: `${site.canonicalUrl}/about`,
    },
    publisher: { "@id": ORG_ID },
  };
}
