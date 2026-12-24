// Request handling for the meta-publish Edge Function. See README.md.
import { db, publicUrl, uploadMedia } from "./db.ts";
import {
  type Config, ConfigError, currentToken, type Graph, graphClient, inspectToken, loadConfig,
  MetaError, pageClient, refreshToken, sha256,
} from "./meta.ts";
import {
  checkCaption, checkMedia, maxImageBytes, type MediaType, type Platform, shape, sniff,
} from "./validate.ts";

const PLATFORMS = ["instagram", "facebook"];
const MEDIA_TYPES = ["image", "carousel", "reel"];
const FIELDS = [
  "post_key", "platform", "media_type", "caption", "files", "media_urls", "dry_run",
  "confirm_not_live",
];
// Supabase drops a request that has not answered in 150 seconds, so waiting on
// Meta stops at 100 to leave room for the publish call itself.
const WAIT_MS = 100_000;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

interface Row {
  id: string;
  post_key: string;
  platform: Platform;
  media_type: MediaType;
  caption: string;
  media_urls: string[];
  status: "queued" | "publishing" | "published" | "failed";
  ig_container_id: string | null;
  platform_post_id: string | null;
  permalink: string | null;
  error: string | null;
  commit_started_at: string | null;
}

class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: object = {}) {
    super(message);
  }
}

const reply = (status: number, body: unknown) => Response.json(body, { status });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

export async function handler(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url);
    const route = `${req.method} /${url.pathname.split("/").filter(Boolean).pop() ?? ""}`;
    await authorize(req, route);
    switch (route) {
      case "POST /publish":
        return await publish(req);
      case "GET /status":
        return await status(url);
      case "GET /health":
        return await health();
      case "POST /refresh-token": {
        const result = await refreshToken();
        return reply(result.ok ? 200 : 502, result);
      }
      default:
        throw new HttpError(404, "Use POST /publish, GET /status?post_key=... or GET /health.");
    }
  } catch (e) {
    if (e instanceof HttpError) return reply(e.status, { ok: false, error: e.message, ...e.extra });
    if (e instanceof ConfigError) return reply(503, { ok: false, error: e.message });
    console.error(e);
    return reply(e instanceof MetaError ? 502 : 500, { ok: false, error: (e as Error).message });
  }
}

async function authorize(req: Request, route: string) {
  const secret = Deno.env.get("META_PUBLISH_SECRET")?.trim();
  if (!secret) throw new HttpError(503, "Missing Supabase secrets: META_PUBLISH_SECRET");
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  // Comparing hashes keeps the timing independent of how much of a guess is right.
  if (given && await sha256(given) === await sha256(secret)) return;
  if (given && route === "POST /refresh-token") {
    const [row] = await db.select("app_config", { key: "eq.cron_secret", select: "value" });
    if (row?.value && await sha256(given) === await sha256(row.value)) return;
  }
  throw new HttpError(401, "Unauthorized");
}

// ── GET /status ─────────────────────────────────────────────────────────────

async function status(url: URL) {
  const key = url.searchParams.get("post_key");
  if (!key) throw new HttpError(400, "post_key is required, for example /status?post_key=G53");
  const posts = await db.select("meta_posts", { post_key: `eq.${key}`, order: "platform" });
  return reply(200, { ok: true, post_key: key, posts });
}

// ── GET /health ─────────────────────────────────────────────────────────────

async function health() {
  const cfg = loadConfig();
  const token = await currentToken(cfg);
  const g = await graphClient(cfg, token);
  const problems: string[] = [];
  const attempt = async <T>(what: string, p: Promise<T>): Promise<T | null> => {
    try {
      return await p;
    } catch (e) {
      problems.push(`${what}: ${(e as Error).message}`);
      return null;
    }
  };
  const [info, ig, page, limit, checks] = await Promise.all([
    attempt("Token", inspectToken(cfg, token)),
    attempt("Instagram account", g.get(cfg.igUserId, { fields: "id,username" })),
    attempt("Facebook Page", g.get(cfg.pageId, { fields: "id,name,instagram_business_account" })),
    attempt("Publishing limit",
      g.get(`${cfg.igUserId}/content_publishing_limit`, { fields: "quota_usage,config" })),
    attempt("Token check log", db.select("meta_token_checks", { order: "checked_at.desc", limit: "1" })),
  ]);

  if (info && !info.valid) problems.push(`Token is not valid. ${info.error ?? ""}`.trim());
  if (info?.missing_scopes.length) {
    problems.push(`Token is missing permissions: ${info.missing_scopes.join(", ")}`);
  }
  if (page && page.instagram_business_account?.id !== cfg.igUserId) {
    problems.push("The Instagram account in META_IG_USER_ID is not linked to this Facebook Page.");
  }
  const last = checks?.[0] ?? null;
  if (last && !last.ok) problems.push(`Last token check failed: ${last.detail}`);
  if (last && Date.now() - Date.parse(last.checked_at) > 2 * 86_400_000) {
    problems.push("The daily token check has not run in over 2 days.");
  }

  const quota = limit?.data?.[0];
  const total = quota?.config?.quota_total;
  return reply(200, {
    ok: problems.length === 0,
    problems,
    token: info,
    last_token_check: last,
    instagram: ig && { id: ig.id, username: ig.username },
    facebook_page: page && { id: page.id, name: page.name },
    publishing_limit: quota && {
      used: quota.quota_usage,
      total: total ?? null,
      remaining: total == null ? null : total - quota.quota_usage,
      window_hours: (quota.config?.quota_duration ?? 86_400) / 3600,
    },
  });
}

