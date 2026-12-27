import "server-only";
import { monthStart, phoenixMonth, windowMonths, type HoursSnapshot } from "./snapshots";

// Clockify, read only: every call here is a GET. The key belongs to one person, so
// it must be a workspace owner's or admin's, or Clockify hides everyone else's time.

const API = "https://api.clockify.me/api/v1";
const PAGE = 1000;
const LANES = 4;
const TIMEOUT_MS = 20_000;

export class OperatingError extends Error {}

async function get<T>(key: string, path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, { headers: { "X-Api-Key": key }, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      if (attempt < 2) continue;
      throw new OperatingError("Clockify did not answer.");
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      continue;
    }
    if (res.status === 401) throw new OperatingError("Clockify refused the key. Make a new one and save it here.");
    if (res.status === 403) throw new OperatingError("That key can't see everyone's time. It has to be a Clockify workspace owner's or admin's.");
    if (!res.ok) throw new OperatingError(`Clockify answered with an error (${res.status}).`);
    return (await res.json()) as T;
  }
}

/** The workspace a key opens. With several, the person has to say which. */
export async function findWorkspace(key: string, wanted: string): Promise<{ id: string; name: string }> {
  const all = await get<{ id: string; name: string }[]>(key, "/workspaces");
  const hit = wanted ? all.find((w) => w.id === wanted) : all.length === 1 ? all[0] : null;
  if (hit) return { id: hit.id, name: hit.name };
  if (all.length === 0) throw new OperatingError("That key opens no Clockify workspace.");
  const list = all.map((w) => `${w.name} (${w.id})`).join(", ");
  throw new OperatingError(wanted ? `That key doesn't open that workspace. It opens: ${list}.` : `That key opens more than one workspace. Add the ID of the right one: ${list}.`);
}

type Entry = { billable: boolean; projectId: string | null; type?: string; timeInterval: { start: string; end: string | null } };

export async function pullClockify(key: string, workspaceId: string, now = Date.now()): Promise<HoursSnapshot> {
  const base = `/workspaces/${encodeURIComponent(workspaceId)}`;
  const months = windowMonths(now);
  const range = `start=${monthStart(months[0])}&end=${new Date(now).toISOString().slice(0, 19)}Z`;

  // People who have left still have hours, so every status counts.
  const users: { id: string }[] = [];
  for (let page = 1; ; page++) {
    const got = await get<{ id: string }[]>(key, `${base}/users?status=ALL&page-size=200&page=${page}`);
    users.push(...got);
    if (got.length < 200) break;
  }

  const by = new Map(months.map((ym) => [ym, { hours: 0, billable: 0, people: new Set<string>(), projects: new Set<string>() }]));
  let records = 0;
  const queue = [...users];
  const lane = async () => {
    for (let u = queue.shift(); u; u = queue.shift()) {
      for (let page = 1; ; page++) {
        const got = await get<Entry[]>(key, `${base}/user/${encodeURIComponent(u.id)}/time-entries?${range}&page-size=${PAGE}&page=${page}`);
        for (const e of got) {
          // A running timer has no end yet. Breaks and time off aren't work.
          if (!e.timeInterval.end || (e.type && e.type !== "REGULAR")) continue;
          const m = by.get(phoenixMonth(e.timeInterval.start));
          const hours = (Date.parse(e.timeInterval.end) - Date.parse(e.timeInterval.start)) / 3_600_000;
          if (!m || !(hours > 0)) continue;
          records++;
          m.hours += hours;
          if (e.billable) m.billable += hours;
          m.people.add(u.id);
          if (e.projectId) m.projects.add(e.projectId);
        }
        if (got.length < PAGE) break;
      }
    }
  };
  await Promise.all(Array.from({ length: LANES }, lane));

  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    kind: "hours",
    records,
    months: [...by].map(([ym, m]) => ({ ym, hours: round(m.hours), billable: round(m.billable), people: m.people.size, projects: m.projects.size })),
  };
}
