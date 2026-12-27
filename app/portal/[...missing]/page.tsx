import { notFound } from "next/navigation";

// Unknown portal addresses land here, so the message shows inside the portal
// with its menu and not on the public site.
export default function MissingPortalPage() {
  notFound();
}
