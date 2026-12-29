// A pretend Supabase and Meta for the tests. Every fetch lands here, so no test
// can reach the real project, Instagram or Facebook. An address nobody expects
// fails the test.
import { clock, handler } from "../handler.ts";

export const SECRET = "test-secret";
const ENV = {
  SUPABASE_URL: "https://db.test.example",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
  META_PUBLISH_SECRET: SECRET,
  META_APP_ID: "app",
  META_APP_SECRET: "app-secret",
  META_LONG_LIVED_TOKEN: "user-token",
  META_IG_USER_ID: "IG",
  META_PAGE_ID: "PAGE",
};
for (const [k, v] of Object.entries(ENV)) Deno.env.set(k, v);

// deno-lint-ignore no-explicit-any
type Any = any;
type Answer = Response | Any;
interface Call {
  method: string;
  path: string;
  body: Any;
  headers: Headers;
}

const json = (body: unknown, status = 200, headers = {}) => Response.json(body, { status, headers });
export const metaError = (code: number, status = 400, extra = {}, headers = {}) =>
  json({ error: { message: `error ${code}`, code, ...extra } }, status, headers);

export class Fake {
  rows: Any[] = [];
  uploads: string[] = [];
  meta: Call[] = [];
  dbWrites: string[] = [];
  sleeps: number[] = [];
  hosted = new Map<string, Uint8Array>();
  hideLength = false;
  /** Answers checked before the defaults. Return undefined to pass. */
  on: (c: Call, nth: number) => Answer | Promise<Answer> = () => undefined;
  igContainers = new Map<string, string>(); // id -> status_code
  live: Any[] = []; // stories on the account
  quota = { quota_usage: 5, config: { quota_total: 100, quota_duration: 86400 } };
  #n = 0;

  constructor() {
    globalThis.fetch = (i, init) => this.fetch(new Request(i as string, init));
    clock.sleep = (ms) => {
      this.sleeps.push(ms);
      return Promise.resolve();
    };
  }

  calls = (method: string, path: string) =>
    this.meta.filter((c) => c.method === method && c.path === path);
  row = (key: string, platform: string) =>
    this.rows.find((r) => r.post_key === key && r.platform === platform);

  async fetch(req: Request): Promise<Response> {
    const u = new URL(req.url);
    if (u.host === "db.test.example") return await this.supabase(req, u);
    if (u.host === "graph.facebook.com" || u.host === "rupload.facebook.com") {
      const text = await req.text();
      const c: Call = {
        method: req.method,
        path: u.host === "rupload.facebook.com" ? "rupload" + u.pathname : u.pathname.replace(/^\/v[\d.]+\//, ""),
        body: text ? JSON.parse(text) : Object.fromEntries(u.searchParams),
        headers: req.headers,
      };
      this.meta.push(c);
      const special = await this.on(c, this.calls(c.method, c.path).length);
      if (special instanceof Response) return special;
      return json(special ?? this.graph(c));
    }
    const file = this.hosted.get(req.url);
    if (file) {
      return new Response(new Blob([file as BlobPart]).stream(), {
        headers: this.hideLength ? {} : { "content-length": String(file.length) },
      });
    }
    throw new Error(`Test reached an unexpected address: ${req.method} ${req.url}`);
  }

  graph(c: Call): Any {
    const at = `${c.method} ${c.path}`;
    const id = () => String(1000 + ++this.#n);
    const publish = (media: string) => {
      const post = id();
      this.live.push({
        id: post, post_id: post, media_id: media, url: `https://fb.example/${post}`,
        permalink: `https://ig.example/${post}`, timestamp: new Date().toISOString(),
        creation_time: Math.floor(Date.now() / 1000), status: "PUBLISHED",
      });
      return post;
    };
    switch (at) {
      case "GET PAGE":
        return { access_token: "page-token" };
      case "GET IG/content_publishing_limit":
        return { data: [this.quota] };
      case "GET IG/stories":
      case "GET PAGE/stories":
        return { data: this.live };
      case "GET IG/media":
      case "GET PAGE/published_posts":
        return { data: [] };
      case "POST IG/media": {
        const c = id();
        this.igContainers.set(c, "FINISHED");
        return { id: c };
      }
      case "POST IG/media_publish":
        this.igContainers.set(c.body.creation_id, "PUBLISHED");
        return { id: publish(c.body.creation_id) };
      case "POST PAGE/photos":
        return { id: id(), post_id: "PAGE_1" };
      case "POST PAGE/feed":
      case "POST PAGE/videos":
        return { id: id() };
      case "POST PAGE/photo_stories":
        return { success: true, post_id: publish(c.body.photo_id) };
      case "POST PAGE/video_stories":
        if (c.body.upload_phase === "start") {
          const v = id();
          return { video_id: v, upload_url: `https://rupload.facebook.com/video-upload/v27.0/${v}` };
        }
        return { success: true, post_id: publish(c.body.video_id) };
    }
    if (c.path.startsWith("rupload/")) return { success: true };
    if (c.method === "GET" && this.igContainers.has(c.path)) return { status_code: this.igContainers.get(c.path) };
    if (c.method === "GET" && c.body.fields === "status") {
      return { status: { video_status: "processing", uploading_phase: { status: "complete" } } };
    }
    if (c.method === "GET" && c.body.fields === "permalink") return { permalink: `https://ig.example/${c.path}` };
    if (c.method === "GET" && c.body.fields === "permalink_url") return { permalink_url: "/p/1" };
    throw new Error(`Test made an unexpected Meta call: ${at}`);
  }

  async supabase(req: Request, u: URL): Promise<Response> {
    if (u.pathname.startsWith("/storage/")) {
      this.uploads.push(u.pathname.split("/meta-media/")[1]);
      return json({});
    }
    const body = req.method === "GET" ? null : JSON.parse(await req.text());
    const what = u.pathname.replace("/rest/v1/", "");
    if (what === "rpc/read_platform_secret") return json(null);
    if (what === "rpc/meta_claim_post") {
      this.dbWrites.push("claim");
      const r = this.row(body.p_post_key, body.p_platform);
      const free = !r.locked_until || Date.parse(r.locked_until) < Date.now();
      if (!["queued", "failed"].includes(r.status) && !(r.status === "publishing" && free)) return json([]);
      Object.assign(r, { status: "publishing", locked_until: new Date(Date.now() + 3e5).toISOString() });
      return json([{ ...r }]);
    }
    if (what !== "meta_posts") throw new Error(`Test touched an unexpected table: ${what}`);
    const hit = this.rows.filter((r) =>
      ["id", "post_key", "platform"].every((k) => !u.searchParams.has(k) || u.searchParams.get(k) === `eq.${r[k]}`)
    );
    if (req.method === "GET") return json(hit);
    this.dbWrites.push(req.method);
    if (req.method === "POST") {
      if (!this.row(body.post_key, body.platform)) this.rows.push(this.blank(body));
      return json(null);
    }
    hit.forEach((r) => Object.assign(r, body));
    return json(hit);
  }

  blank = (r: Any) => ({
    id: crypto.randomUUID(), caption: "", media_urls: [], status: "queued", ig_container_id: null,
    platform_post_id: null, permalink: null, error: null, published_at: null, commit_started_at: null,
    locked_until: null, is_ai_generated: false, fb_media_id: null, ...r,
  });

  async publish(fields: Record<string, unknown>, files: Uint8Array[] = []) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) {
      for (const x of Array.isArray(v) ? v : [v]) form.append(k, String(x));
    }
    files.forEach((f, i) => form.append("files", new Blob([f as BlobPart]), `f${i}`));
    return await this.send("POST", "publish", form);
  }

