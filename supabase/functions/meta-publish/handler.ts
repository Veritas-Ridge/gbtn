// Request handling for the meta-publish Edge Function. See README.md.
import { db, publicUrl, uploadMedia } from "./db.ts";
import {
  type Config, ConfigError, currentToken, type Graph, graphClient, inspectToken, loadConfig,
  MetaError, pageClient, refreshToken, sha256,
} from "./meta.ts";
import {
  checkCaption, checkMedia, hasVideoIndex, maxImageBytes, type MediaType, type Platform, readMoov,
  shape, sniff,
} from "./validate.ts";

const PLATFORMS = ["instagram", "facebook"];
const MEDIA_TYPES = ["image", "carousel", "reel", "story"];
const FIELDS = [
  "post_key", "platform", "media_type", "caption", "files", "media_urls", "dry_run",
  "confirm_not_live", "is_ai_generated",
];
// Supabase drops a request that has not answered in 150 seconds, so waiting on
// Meta stops at 100 to leave room for the publish call itself.
const WAIT_MS = 100_000;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

const STORY_SUFFIX = "-story";
const DAY_MS = 86_400_000;
// Instagram counts stories and feed posts together. Leave this many for the feed.
const IG_QUOTA_HEADROOM = 10;
// Stop before Meta stops us, at this share of its own usage figure.
const MAX_USAGE_PERCENT = 95;
const RETRIES = 3;

/** Waiting, in one place so tests do not have to. */
export const clock = { sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) };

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
  published_at: string | null;
  // From migration 0050. Only story code may read or write these two.
  is_ai_generated?: boolean;
  fb_media_id?: string | null;
}

class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: object = {}) {
    super(message);
  }
}

const reply = (status: number, body: unknown) => Response.json(body, { status });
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
  const rows = (k: string) =>
    db.select("meta_posts", { post_key: `eq.${k}`, order: "platform" }) as Promise<Row[]>;
  const posts = (await rows(key)).map(withExpiry);
  if (key.endsWith(STORY_SUFFIX)) return reply(200, { ok: true, post_key: key, posts });
  const stories = (await rows(key + STORY_SUFFIX)).map(withExpiry);
  return reply(200, { ok: true, post_key: key, posts, stories });
}

/** A story comes down 24 hours after it goes up. Other posts pass through untouched. */
function withExpiry(row: Row) {
  if (row.media_type !== "story") return row;
  const ends = row.published_at ? Date.parse(row.published_at) + DAY_MS : null;
  return {
    ...row,
    expires_at: ends && new Date(ends).toISOString(),
    expired: ends !== null && Date.now() >= ends,
  };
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
  is_ai_generated: boolean | undefined; // undefined = the caller did not say
  warnings: string[];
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
  const sticker = unknown.find((k) => /sticker|link|poll|location/i.test(k));
  if (sticker) {
    throw bad(`${sticker} is not supported: Meta's API cannot add link, poll or location stickers. Put the call to action in the image or video, or post that frame from the app.`);
  }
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
  if (!MEDIA_TYPES.includes(raw.media_type)) throw bad("media_type must be image, carousel, reel or story.");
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
  const story = raw.media_type === "story";
  const warnings: string[] = [];
  if (story) {
    if (!raw.post_key.endsWith(STORY_SUFFIX) || raw.post_key === STORY_SUFFIX) {
      throw bad(`A story's post_key is the feed post's key plus ${STORY_SUFFIX}, like G60${STORY_SUFFIX}.`);
    }
    if (files.some((f) => f.length > MAX_UPLOAD_BYTES)) {
      throw new HttpError(413, "Upload is over 50 MB. Host the video and send media_urls instead.");
    }
    if (raw.caption) {
      warnings.push("Stories have no caption, so the caption was left out. Put the words in the image or video.");
    }
  }
  const ai = raw.is_ai_generated === undefined ? undefined : bool("is_ai_generated");
  if (ai && !story) {
    throw bad("is_ai_generated only works for stories so far. Turn on the AI label for this post in the app.");
  }
  return {
    post_key: raw.post_key,
    platform: raw.platform,
    media_type: raw.media_type,
    caption: story ? "" : (raw.caption ?? "").replace(/\r\n/g, "\n"),
    files,
    media_urls: urls,
    dry_run: bool("dry_run"),
    confirm_not_live: bool("confirm_not_live"),
    is_ai_generated: ai,
    warnings,
  };
}

