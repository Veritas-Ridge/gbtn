"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { PageMessage, primaryAction, secondaryAction } from "@/components/page-message";

export type ErrorProps = { error: Error & { digest?: string }; reset: () => void };

export function ErrorScreen({ error, reset, homeHref, homeLabel }: ErrorProps & { homeHref: string; homeLabel: string }) {
  const router = useRouter();
  const [trying, startTransition] = useTransition();
  // reset() alone redraws the failed result. The refresh asks the server again.
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return (
    <div role="alert">
      <PageMessage
        title="This page didn't load"
        body="Something went wrong on our side. Try again, and if it keeps happening, let us know."
        reference={error.digest}
      >
        <button type="button" onClick={retry} aria-disabled={trying} className={primaryAction}>
          {trying ? "Trying again" : "Try again"}
        </button>
        {/* A full page load, so nothing from the failed page carries over. */}
        <a href={homeHref} className={secondaryAction}>
          {homeLabel}
        </a>
      </PageMessage>
    </div>
  );
}