  async send(method: string, route: string, body?: FormData): Promise<{ code: number } & Any> {
    const res = await handler(new Request(`https://fn.example/meta-publish/${route}`, {
      method, body, headers: { Authorization: `Bearer ${SECRET}` },
    }));
    return { code: res.status, ...await res.json() };
  }
}

// ── Media built by hand: headers only, which is all the checks read ──────────

const u16 = (n: number) => [n >> 8 & 255, n & 255];
const u32 = (n: number) => [n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255];
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const zeros = (n: number) => Array<number>(n).fill(0);

export const jpeg = (w = 1080, h = 1920, components = 3, pad = 0) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xc0, ...u16(8 + components * 3), 8, ...u16(h), ...u16(w),
    components, ...zeros(components * 3), 0xff, 0xd9, ...zeros(pad)]);
export const png = (w = 1080, h = 1920) =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...u32(13), ...text("IHDR"), ...u32(w), ...u32(h), 0]);

const box = (type: string, ...parts: number[][]) => {
  const body = parts.flat();
  return [...u32(body.length + 8), ...text(type), ...body];
};
interface Mp4 {
  w?: number; h?: number; seconds?: number; fps?: number; codec?: string; brand?: string;
  audio?: boolean; late?: boolean; stts?: number[][]; pad?: number;
}
export function mp4(o: Mp4 = {}): Uint8Array {
  const { w = 1080, h = 1920, seconds = 10, fps = 30, codec = "avc1", brand = "isom", audio = true, pad = 0 } = o;
  const stts = o.stts ?? [[Math.round(seconds * fps), 1000]];
  const head = (scale: number, len: number) => [...u32(0), ...u32(0), ...u32(0), ...u32(scale), ...u32(len)];
  const trak = (kind: string, scale: number, len: number, entry: number[], steps: number[][]) =>
    box("trak",
      box("tkhd", zeros(40), u32(65536), zeros(12), u32(65536), zeros(12), u32(0x40000000), u32(w * 65536), u32(h * 65536)),
      box("mdia", box("mdhd", head(scale, len)), box("hdlr", zeros(8), text(kind)),
        box("minf", box("stbl", box("stsd", zeros(4), u32(1), entry),
          box("stts", zeros(4), u32(steps.length), ...steps.map(([n, d]) => [...u32(n), ...u32(d)]))))));
  const moov = box("moov", box("mvhd", head(1000, seconds * 1000)),
    trak("vide", fps * 1000, seconds * fps * 1000, box(codec, zeros(70)), stts),
    ...(audio ? [trak("soun", 48000, seconds * 48000, box("mp4a", zeros(16), u16(2), u16(16), zeros(4), u16(48000), u16(0)), [[1, 1024]])] : []));
  const mdat = box("mdat", zeros(16 + pad));
  return new Uint8Array([...box("ftyp", text(brand), zeros(4)), ...(o.late ? [...mdat, ...moov] : [...moov, ...mdat])]);
}
