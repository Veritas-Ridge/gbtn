import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { AttributionTracker } from "@/components/attribution";
import { firmSchema } from "@/lib/seo";

// Public marketing chrome (header + footer). The portal and login pages live
// outside this group and render without it.
export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(firmSchema).replace(/</g, "\\u003c"),
        }}
      />
      <AttributionTracker />
      <SiteNav />
      <main className="overflow-x-clip">{children}</main>
      <SiteFooter />
    </>
  );
}