// ── POST /publish ───────────────────────────────────────────────────────────

interface Input {
  post_key: string;
  platform: Platform;
  media_type: MediaType;
  caption: string;
  files: Uint8Array[];
  media_urls: string[];
  dry_run: boolean;
  confirm_not_live: boolean;
}

async function readInput(req: Request): Promise<Input> {
  const bad = (m: string) => new HttpError(400, m);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES * 1.4) {
    throw new HttpError(413, "Upload is over 50 MB. Host the video and send media_urls instead.");
  }
  // deno-lint-ignore no-explicit-any
  let raw: Record<string, any> = {};
  const files: Uint8Array[] = [];
  try {
    if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
      const form = await req.formData();
      for (const name of new Set(form.keys())) {
        if (name === "files") {
          for (const f of form.getAll(name)) {
            if (typeof f === "string") throw bad("files must be file uploads.");
            files.push(new Uint8Array(await f.arrayBuffer()));
          }
        } else if (name === "media_urls") raw[name] = form.getAll(name).map(String);
        else raw[name] = String(form.get(name));
      }
    } else {
      raw = await req.json();
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
        throw bad("Body must be a JSON object.");
      }
      if (raw.files !== undefined) {
        if (!Array.isArray(raw.files)) throw bad("files must be a list of { data_base64 }.");
        for (const f of raw.files) {
          if (typeof f?.data_base64 !== "string") throw bad("Each file needs data_base64.");
          const b64 = f.data_base64.replace(/^data:[^,]*,/, "");
          files.push(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
        }
      }
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw bad("Could not read the body. Send JSON or multipart/form-data.");
  }

  // Strict on purpose: a misspelled "dry_run" must not turn into a live post.
  const unknown = Object.keys(raw).filter((k) => !FIELDS.includes(k));
  if (unknown.length) throw bad(`Unknown field: ${unknown.join(", ")}. Allowed: ${FIELDS.join(", ")}`);
  const bool = (name: string) => {
    const v = raw[name];
    if (v === undefined || v === false || v === "false") return false;
    if (v === true || v === "true") return true;
    throw bad(`${name} must be true or false.`);
  };
  if (typeof raw.post_key !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(raw.post_key)) {
    throw bad("post_key is required: letters, numbers, _ or -, up to 64 characters.");
  }
  if (!PLATFORMS.includes(raw.platform)) throw bad("platform must be instagram or facebook.");
  if (!MEDIA_TYPES.includes(raw.media_type)) throw bad("media_type must be image, carousel or reel.");
  if (raw.caption !== undefined && typeof raw.caption !== "string") throw bad("caption must be text.");
  const urls = raw.media_urls ?? [];
  if (!Array.isArray(urls) || urls.some((u) => typeof u !== "string")) {
    throw bad("media_urls must be a list of URLs.");
  }
  if (files.length > 0 === urls.length > 0) throw bad("Send either files or media_urls, not both.");
  const count = files.length || urls.length;
  if (raw.media_type === "carousel" ? count < 2 || count > 10 : count !== 1) {
    throw bad(raw.media_type === "carousel"
      ? `A carousel needs 2 to 10 images; got ${count}.`
      : `A ${raw.media_type} post needs exactly 1 file; got ${count}.`);
  }
  return {
    post_key: raw.post_key,
    platform: raw.platform,
    media_type: raw.media_type,
    caption: (raw.caption ?? "").replace(/\r\n/g, "\n"),
    files,
    media_urls: urls,
    dry_run: bool("dry_run"),
    confirm_not_live: bool("confirm_not_live"),
  };
}

