"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { finishStartAction, recordStartFileAction, type StartState } from "@/app/portal/get-started/actions";
import { FILE_KINDS, MAX_FILE_BYTES, type FileKind } from "@/lib/gut-check-intake/model";
import { createClient } from "@/lib/supabase/client";

const BUCKET = "client-files";
const safeName = (n: string) => n.replace(/[^a-zA-Z0-9.\-_]+/g, "_").slice(-180);

function Result({ state }: { state: StartState }) {
  if (state.error) return <p role="alert" className="mt-3 text-sm text-loss">{state.error}</p>;
  return state.message ? <p role="status" className="mt-3 text-sm text-profit">{state.message}</p> : null;
}

/** One slot per kind of file, so the assessment knows what each one is. */
export function StartFiles({ clientId, uploads }: { clientId: string; uploads: { id: string; name: string; kind: string }[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const kind = useRef<FileKind>("pl");
  const [busy, setBusy] = useState<FileKind | null>(null);
  const [state, setState] = useState<StartState>({});

  async function upload(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    const k = kind.current;
    setBusy(k);
    setState({});
    const bucket = createClient().storage.from(BUCKET);
    let saved = 0;
    try {
      for (const file of files) {
        if (file.size > MAX_FILE_BYTES) {
          setState({ error: `${file.name} is over 25 MB. Try a smaller export.` });
          return;
        }
        const storagePath = `${clientId}/${crypto.randomUUID()}-${safeName(file.name)}`;
        const up = await bucket.upload(storagePath, file, { contentType: file.type || undefined, upsert: false });
        if (up.error) {
          setState({ error: `${file.name} didn't upload. Try again.` });
          return;
        }
        const res = await recordStartFileAction({ clientId, storagePath, fileName: file.name.slice(0, 255), byteSize: file.size, contentType: file.type || undefined, kind: k });
        if (!res.ok) {
          await bucket.remove([storagePath]);
          setState(res);
          return;
        }
        saved++;
      }
      setState({ ok: true, message: saved === 1 ? `${files[0].name} uploaded.` : `${saved} files uploaded.` });
    } catch {
      setState({ error: "That didn't reach us. Check your connection and try again." });
    } finally {
      setBusy(null);
      if (saved) router.refresh();
    }
  }

  return (
    <section aria-labelledby="start-files" className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <h2 id="start-files" className="text-sm font-semibold text-ink">3. Files</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">Skip the statements if QuickBooks is connected. The org chart helps either way.</p>
      <input
        ref={input} type="file" multiple hidden aria-hidden="true" tabIndex={-1}
        accept=".xlsx,.xls,.xlsm,.csv,.pdf,.doc,.docx,.png,.jpg,.jpeg,.heic"
        onChange={(e) => {
          const picked = e.target.files;
          void upload(picked).finally(() => {
            if (input.current) input.current.value = "";
          });
        }}
      />
      <ul className="mt-4 divide-y divide-line border-t border-line">
        {FILE_KINDS.map((k) => {
          const have = uploads.filter((u) => u.kind === k.label);
          return (
            <li key={k.key} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 text-sm">
                <p className="font-semibold text-ink">{k.label}</p>
                <p className="mt-0.5 text-muted">{k.hint}</p>
                {have.map((u) => <p key={u.id} className="mt-1 break-words text-profit">Uploaded: {u.name}</p>)}
              </div>
              <button
                type="button" className="btn btn-secondary shrink-0" disabled={busy !== null} aria-label={`Upload: ${k.label}`}
                onClick={() => {
                  kind.current = k.key;
                  input.current?.click();
                }}
              >
                {busy === k.key ? "Uploading…" : have.length ? "Add another" : "Upload"}
              </button>
            </li>
          );
        })}
      </ul>
      <Result state={state} />
    </section>
  );
}

export function StartFinish({ clientId, done, anything }: { clientId: string; done: boolean; anything: boolean }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<StartState>({});
  return (
    <section aria-labelledby="start-done" className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <h2 id="start-done" className="text-sm font-semibold text-ink">{done ? "We have it" : "4. That's everything?"}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        {done
          ? "Thank you. We're getting your numbers ready for the call. You can still add things until then."
          : "Tell us you're finished and we'll start on your numbers. You can still add things afterward."}
      </p>
      {done ? null : (
        <button
          type="button" className="btn btn-secondary mt-4" disabled={pending || !anything}
          onClick={() => start(async () => {
            try {
              setState(await finishStartAction(clientId));
            } catch {
              setState({ error: "That didn't reach us. Check your connection and try again." });
            }
          })}
        >
          {pending ? "Saving…" : "That's everything"}
        </button>
      )}
      {!done && !anything ? <p className="mt-2 text-xs text-caption">Connect or upload at least one thing first.</p> : null}
      <Result state={state} />
    </section>
  );
}
