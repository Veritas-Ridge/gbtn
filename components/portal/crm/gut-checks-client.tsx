"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { buildGutCheck, markGutCheckReviewed, setUpGutCheck } from "@/app/portal/crm/gut-checks/actions";
import { useAsk } from "@/components/portal/ask";
import { Button, ErrorText } from "./ui";

function useRun() {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, then?: () => void) =>
    start(async () => {
      setError("");
      try {
        const r = await fn();
        if (!r.ok) setError(r.error ?? "That didn't work.");
        else then?.();
      } catch {
        setError("That didn't reach the server. Try again.");
      }
    });
  return { pending, error, run };
}

export function SetUpButton({ submissionId, business, again }: { submissionId: string; business: string; again: boolean }) {
  const ask = useAsk();
  const router = useRouter();
  const { pending, error, run } = useRun();
  return (
    <div>
      <Button
        size="sm" variant="secondary" disabled={pending}
        onClick={async () => {
          if (!(await ask.confirm({ title: `Set up ${business}?`, body: "This makes their workspace and emails them a portal invite.", action: "Set up and invite" }))) return;
          run(async () => {
            const r = await setUpGutCheck(submissionId);
            if (r.ok && r.data) router.push(`/portal/crm/gut-checks/${r.data.id}`);
            return r;
          });
        }}
      >
        {pending ? "Setting up…" : again ? "Try again" : "Set up now"}
      </Button>
      {error ? <div className="mt-2"><ErrorText>{error}</ErrorText></div> : null}
    </div>
  );
}

export function ReviewButtons({ id, canBuild, built, reviewed }: { id: string; canBuild: boolean; built: boolean; reviewed: boolean }) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  const refresh = () => router.refresh();
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {canBuild ? (
          <Button variant="secondary" disabled={pending} onClick={() => run(() => buildGutCheck(id), refresh)}>
            {pending ? "Working…" : built ? "Build again" : "Build now"}
          </Button>
        ) : null}
        {built ? (
          <Button variant={reviewed ? "secondary" : "primary"} disabled={pending} onClick={() => run(() => markGutCheckReviewed(id, !reviewed), refresh)}>
            {reviewed ? "Mark as not reviewed" : "Mark as reviewed"}
          </Button>
        ) : null}
      </div>
      {error ? <div className="mt-2"><ErrorText>{error}</ErrorText></div> : null}
    </div>
  );
}
