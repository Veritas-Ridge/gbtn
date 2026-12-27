import { getSession } from "@/lib/auth";
import { compareFeed, getFeed } from "@/lib/ops/feed";
import { FeedPanel } from "./feed-panel";

const STALE_MS = 36 * 3_600_000;

/**
 * The Razzle strip above every Ops report. Renders nothing for a client with no
 * feed. The page around it has already checked the ops capability.
 */
export async function FeedStatus({ clientId }: { clientId: string }) {
  const [session, feed] = await Promise.all([getSession(), getFeed(clientId)]);
  if (!session || !feed) return null;
  // Clients see it only once it is what they are reading.
  if (feed.mode !== "live" && !session.isAdmin) return null;

  const compare = session.isAdmin && feed.current_run ? await compareFeed(clientId) : null;
  const at = feed.last_success_at;
  return (
    <FeedPanel
      clientId={clientId}
      mode={feed.mode}
      refreshed={
        at
          ? new Date(at).toLocaleString("en-US", {
              timeZone: "America/Phoenix",
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })
          : null
      }
      stale={feed.mode === "live" && (!at || Date.now() - new Date(at).getTime() > STALE_MS)}
      hasRun={Boolean(feed.current_run)}
      lastError={feed.last_error}
      warnings={feed.warnings ?? []}
      isAdmin={session.isAdmin}
      compare={compare}
    />
  );
}
