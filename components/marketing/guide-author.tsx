import Link from "next/link";
import { site } from "@/lib/site";

/** The line under a guide's intro: who wrote it and when it last changed. */
export function GuideByline({ updated }: { updated: string }) {
  return (
    <p className="mt-5 text-sm text-white/60">
      By{" "}
      <Link href="/about" className="font-semibold text-white/85 underline underline-offset-4 hover:text-white">
        {site.founder.name}
      </Link>{" "}
      · Updated{" "}
      <time dateTime={updated}>
        {new Date(`${updated}T12:00:00Z`).toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        })}
      </time>
    </p>
  );
}

/** Who wrote the guide and why he can, at the end of the page. */
export function GuideAuthor() {
  return (
    <div className="mt-10 border-t border-line pt-8">
      <h2 className="text-lg font-semibold text-ink">About the author</h2>
      <p className="mt-2 text-base leading-relaxed text-muted">{site.founder.bio}</p>
      <Link
        href="/about"
        className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:text-brand-600"
      >
        More about {site.founder.name}
      </Link>
    </div>
  );
}
