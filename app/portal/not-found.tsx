import Link from "next/link";
import { PageMessage, primaryAction } from "@/components/page-message";

export default function PortalNotFound() {
  return (
    <PageMessage title="We couldn't find that page" body="The link may be old. Pick a page from the menu, or start again.">
      <Link href="/portal" className={primaryAction}>
        Go to the portal home
      </Link>
    </PageMessage>
  );
}
