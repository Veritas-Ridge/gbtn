import type { ReactNode } from "react";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { OrdersUploader } from "./uploader";
import { FeedStatus } from "./feed-status";

/** Shared chrome for every Ops report: header and import button. The tabs are in the frame. */
export function OpsShell({
  client,
  clientId,
  subtitle,
  children,
}: {
  client: string;
  clientId: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <PortalShell wide>
      <PortalHeader
        title="Ops Reports"
        subtitle={`${client} · ${subtitle}`}
        actions={<OrdersUploader clientId={clientId} />}
      />
      <FeedStatus clientId={clientId} />
      <div className="mt-6">{children}</div>
    </PortalShell>
  );
}
