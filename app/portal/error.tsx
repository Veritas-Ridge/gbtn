"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { ErrorScreen, type ErrorProps } from "@/components/error-screen";

// Sits inside the portal layout, so the menu stays usable around the message.
export default function PortalError(props: ErrorProps) {
  const crm = usePathname().startsWith("/portal/crm");
  const query = useSearchParams().toString();

  // Next clears an error when the path changes, but switching client only
  // changes ?client=, which would leave the new client stuck on this message.
  const failedOn = useRef(query);
  const { reset } = props;
  useEffect(() => {
    if (failedOn.current === query) return;
    failedOn.current = query;
    reset();
  }, [query, reset]);

  return crm ? (
    <ErrorScreen {...props} homeHref="/portal/crm" homeLabel="Go to Today" />
  ) : (
    <ErrorScreen {...props} homeHref="/portal" homeLabel="Go to Overview" />
  );
}