/** Read enough of a URL to judge it: all of an image, the start of a video. */
async function probeUrl(url: string, input: Input): Promise<{ bytes: Uint8Array; size: number }> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("Not a valid URL.");
  }
  // Meta fetches this from the public internet, so refuse anything that is not.
  if (
    u.protocol !== "https:" || u.username || u.port || /^[\d.]+$|^\[/.test(u.hostname) ||
    !u.hostname.includes(".") || /\.(internal|local|localhost)\.?$/.test(u.hostname)
  ) {
    throw new Error("Must be a public https URL.");
  }
  const video = input.media_type === "reel";
  const cap = video ? 256 * 1024 : maxImageBytes(input.platform) + 1;
  let res: Response;
  try {
    res = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new Error("Could not be downloaded.");
  }
  if (res.status !== 200 || !res.body) {
    await res.body?.cancel();
    throw new Error(
      res.status >= 300 && res.status < 400
        ? "Redirects. Send the direct link to the file."
        : `Could not be downloaded (HTTP ${res.status}).`,
    );
  }
  const chunks: Uint8Array[] = [];
  let read = 0;
  const reader = res.body.getReader();
  try {
    while (read < cap) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      read += value.length;
    }
  } catch {
    throw new Error("Download was cut off.");
  } finally {
    reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(read);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.length;
  }
  return { bytes, size: Math.max(read, Number(res.headers.get("content-length") ?? 0)) };
}

/** Validate everything. Touches neither Meta, Storage nor the database. */
async function inspect(input: Input) {
  const errors = checkCaption(input.caption);
  const warnings: string[] = [];
  const checked = await Promise.all((input.files.length ? input.files : input.media_urls).map(
    async (source, i) => {
      const label = `Item ${i + 1}`;
      try {
        const { bytes, size } = typeof source === "string"
          ? await probeUrl(source, input)
          : { bytes: source, size: source.length };
        const info = sniff(bytes);
        const r = checkMedia(info, size, input.platform, input.media_type);
        errors.push(...r.errors.map((e) => `${label}: ${e}`));
        warnings.push(...r.warnings.map((w) => `${label}: ${w}`));
        // Named by content, so sending the same file again gives the same URL.
        const path = typeof source === "string"
          ? null
          : `${input.post_key}/${(await sha256(source)).slice(0, 32)}.${info.ext ?? "bin"}`;
        return { source, info, size, path };
      } catch (e) {
        errors.push(`${label}: ${(e as Error).message}`);
        return null;
      }
    },
  ));
  const media = checked.filter((m) => m !== null);
  if (new Set(media.map((m) => shape(m.info))).size > 1 && input.media_type === "carousel") {
    warnings.push("Images are a mix of 4:5 and 1:1; Instagram crops them all to match the first.");
  }
  return { errors, warnings, media };
}

const published = (row: Row, extra: object = {}) =>
  reply(200, {
    ok: true,
    status: "published",
    post_key: row.post_key,
    platform: row.platform,
    platform_post_id: row.platform_post_id,
    permalink: row.permalink,
    ...(row.error && { note: row.error }),
    ...extra,
  });

async function publish(req: Request): Promise<Response> {
  const started = Date.now();
  const input = await readInput(req);
  const key = { post_key: `eq.${input.post_key}`, platform: `eq.${input.platform}` };

  const [existing] = await db.select("meta_posts", key) as Row[];
  if (existing?.status === "published") {
    return published(existing, { already_published: true, dry_run: input.dry_run });
  }

  const { errors, warnings, media } = await inspect(input);
  if (input.dry_run || errors.length) {
    return reply(errors.length ? 422 : 200, {
      ok: errors.length === 0,
      dry_run: input.dry_run,
      ...(errors.length && { error: "Validation failed. Nothing was posted." }),
      errors,
      warnings,
      media: media.map((m) => ({
        kind: m.info.kind, width: m.info.width, height: m.info.height, bytes: m.size,
      })),
    });
  }

  const cfg = loadConfig(); // fail before writing a row if secrets are missing
  const content = {
    media_type: input.media_type,
    caption: input.caption,
    media_urls: media.map((m) => m.path ? publicUrl(m.path) : m.source as string),
  };

  await db.insertIfNew("meta_posts", "post_key,platform", {
    post_key: input.post_key, platform: input.platform, ...content,
  });
  // Succeeds for exactly one caller at a time.
  const [row] = await db.rpc("meta_claim_post", {
    p_post_key: input.post_key, p_platform: input.platform,
  }) as Row[];
  if (!row) {
    const [current] = await db.select("meta_posts", key) as Row[];
    if (current?.status === "published") return published(current, { already_published: true });
    throw new HttpError(409, "This post is already being published. Check /status in a minute.");
  }

  const job = new Job(cfg, row, started + WAIT_MS);
  try {
    if (await job.settleEarlierAttempt(input.confirm_not_live)) {
      return published(job.row, { already_published: true });
    }
    // A half-finished Instagram attempt is resumed only if the content matches.
    const same = row.media_type === content.media_type && row.caption === content.caption &&
      JSON.stringify(row.media_urls) === JSON.stringify(content.media_urls);
    await job.save({
      ...content,
      error: null,
      commit_started_at: null,
      ...(!same && { ig_container_id: null }),
    });
    for (const m of media) {
      if (m.path && !job.row.ig_container_id) {
        await uploadMedia(m.path, m.source as Uint8Array, m.info.contentType!);
      }
    }
    const done = input.platform === "instagram" ? await job.instagram() : await job.facebook();
    if (done) return published(job.row, { warnings });
    await job.save({ locked_until: null });
    return reply(202, {
      ok: true,
      status: "publishing",
      post_key: row.post_key,
      platform: row.platform,
      message: "Meta is still processing the media. Send the same request again in a minute to finish.",
    });
  } catch (e) {
    return await job.fail(e as Error);
  }
}

