import type { ReactNode } from "react";

// The calm, centred message behind every error and missing page.

const action =
  "font-label in-[.portal-ui]:font-sans inline-flex min-h-12 items-center justify-center rounded-md px-6 py-3 text-base font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-steel focus-visible:ring-offset-2";
export const primaryAction = `${action} bg-navy text-cream hover:brightness-110`;
export const secondaryAction = `${action} border border-stone bg-white text-ink hover:border-navy-2 hover:text-navy-2`;

export function PageMessage({
  title,
  body,
  reference,
  children,
}: {
  title: string;
  body: string;
  /** Matches the entry in the server logs. */
  reference?: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-xl flex-col items-center justify-center px-5 py-16 text-center">
      <h1 className="text-3xl font-bold tracking-tight text-ink">{title}</h1>
      <p className="mt-3 text-base text-muted">{body}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">{children}</div>
      {reference ? <p className="mt-8 text-sm text-muted">Reference for support: {reference}</p> : null}
    </div>
  );
}