const join = (chunks: Uint8Array[], length: number) => {
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
};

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
  const story = input.media_type === "story";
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
  let nextLook = 64 * 1024;
  const reader = res.body.getReader();
  try {
    while (read < cap) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      read += value.length;
      // A story can be either kind. Once it proves to be a video, its index is enough.
      if (story && read >= nextLook) {
        const soFar = join(chunks, read);
        if (sniff(soFar).kind === "video" && hasVideoIndex(soFar)) break;
        nextLook = read * 2;
      }
    }
  } catch {
    throw new Error("Download was cut off.");
  } finally {
    reader.cancel().catch(() => {});
  }
  const bytes = join(chunks, read);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (story && !declared && sniff(bytes).kind === "video") {
    throw new Error("The host does not report the video's size, so it cannot be checked.");
  }
  return { bytes, size: Math.max(read, declared) };
}

/** Validate everything. Touches neither Meta, Storage nor the database. */
async function inspect(input: Input) {
  const errors = checkCaption(input.caption);
  const warnings: string[] = [...input.warnings];
  const checked = await Promise.all((input.files.length ? input.files : input.media_urls).map(
    async (source, i) => {
      const label = `Item ${i + 1}`;
      try {
        const { bytes, size } = typeof source === "string"
          ? await probeUrl(source, input)
          : { bytes: source, size: source.length };
        const info = sniff(bytes);
        if (input.media_type === "story" && info.kind === "video") Object.assign(info, readMoov(bytes));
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
    ...(row.media_type === "story" && {
      is_ai_generated: row.is_ai_generated,
      expires_at: (withExpiry(row) as { expires_at?: string }).expires_at,
    }),
    ...extra,
  });

async function publish(req: Request): Promise<Response> {
  const started = Date.now();
  const input = await readInput(req);
  const key = { post_key: `eq.${input.post_key}`, platform: `eq.${input.platform}` };

  const story = input.media_type === "story";
  const [existing] = await db.select("meta_posts", key) as Row[];
  // A key belongs to a story or to a feed post for good, never to both.
  if (existing && (existing.media_type === "story") !== story) {
    throw new HttpError(400,
      `post_key ${input.post_key} already belongs to a ${existing.media_type} on ${input.platform}. Use a different key.`);
  }
  if (existing?.status === "published") {
    return published(existing, { already_published: true, dry_run: input.dry_run });
  }

  const { errors, warnings, media } = await inspect(input);
  // A retry that does not mention the AI label keeps the first answer.
  const ai = input.is_ai_generated ?? existing?.is_ai_generated ?? false;
  if (story && ai && input.platform === "facebook" && media[0]?.info.kind === "jpeg") {
    warnings.push("Facebook's photo story API has no AI label setting, so the label will not be added.");
  }
  if (input.dry_run || errors.length) {
    return reply(errors.length ? 422 : 200, {
      ok: errors.length === 0,
      dry_run: input.dry_run,
      ...(errors.length && { error: "Validation failed. Nothing was posted." }),
      errors,
      warnings,
      media: media.map((m) => ({
        kind: m.info.kind, width: m.info.width, height: m.info.height, bytes: m.size,
        ...(m.info.video && { seconds: m.info.video.seconds, fps: m.info.video.fps }),
      })),
      ...(story && {
        post_key: input.post_key,
        platform: input.platform,
        media_type: "story",
        is_ai_generated: ai,
        endpoint: media[0] ? storyEndpoint(input.platform, media[0].info.kind === "video") : null,
      }),
    });
  }

  const cfg = loadConfig(); // fail before writing a row if secrets are missing
  const content = {
    media_type: input.media_type,
    caption: input.caption,
    media_urls: media.map((m) => m.path ? publicUrl(m.path) : m.source as string),
    ...(story && { is_ai_generated: ai }),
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
      JSON.stringify(row.media_urls) === JSON.stringify(content.media_urls) &&
      (!story || row.is_ai_generated === ai);
    await job.save({
      ...content,
      error: null,
      commit_started_at: null,
      ...(!same && { ig_container_id: null }),
      ...(!same && story && { fb_media_id: null }),
    });
    for (const m of media) {
      if (m.path && !job.row.ig_container_id && !job.row.fb_media_id) {
        await uploadMedia(m.path, m.source as Uint8Array, m.info.contentType!);
      }
    }
    const done = story
      ? await job.story(media[0].info.kind === "video")
      : input.platform === "instagram" ? await job.instagram() : await job.facebook();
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

/** The call that would make a story live, for the dry run to show. */
const storyEndpoint = (platform: Platform, video: boolean) =>
  platform === "instagram"
    ? "POST /{ig-user-id}/media_publish"
    : `POST /{page-id}/${video ? "video" : "photo"}_stories`;

/** One claimed row and the Meta calls that take it live. */
class Job {
  #graph?: Graph;
  #page?: Graph;

  constructor(readonly cfg: Config, public row: Row, readonly deadline: number) {}

  get isStory() {
    return this.row.media_type === "story";
  }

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
    // Other post types keep answering 502 here, as they always have.
    const wait = this.isStory && e instanceof MetaError ? e.retryAfter : null;
    return reply(wait !== null ? 429 : e instanceof HttpError ? e.status : 502, {
      ok: false,
      status: "failed",
      ...(wait !== null && { retry_after: wait }),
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
      // A rate limit is a clear no, even when Meta also calls it temporary.
      const refused = e instanceof MetaError &&
        (!e.ambiguous || (this.isStory && e.retryAfter !== null));
      if (refused) await this.save({ commit_started_at: null });
      throw e;
    }
  }

  /** True when an earlier attempt turns out to have gone live after all. */
  async settleEarlierAttempt(confirmedNotLive: boolean): Promise<boolean> {
    const { commit_started_at: since, ig_container_id: container, platform } = this.row;
    if (!since) return false;
    if (this.isStory) return await this.settleEarlierStory(since, confirmedNotLive);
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
      await clock.sleep(delay);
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

  // ── Stories ───────────────────────────────────────────────────────────────

  /**
   * Repeat a call that failed in passing, up to 3 times. Never wrap the call
   * that publishes: a repeat there could post twice.
   */
  async retry<T>(call: () => Promise<T>): Promise<T> {
    for (let n = 0;; n++) {
      try {
        return await call();
      } catch (e) {
        const passing = e instanceof MetaError && e.ambiguous && e.retryAfter === null;
        const wait = 1000 * 2 ** n + Math.random() * 500;
        if (!passing || n >= RETRIES || Date.now() + wait > this.deadline) throw e;
        await clock.sleep(wait);
      }
    }
  }

  /** Stop while there is still room, rather than running into Meta's limit. */
  checkUsage(g: Graph) {
    const u = g.usage();
    if (!u) return;
    if (u.percent >= 80) console.log(`Meta usage is at ${u.percent}%`);
    if (u.retryAfter > 0 || u.percent >= MAX_USAGE_PERCENT) {
      throw new MetaError(
        `Meta usage is at ${u.percent}% of its limit. Send the same request again later.`,
        false,
        u.retryAfter || 15 * 60,
      );
    }
  }

  /** True when live, false when Meta needs more time. */
  async story(video: boolean): Promise<boolean> {
    return this.row.platform === "instagram"
      ? await this.instagramStory(video)
      : await this.facebookStory(video);
  }

  async instagramStory(video: boolean): Promise<boolean> {
    const g = await this.graph();
    const ig = this.cfg.igUserId;

    const quota = (await this.retry(() =>
      g.get(`${ig}/content_publishing_limit`, { fields: "quota_usage,config" })
    )).data?.[0];
    const total = quota?.config?.quota_total ?? 100;
    const left = total - (quota?.quota_usage ?? 0);
    if (left <= IG_QUOTA_HEADROOM) {
      throw new MetaError(
        `Instagram has ${left} of ${total} posts left in this 24 hours, and ${IG_QUOTA_HEADROOM} are kept for the feed.`,
        false,
        3600,
      );
    }
    this.checkUsage(g);

    if (!this.row.ig_container_id) {
      const { id } = await this.retry(() =>
        g.post(`${ig}/media`, {
          media_type: "STORIES",
          [video ? "video_url" : "image_url"]: this.row.media_urls[0],
          ...(this.row.is_ai_generated && { is_ai_generated: true }),
        })
      );
      await this.save({ ig_container_id: id });
    }

    const container = this.row.ig_container_id!;
    if (!await this.storyContainerReady(container)) return false;
    const { id } = await this.commit(() => g.post(`${ig}/media_publish`, { creation_id: container }));
    await this.live(id, null);
    await this.addPermalink(async () =>
      (await g.get(id, { fields: "permalink" })).permalink ??
        (await this.liveStories()).find((s) => s.id === id)?.url
    );
    return true;
  }

  /** Like waitFor, but patient: Meta asks for about one check a minute. */
  async storyContainerReady(id: string): Promise<boolean> {
    for (const wait of [3, 7, 15, 30, 60, 60]) {
      const s = await this.retry(() => this.containerStatus(id));
      if (s.status_code === "FINISHED") return true;
      if (s.status_code !== "IN_PROGRESS") {
        // No publish call is outstanding here, so starting over cannot double post.
        await this.save({ ig_container_id: null });
        throw new MetaError(`Meta could not use the media: ${s.status ?? s.status_code}. Sending it again starts fresh.`, false);
      }
      if (Date.now() + wait * 1000 > this.deadline) return false;
      await clock.sleep(wait * 1000);
    }
    return false;
  }

  async facebookStory(video: boolean): Promise<boolean> {
    const page = await this.page();
    const { pageId } = this.cfg;
    const [url] = this.row.media_urls;

    if (!this.row.fb_media_id) {
      let id: string;
      if (video) {
        id = await this.retry(async () => {
          const up = await page.post(`${pageId}/video_stories`, { upload_phase: "start" });
          await page.uploadFromUrl(up.upload_url, url);
          return up.video_id;
        });
      } else {
        id = (await this.retry(() => page.post(`${pageId}/photos`, { url, published: false }))).id;
      }
      await this.save({ fb_media_id: id });
    }
    const media = this.row.fb_media_id!;
    if (video && !await this.storyVideoReady(media)) return false;
    this.checkUsage(page);

    let done: { success?: boolean; post_id?: string | number };
    try {
      done = await this.commit(async () => {
        const r = video
          ? await page.post(`${pageId}/video_stories`, {
            upload_phase: "finish",
            video_id: media,
            ...(this.row.is_ai_generated && { is_ai_generated: true }),
          })
          : await page.post(`${pageId}/photo_stories`, { photo_id: media });
        if (r?.success !== true && !r?.post_id) {
          throw new MetaError("Meta did not say whether the story was published.", true);
        }
        return r;
      });
    } catch (e) {
      // Meta turned this upload down, so the next try needs a new one.
      if (e instanceof MetaError && !e.ambiguous && e.retryAfter === null) {
        await this.save({ fb_media_id: null });
      }
      throw e;
    }
    await this.live(done.post_id == null ? null : String(done.post_id), null);
    await this.addPermalink(async () => {
      const hit = (await this.liveStories()).find((s) => s.media === media);
      if (hit && !this.row.platform_post_id) await this.save({ platform_post_id: hit.id });
      return hit?.url;
    });
    return true;
  }

  /** The upload has landed. Meta may only process it after the publish call. */
  async storyVideoReady(id: string): Promise<boolean> {
    const page = await this.page();
    for (const wait of [3, 7, 15, 30, 60, 60]) {
      const { status: s } = await this.retry(() => page.get(id, { fields: "status" }));
      const bad = [s?.uploading_phase, s?.processing_phase].find((p) => p?.status === "error");
      if (bad || s?.video_status === "error" || s?.video_status === "expired") {
        await this.save({ fb_media_id: null });
        throw new MetaError(`Meta could not use the video: ${bad?.error?.message ?? s?.video_status ?? "error"}. Sending it again starts fresh.`, false);
      }
      if (s?.uploading_phase?.status === "complete" || s?.video_status === "ready") return true;
      if (Date.now() + wait * 1000 > this.deadline) return false;
      await clock.sleep(wait * 1000);
    }
    return false;
  }

  /** Stories on the account now, in one shape. `media` is Facebook only. */
  async liveStories(): Promise<{ id: string; media?: string; url?: string; at: number }[]> {
    if (this.row.platform === "instagram") {
      const { data } = await (await this.graph()).get(`${this.cfg.igUserId}/stories`, {
        fields: "id,permalink,timestamp",
      });
      return (data ?? []).map((s: Record<string, string>) => ({
        id: s.id, url: s.permalink, at: Date.parse(s.timestamp),
      }));
    }
    const { data } = await (await this.page()).get(`${this.cfg.pageId}/stories`, {
      fields: "post_id,media_id,url,creation_time,status",
    });
    return (data ?? []).map((s: Record<string, string>) => ({
      id: String(s.post_id), media: String(s.media_id), url: s.url, at: Number(s.creation_time) * 1000,
    }));
  }

  /**
   * An earlier publish call never got a clear answer. Return true when it did
   * go live and false when it is safe to publish. Otherwise ask for a person to
   * look. Stories have no caption, so Facebook is matched by the uploaded media.
   */
  async settleEarlierStory(since: string, confirmedNotLive: boolean): Promise<boolean> {
    const { platform, ig_container_id: container, fb_media_id: media } = this.row;
    const unknown = () =>
      new HttpError(409,
        `An earlier attempt may already be live on ${platform}. Look at the account's stories. If it is not there, send the request again with "confirm_not_live": true.`);

    if (platform === "facebook") {
      const hit = media && (await this.liveStories()).find((s) => s.media === media);
      if (hit) {
        await this.live(hit.id, hit.url ?? null);
        return true;
      }
      if (media) {
        const video = /\.mp4$/i.test(new URL(this.row.media_urls[0]).pathname);
        const s = video && (await (await this.page()).get(media, { fields: "status" })).status;
        if (s && s.publishing_phase?.publish_status === "published") {
          await this.live(null, null, "Meta confirms this is live, but its link could not be found.");
          return true;
        }
      }
      if (!confirmedNotLive) throw unknown();
      // Meta refuses media that was ever published, so upload it again.
      await this.save({ fb_media_id: null });
      return false;
    }

    let state: { status_code?: string } | null = null;
    try {
      if (container) state = await this.containerStatus(container);
    } catch (e) {
      if (!confirmedNotLive) throw e;
    }
    // Only a story that appeared after the attempt began can be this one.
    const recent = (await this.liveStories()).filter((s) => s.at >= Date.parse(since) - 60_000);
    if (state?.status_code === "PUBLISHED") {
      const hit = recent.length === 1 ? recent[0] : null;
      await this.live(hit?.id ?? null, hit?.url ?? null,
        hit ? null : "Meta confirms this is live, but its permalink could not be found.");
      return true;
    }
    const settled = ["FINISHED", "ERROR", "EXPIRED"].includes(state?.status_code ?? "");
    if (!confirmedNotLive && (!settled || recent.length)) throw unknown();
    // Meta publishes a container once at most, so a finished one is safe to reuse.
    if (state?.status_code !== "FINISHED") await this.save({ ig_container_id: null });
    return false;
  }
}