/** One claimed row and the Meta calls that take it live. */
class Job {
  #graph?: Graph;
  #page?: Graph;

  constructor(readonly cfg: Config, public row: Row, readonly deadline: number) {}

  async save(patch: Partial<Row> & { locked_until?: string | null; published_at?: string }) {
    const [row] = await db.update("meta_posts", { id: `eq.${this.row.id}` }, patch);
    this.row = row;
  }

  async graph() {
    return this.#graph ??= await graphClient(this.cfg, await currentToken(this.cfg));
  }
  async page() {
    return this.#page ??= await pageClient(this.cfg, await this.graph());
  }

  /** Record that it is live first; the permalink is a separate, optional lookup. */
  async live(postId: string | null, permalink: string | null, note: string | null = null) {
    await this.save({
      status: "published",
      platform_post_id: postId,
      permalink,
      error: note,
      published_at: now(),
      locked_until: null,
    });
  }

  async addPermalink(lookup: () => Promise<string | undefined>) {
    try {
      const permalink = await lookup();
      if (permalink) await this.save({ permalink });
    } catch {
      await this.save({ error: "Live, but Meta did not return a permalink." });
    }
  }

  async fail(e: Error): Promise<Response> {
    const unconfirmed = this.row.commit_started_at !== null;
    if (!(e instanceof MetaError || e instanceof HttpError)) console.error(e);
    try {
      await this.save({ status: "failed", error: e.message, locked_until: null });
    } catch (dbError) {
      console.error(dbError); // the lock expires on its own
    }
    return reply(e instanceof HttpError ? e.status : 502, {
      ok: false,
      status: "failed",
      post_key: this.row.post_key,
      platform: this.row.platform,
      error: e.message,
      ...(unconfirmed && {
        unconfirmed: true,
        message: "Meta did not confirm either way, so this post may be live. Sending the same request again checks before posting.",
      }),
    });
  }

  /**
   * Run the one call that makes a post public. The marker is written first and
   * cleared only on a definite refusal, so a crash or timeout leaves evidence.
   */
  async commit<T>(call: () => Promise<T>): Promise<T> {
    await this.save({ commit_started_at: now() });
    try {
      return await call();
    } catch (e) {
      if (e instanceof MetaError && !e.ambiguous) await this.save({ commit_started_at: null });
      throw e;
    }
  }

  /** True when an earlier attempt turns out to have gone live after all. */
  async settleEarlierAttempt(confirmedNotLive: boolean): Promise<boolean> {
    const { commit_started_at: since, ig_container_id: container, platform } = this.row;
    if (!since) return false;
    const unknown = () =>
      new HttpError(409,
        `An earlier attempt may already be live on ${platform}. Look at the account. If it is not there, send the request again with "confirm_not_live": true.`);

    if (platform === "instagram") {
      const g = await this.graph();
      let state: { status_code?: string } | null = null;
      try {
        if (container) state = await this.containerStatus(container);
      } catch (e) {
        if (!confirmedNotLive) throw e;
        await this.save({ ig_container_id: null }); // Meta no longer has it
      }
      if (state?.status_code === "PUBLISHED") {
        const recent = await g.get(`${this.cfg.igUserId}/media`, {
          fields: "id,caption,permalink,timestamp", limit: "10",
        });
        const hit = this.match(recent.data, "caption", "timestamp", since);
        await this.live(hit?.id ?? null, hit?.permalink ?? null,
          hit ? null : "Meta confirms this is live, but its permalink could not be found.");
        return true;
      }
      if (state?.status_code === "IN_PROGRESS" && !confirmedNotLive) throw unknown();
      return false; // FINISHED, ERROR and EXPIRED all mean it was not published
    }

    const recent = await (await this.page()).get(`${this.cfg.pageId}/published_posts`, {
      fields: "id,message,permalink_url,created_time", limit: "25",
    });
    const hit = this.match(recent.data, "message", "created_time", since);
    if (hit) {
      await this.live(hit.id, hit.permalink_url ?? null);
      return true;
    }
    if (!confirmedNotLive) throw unknown();
    return false;
  }

