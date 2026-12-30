"use client";

import { Analytics } from "@vercel/analytics/next";

// A signing link's path segment is the capability itself (/sign/<token>), and a
// meeting link's is the way in (/meet/<code>), and the emailed CRM setup link
// makes a login (/connect/crm/confirm/<token>), so none may reach Vercel
// Analytics. beforeSend is a function prop, which can't
// cross from the server root layout into a client component — hence this
// wrapper. The Next adapter already reports the route as /sign/[token]; this
// redacts the URL too.
export function SiteAnalytics() {
  return (
    <Analytics
      beforeSend={(event) => ({
        ...event,
        url: event.url
          .replace(/\/sign\/[^/?#]+/, "/sign/[token]")
          .replace(/\/meet\/[^/?#]+/, "/meet/[code]")
          .replace(/\/connect\/crm\/confirm\/[^/?#]+/, "/connect/crm/confirm/[token]"),
      })}
    />
  );
}
