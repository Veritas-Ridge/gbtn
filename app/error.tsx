"use client";

import { ErrorScreen, type ErrorProps } from "@/components/error-screen";

export default function RootError(props: ErrorProps) {
  return (
    <main className="min-h-screen bg-paper-soft">
      <ErrorScreen {...props} homeHref="/" homeLabel="Go to the home page" />
    </main>
  );
}
