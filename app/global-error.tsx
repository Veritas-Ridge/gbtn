"use client";

import "./globals.css";
import { PageMessage, primaryAction } from "@/components/page-message";
import type { ErrorProps } from "@/components/error-screen";

// Only when the root layout itself fails, so it brings its own html and body.
export default function GlobalError({ error }: ErrorProps) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-paper-soft antialiased">
        <title>This page didn&apos;t load</title>
        <main role="alert">
          <PageMessage
            title="This page didn't load"
            body="Something went wrong on our side. Try again, and if it keeps happening, let us know."
            reference={error.digest}
          >
            <button type="button" onClick={() => window.location.reload()} className={primaryAction}>
              Try again
            </button>
          </PageMessage>
        </main>
      </body>
    </html>
  );
}