  match(posts: Record<string, string>[] = [], text: string, time: string, since: string) {
    const clean = (s?: string) => (s ?? "").replace(/\s+/g, " ").trim();
    const want = clean(this.row.caption);
    if (!want) return undefined;
    return posts.find((p) =>
      clean(p[text]) === want && Date.parse(p[time]) >= Date.parse(since) - 60_000
    );
  }

  async containerStatus(id: string) {
    return await (await this.graph()).get(id, { fields: "status_code,status" });
  }

  /** True when ready, false when time ran out. Throws if Meta rejects the media. */
  async waitFor(id: string): Promise<boolean> {
    for (let delay = 2000;; delay = Math.min(delay * 1.5, 15_000)) {
      const s = await this.containerStatus(id);
      if (s.status_code === "FINISHED") return true;
      if (s.status_code === "ERROR" || s.status_code === "EXPIRED") {
        await this.save({ ig_container_id: null }); // a retry needs a new one
        throw new MetaError(`Meta could not use the media: ${s.status ?? s.status_code}. Sending it again starts fresh.`, false);
      }
      if (Date.now() + delay > this.deadline) return false;
      await sleep(delay);
    }
  }

  async instagram(): Promise<boolean> {
    const g = await this.graph();
    const ig = this.cfg.igUserId;
    const { media_type, media_urls, caption } = this.row;

    if (!this.row.ig_container_id) {
      let body: Record<string, unknown>;
      if (media_type === "carousel") {
        const children: string[] = await Promise.all(media_urls.map(async (image_url) =>
          (await g.post(`${ig}/media`, { image_url, is_carousel_item: true })).id
        ));
        const ready = await Promise.all(children.map((id) => this.waitFor(id)));
        if (ready.includes(false)) return false;
        body = { media_type: "CAROUSEL", children: children.join(","), caption };
      } else if (media_type === "reel") {
        body = { media_type: "REELS", video_url: media_urls[0], caption };
      } else {
        body = { image_url: media_urls[0], caption };
      }
      const { id } = await g.post(`${ig}/media`, body);
      await this.save({ ig_container_id: id });
    }

    const container = this.row.ig_container_id!;
    if (!await this.waitFor(container)) return false;
    const { id } = await this.commit(() => g.post(`${ig}/media_publish`, { creation_id: container }));
    await this.live(id, null);
    await this.addPermalink(async () => (await g.get(id, { fields: "permalink" })).permalink);
    return true;
  }

  async facebook(): Promise<boolean> {
    const page = await this.page();
    const { pageId } = this.cfg;
    const { media_type, media_urls, caption } = this.row;
    let postId: string;

    if (media_type === "image") {
      const r = await this.commit(() =>
        page.post(`${pageId}/photos`, { url: media_urls[0], message: caption })
      );
      postId = r.post_id ?? r.id;
    } else if (media_type === "carousel") {
      // Unpublished photos are invisible; only the /feed call makes a post.
      const photos = await Promise.all(media_urls.map((url) =>
        page.post(`${pageId}/photos`, { url, published: false })
      ));
      const r = await this.commit(() =>
        page.post(`${pageId}/feed`, {
          message: caption,
          attached_media: photos.map((p) => ({ media_fbid: p.id })),
        })
      );
      postId = r.id;
    } else {
      const r = await this.commit(() =>
        page.post(`${pageId}/videos`, { file_url: media_urls[0], description: caption }, 90_000)
      );
      postId = r.id;
    }

    await this.live(postId, null);
    await this.addPermalink(async () => {
      const { permalink_url: p } = await page.get(postId, { fields: "permalink_url" });
      return p?.startsWith("/") ? `https://www.facebook.com${p}` : p;
    });
    return true;
  }
}
