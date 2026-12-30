"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useIsAdmin } from "@/components/portal/staff-context";

const TABS = [
  { label: "Today", href: "/portal/crm", adminOnly: false },
  { label: "Contacts", href: "/portal/crm/contacts", adminOnly: false },
  { label: "Companies", href: "/portal/crm/companies", adminOnly: false },
  { label: "Deals", href: "/portal/crm/deals", adminOnly: false },
  // Prospects' own numbers: platform admins only.
  { label: "Gut Checks", href: "/portal/crm/gut-checks", adminOnly: true },
  { label: "Agreements", href: "/portal/crm/agreements", adminOnly: false },
  { label: "Meetings", href: "/portal/crm/meetings", adminOnly: false },
  { label: "Tasks", href: "/portal/crm/tasks", adminOnly: false },
  { label: "Cases", href: "/portal/crm/cases", adminOnly: false },
  { label: "Campaigns", href: "/portal/crm/campaigns", adminOnly: false },
  { label: "Hours", href: "/portal/crm/hours", adminOnly: false },
  // Billing and what people cost: platform admins only.
  { label: "Profit", href: "/portal/crm/profit", adminOnly: true },
  { label: "Overview", href: "/portal/crm/overview", adminOnly: false },
  // Integration credentials (Twilio/CallRail) are admin-only.
  { label: "Settings", href: "/portal/crm/settings", adminOnly: true },
];

export function CrmTabs() {
  const isAdmin = useIsAdmin();
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/portal/crm" ? pathname === "/portal/crm" : pathname.startsWith(href);

  // On phones the tabs are one row that swipes. Bring the current one into view.
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const tab = row.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row.current && tab) {
      row.current.scrollLeft = tab.offsetLeft - (row.current.clientWidth - tab.offsetWidth) / 2;
    }
  }, [pathname]);

  return (
    <nav
      ref={row}
      aria-label="CRM"
      className="relative mt-6 flex gap-1 overflow-x-auto border-b border-line md:flex-wrap md:overflow-visible"
    >
      {TABS.filter((t) => isAdmin || !t.adminOnly).map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={isActive(t.href) ? "page" : undefined}
          className={`whitespace-nowrap border-b-2 md:-mb-px px-3.5 py-2.5 text-sm font-medium transition-colors ${
            isActive(t.href)
              ? "border-brand-700 text-ink"
              : "border-transparent text-muted hover:text-ink"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
