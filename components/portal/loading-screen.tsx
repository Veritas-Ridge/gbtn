"use client";

import { usePathname } from "next/navigation";
import { CrmTabs } from "@/components/portal/crm/crm-tabs";
import { PortalShell } from "@/components/portal/ui";

// The one loading screen for the portal and CRM. Every loading.tsx renders this,
// and it reads the address to pick its shape, so nested ones can't flash two
// different outlines on the way to the same page.

const RECORD = /^\/portal\/crm\/(contacts|companies|deals|campaigns|gut-checks|meetings)\/[^/]+/;

const Bar = ({ className }: { className: string }) => (
  <div className={`rounded-md bg-line motion-safe:animate-pulse ${className}`} />
);
const Card = ({ className }: { className: string }) => (
  <div className={`rounded-2xl border border-line bg-white p-5 ring-soft ${className}`}>
    <Bar className="h-4 w-24 max-w-full" />
    <Bar className="mt-4 h-7 w-32 max-w-full" />
  </div>
);

export function LoadingScreen() {
  const pathname = usePathname();
  const crm = pathname.startsWith("/portal/crm");
  const record = RECORD.test(pathname);

  return (
    <PortalShell wide={crm}>
      <p role="status" className="sr-only">
        Loading
      </p>
      <div aria-hidden="true" className="border-b border-line pb-6">
        <Bar className="h-8 w-48 max-w-full" />
        <Bar className="mt-3 h-4 w-72 max-w-full" />
      </div>
      {crm && !record ? <CrmTabs /> : null}
      <div aria-hidden="true" className="mt-8">
        {record ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <Card className="h-80" />
            <Card className="h-56" />
          </div>
        ) : crm ? (
          <div className="rounded-2xl border border-line bg-white px-5 ring-soft">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="flex items-center gap-6 border-b border-line py-5 last:border-0">
                <Bar className="h-4 w-40 max-w-[45%]" />
                <Bar className="h-4 flex-1" />
                <Bar className="hidden h-4 w-24 sm:block" />
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <Card key={i} className="h-32" />
              ))}
            </div>
            <Card className="mt-6 h-72" />
          </>
        )}
      </div>
    </PortalShell>
  );
}
