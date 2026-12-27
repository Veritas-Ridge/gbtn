import Link from "next/link";
import { PageMessage, primaryAction } from "@/components/page-message";

export default function CrmNotFound() {
  return (
    <PageMessage title="We couldn't find that record" body="It may have been deleted, or the link may be old.">
      <Link href="/portal/crm" className={primaryAction}>
        Go to Today
      </Link>
    </PageMessage>
  );
}
