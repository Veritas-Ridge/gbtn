import { assert, assertEquals, assertMatch, assertStringIncludes } from "./assert.ts";
import { Fake, jpeg, metaError, mp4, png } from "./fake.ts";
import { readUsage } from "../meta.ts";

const KEY = "G60-story";
const story = (platform = "instagram", more = {}) => ({ post_key: KEY, platform, media_type: "story", ...more });
const timeout = () => metaError(2, 500, { is_transient: true });

// ── Going live ──────────────────────────────────────────────────────────────

Deno.test("Instagram image story publishes with no caption", async () => {
  const f = new Fake();
  const r = await f.publish(story(), [jpeg()]);
  assertEquals([r.code, r.status, r.is_ai_generated], [200, "published", false]);
  const [made] = f.calls("POST", "IG/media");
  assertEquals(made.body.media_type, "STORIES");
  assertMatch(made.body.image_url, /meta-media\/G60-story\/.+\.jpg$/);
  assert(!("caption" in made.body) && !("is_ai_generated" in made.body));
  assertEquals(f.calls("POST", "IG/media_publish").length, 1);
  assertEquals(Date.parse(r.expires_at) - Date.parse(f.row(KEY, "instagram").published_at), 86_400_000);
});

Deno.test("Instagram video story sends the AI label and waits for Meta", async () => {
  const f = new Fake();
  f.on = (c, n) => c.method === "GET" && f.igContainers.has(c.path) && n < 3 ? { status_code: "IN_PROGRESS" } : undefined;
  const r = await f.publish(story("instagram", { is_ai_generated: true }), [mp4()]);
  assertEquals([r.code, r.is_ai_generated], [200, true]);
  const [made] = f.calls("POST", "IG/media");
  assertEquals(made.body.is_ai_generated, true);
  assertMatch(made.body.video_url, /\.mp4$/);
  assertEquals(f.sleeps, [3000, 7000]);
});

Deno.test("Facebook image story uploads unpublished, saves the photo, then publishes", async () => {
  const f = new Fake();
  let savedFirst = false;
  f.on = (c) => {
    if (c.path === "PAGE/photo_stories") savedFirst = f.row(KEY, "facebook").fb_media_id === c.body.photo_id;
    return undefined;
  };
  const r = await f.publish(story("facebook"), [jpeg()]);
  assertEquals([r.code, r.status], [200, "published"]);
  assertEquals(f.calls("POST", "PAGE/photos")[0].body.published, false);
  assert(savedFirst);
  assertStringIncludes(r.permalink, "https://fb.example/");
});

Deno.test("Facebook video story: start, hosted upload, finish with the AI label", async () => {
  const f = new Fake();
  const r = await f.publish(story("facebook", { is_ai_generated: true }), [mp4()]);
  assertEquals(r.code, 200);
  const up = f.meta.find((c) => c.path.startsWith("rupload/"))!;
  assertEquals(up.headers.get("authorization"), "OAuth page-token");
  assertMatch(up.headers.get("file_url")!, /\.mp4$/);
  const [start, finish] = f.calls("POST", "PAGE/video_stories");
  assertEquals(start.body.upload_phase, "start");
  assertEquals([finish.body.upload_phase, finish.body.is_ai_generated], ["finish", true]);
});

Deno.test("The Page token never goes to an upload address that is not Meta's", async () => {
  const f = new Fake();
  f.on = (c) => c.body?.upload_phase === "start" ? { video_id: "9", upload_url: "https://evil.example/x" } : undefined;
  const r = await f.publish(story("facebook"), [mp4()]);
  assertEquals(r.code, 502);
  assertStringIncludes(r.error, "unexpected upload address");
});

Deno.test("Hosted video: reads only the index and trusts the reported size", async () => {
  const f = new Fake();
  f.hosted.set("https://cdn.example/a.mp4", mp4({ pad: 400_000 }));
  const r = await f.publish(story("instagram", { media_urls: ["https://cdn.example/a.mp4"], dry_run: true }));
  assertEquals([r.code, r.media[0].seconds, r.media[0].width], [200, 10, 1080]);
  assert(r.media[0].bytes > 400_000);
  f.hideLength = true;
  const r2 = await f.publish(story("instagram", { media_urls: ["https://cdn.example/a.mp4"], dry_run: true }));
  assertEquals(r2.code, 422);
});

// ── Refusals ────────────────────────────────────────────────────────────────

const bad: [string, Record<string, unknown>, Uint8Array[], number, string][] = [
  ["PNG for Instagram", story(), [png()], 422, "JPEG"],
  ["PNG for Facebook", story("facebook"), [png()], 422, "JPEG"],
  ["feed-shaped image", story(), [jpeg(1080, 1350)], 422, "1080x1920"],
  ["print colors", story(), [jpeg(1080, 1920, 4)], 422, "CMYK"],
  ["image over 8 MB", story("facebook"), [jpeg(1080, 1920, 3, 8 * 1024 * 1024)], 422, "8 MB"],
  ["wide video", story(), [mp4({ w: 1920, h: 1080 })], 422, "1080x1920"],
  ["video of 2 seconds", story(), [mp4({ seconds: 2 })], 422, "at least 3"],
  ["video of 60 seconds", story(), [mp4({ seconds: 60 })], 422, "under 60"],
  ["late index", story(), [mp4({ late: true })], 422, "fast start"],
  ["wrong codec", story(), [mp4({ codec: "hvc1" })], 422, "H.264"],
  ["MOV file", story(), [mp4({ brand: "qt  " })], 422, "MP4"],
  ["15 frames per second", story("facebook"), [mp4({ fps: 15 })], 422, "24 to 60"],
  ["changing frame rate on Facebook", story("facebook"), [mp4({ stts: [[150, 1000], [150, 1001]] })], 422, "varies"],
  ["two files", story(), [jpeg(), jpeg()], 400, "exactly 1"],
  ["no suffix", { ...story(), post_key: "G60" }, [jpeg()], 400, "-story"],
  ["link sticker", story("instagram", { link_sticker: "https://x.example" }), [jpeg()], 400, "stickers"],
  ["sticker list", story("facebook", { stickers: "[]" }), [jpeg()], 400, "stickers"],
  ["AI label on a feed post", { post_key: "G60", platform: "instagram", media_type: "image", is_ai_generated: true }, [jpeg(1080, 1350)], 400, "only works for stories"],
];
for (const [name, fields, files, code, words] of bad) {
  Deno.test(`Refuses ${name}, with nothing written`, async () => {
    const f = new Fake();
    const r = await f.publish(fields, files);
    assertEquals(r.code, code);
    assertStringIncludes(JSON.stringify(r), words);
    assertEquals([f.meta.length, f.dbWrites.length, f.uploads.length], [0, 0, 0]);
  });
}

Deno.test("A direct upload over 50 MB is 413", async () => {
  const r = await new Fake().publish(story(), [new Uint8Array(50 * 1024 * 1024 + 1)]);
  assertEquals(r.code, 413);
});

Deno.test("A caption is dropped with a warning, never sent or stored", async () => {
  const f = new Fake();
  const r = await f.publish(story("facebook", { caption: "Hello" }), [jpeg()]);
  assertStringIncludes(r.warnings.join(), "no caption");
  assertEquals(f.row(KEY, "facebook").caption, "");
  assert(!JSON.stringify(f.meta.map((c) => c.body)).includes("Hello"));
});

// ── Dry run ─────────────────────────────────────────────────────────────────

Deno.test("Dry run reports everything and writes nothing", async () => {
  for (const [platform, file, endpoint] of [
    ["instagram", jpeg(), "POST /{ig-user-id}/media_publish"],
    ["facebook", jpeg(), "POST /{page-id}/photo_stories"],
    ["facebook", mp4(), "POST /{page-id}/video_stories"],
  ] as const) {
    const f = new Fake();
    const r = await f.publish(story(platform, { dry_run: true, is_ai_generated: true }), [file]);
    assertEquals([r.code, r.dry_run, r.post_key, r.platform, r.is_ai_generated, r.endpoint],
      [200, true, KEY, platform, true, endpoint]);
    assertEquals([r.media[0].width, r.media[0].height, r.media[0].bytes], [1080, 1920, file.length]);
    assertEquals([f.meta.length, f.dbWrites.length, f.uploads.length], [0, 0, 0]);
  }
});

// ── Once and only once ──────────────────────────────────────────────────────

Deno.test("A repeat answers already_published, on a dry run too, even after it expires", async () => {
  const f = new Fake();
  await f.publish(story(), [jpeg()]);
  f.row(KEY, "instagram").published_at = "2026-01-01T00:00:00Z";
  for (const dry_run of [false, true]) {
    const r = await f.publish(story("instagram", { dry_run }), [jpeg()]);
    assertEquals([r.code, r.already_published, r.dry_run], [200, true, dry_run]);
  }
  assertEquals(f.calls("POST", "IG/media_publish").length, 1);
});

Deno.test("Two requests at once publish once; the other gets 409", async () => {
  const f = new Fake();
  const both = await Promise.all([f.publish(story(), [jpeg()]), f.publish(story(), [jpeg()])]);
  assertEquals(both.map((r) => r.code).sort(), [200, 409]);
  assertEquals(f.calls("POST", "IG/media_publish").length, 1);
});

Deno.test("A story, its feed post and the other platform are independent", async () => {
  const f = new Fake();
  const feed = { post_key: "G60", platform: "instagram", media_type: "image", caption: "Hi" };
  for (const r of [
    await f.publish(feed, [jpeg(1080, 1350)]),
    await f.publish(story(), [jpeg()]),
    await f.publish(story("facebook"), [jpeg()]),
  ]) assertEquals([r.code, r.already_published], [200, undefined]);
  assertEquals(f.rows.length, 3);
});

Deno.test("A key never switches between story and feed post", async () => {
  const f = new Fake();
  await f.publish(story(), [jpeg()]);
  const r = await f.publish({ post_key: KEY, platform: "instagram", media_type: "image" }, [jpeg(1080, 1350)]);
  assertEquals(r.code, 400);
  f.rows = [f.blank({ post_key: KEY, platform: "instagram", media_type: "image", status: "failed" })];
  assertEquals((await f.publish(story(), [jpeg()])).code, 400);
});

// ── Retries and unclear answers ─────────────────────────────────────────────

Deno.test("Passing errors before the publish call are retried up to 3 times", async () => {
  const f = new Fake();
  f.on = (c, n) => c.path === "PAGE/photos" && n <= 3 ? timeout() : undefined;
  assertEquals((await f.publish(story("facebook"), [jpeg()])).code, 200);
  assertEquals(f.calls("POST", "PAGE/photos").length, 4);
  assert(f.sleeps[0] >= 1000 && f.sleeps[1] >= 2000 && f.sleeps[2] >= 4000);

  const g = new Fake();
  g.on = (c) => c.path === "IG/media" ? timeout() : undefined;
  const r = await g.publish(story(), [jpeg()]);
  assertEquals([r.code, r.unconfirmed, g.calls("POST", "IG/media").length], [502, undefined, 4]);
});

Deno.test("Permission errors stop at once", async () => {
  const f = new Fake();
  f.on = (c) => c.path === "IG/media" ? metaError(190, 401) : undefined;
  assertEquals((await f.publish(story(), [jpeg()])).code, 502);
  assertEquals(f.calls("POST", "IG/media").length, 1);
  assertEquals(f.row(KEY, "instagram").status, "failed");
});

for (const platform of ["instagram", "facebook"]) {
  const publishPath = platform === "instagram" ? "IG/media_publish" : "PAGE/photo_stories";

  Deno.test(`${platform}: went live but the answer was lost, so the retry finds it`, async () => {
    const f = new Fake();
    f.on = (c, n) => {
      if (c.path !== publishPath || n > 1) return undefined;
      f.graph(c); // Meta did it
      return timeout(); // and never said so
    };
    const lost = await f.publish(story(platform), [jpeg()]);
    assertEquals([lost.code, lost.unconfirmed], [502, true]);
    const again = await f.publish(story(platform), [jpeg()]);
    assertEquals([again.code, again.already_published], [200, true]);
    assert(again.permalink && again.platform_post_id);
    assertEquals(f.calls("POST", publishPath).length, 1);
    assertEquals(f.live.length, 1);
  });
}

Deno.test("Facebook: still unknown is 409, and confirm_not_live uploads fresh", async () => {
  const f = new Fake();
  f.on = (c, n) => c.path === "PAGE/photo_stories" && n === 1 ? timeout() : undefined;
  await f.publish(story("facebook"), [jpeg()]);
  const first = f.row(KEY, "facebook").fb_media_id;
  assertEquals((await f.publish(story("facebook"), [jpeg()])).code, 409);
  assertEquals(f.calls("POST", "PAGE/photo_stories").length, 1);
  const r = await f.publish(story("facebook", { confirm_not_live: true }), [jpeg()]);
  assertEquals(r.code, 200);
  assert(f.calls("POST", "PAGE/photo_stories")[1].body.photo_id !== first);
});

Deno.test("Facebook video: Meta's own publish status settles it", async () => {
  const f = new Fake();
  f.on = (c, n) => {
    if (c.body?.upload_phase === "finish" && n === 2) return timeout();
    if (c.method === "GET" && c.body.fields === "status" && n > 1) {
      return { status: { publishing_phase: { status: "complete", publish_status: "published" } } };
    }
  };
  await f.publish(story("facebook"), [mp4()]);
  const r = await f.publish(story("facebook"), [mp4()]);
  assertEquals([r.code, r.already_published], [200, true]);
});

Deno.test("Instagram: an expired container is rebuilt, a finished one is reused", async () => {
  for (const [state, containers] of [["EXPIRED", 2], ["ERROR", 2], ["FINISHED", 1]] as const) {
    const f = new Fake();
    f.on = (c, n) => c.path === "IG/media_publish" && n === 1 ? timeout() : undefined;
    await f.publish(story(), [jpeg()]);
    f.igContainers.set(f.row(KEY, "instagram").ig_container_id, state);
    assertEquals((await f.publish(story(), [jpeg()])).code, 200, state);
    assertEquals(f.calls("POST", "IG/media").length, containers, state);
  }
});

Deno.test("Instagram: another story since the attempt means a person must look", async () => {
  const f = new Fake();
  f.on = (c, n) => c.path === "IG/media_publish" && n === 1 ? timeout() : undefined;
  await f.publish(story(), [jpeg()]);
  f.live.push({ id: "77", permalink: "x", timestamp: new Date().toISOString() });
  assertEquals((await f.publish(story(), [jpeg()])).code, 409);
  assertEquals((await f.publish(story("instagram", { confirm_not_live: true }), [jpeg()])).code, 200);
});

Deno.test("Facebook: a retry resumes with the saved upload", async () => {
  const f = new Fake();
  f.on = (c, n) => c.path === "PAGE/photo_stories" && n === 1 ? metaError(4, 400) : undefined;
  assertEquals((await f.publish(story("facebook"), [jpeg()])).code, 429);
  assertEquals((await f.publish(story("facebook"), [jpeg()])).code, 200);
  assertEquals([f.calls("POST", "PAGE/photos").length, f.uploads.length], [1, 1]);
});

Deno.test("A retry that leaves out is_ai_generated keeps the first answer; changing it starts over", async () => {
  const f = new Fake();
  f.on = (c, n) => c.path === "IG/media_publish" && n === 1 ? metaError(9007) : undefined;
  await f.publish(story("instagram", { is_ai_generated: true }), [jpeg()]);
  const r = await f.publish(story(), [jpeg()]);
  assertEquals([r.code, r.is_ai_generated, f.calls("POST", "IG/media").length], [200, true, 1]);

  const g = new Fake();
  g.on = f.on = (c, n) => c.path === "IG/media_publish" && n === 1 ? metaError(9007) : undefined;
  await g.publish(story(), [jpeg()]);
  await g.publish(story("instagram", { is_ai_generated: true }), [jpeg()]);
  assertEquals(g.calls("POST", "IG/media").map((c) => c.body.is_ai_generated), [undefined, true]);
});

Deno.test("Slow processing answers 202 and the same request finishes it", async () => {
  const f = new Fake();
  const real = Date.now;
  try {
    let skew = 0;
    Date.now = () => real() + skew;
    f.on = (c) => {
      if (c.method === "GET" && f.igContainers.has(c.path) && skew < 1e5) {
        skew += 40_000;
        return { status_code: "IN_PROGRESS" };
      }
    };
    assertEquals((await f.publish(story(), [mp4()])).code, 202);
    assert(f.row(KEY, "instagram").ig_container_id);
    assertEquals((await f.publish(story(), [mp4()])).code, 200);
    assertEquals(f.calls("POST", "IG/media").length, 1);
  } finally {
    Date.now = real;
  }
});

// ── Limits ──────────────────────────────────────────────────────────────────

Deno.test("Throttling is 429 with retry_after, and is not an unclear publish", async () => {
  for (const code of [4, 17, 32, 613]) {
    const f = new Fake();
    f.on = (c) => c.path === "IG/media_publish" ? metaError(code, 400, { is_transient: true }, { "retry-after": "120" }) : undefined;
    const r = await f.publish(story(), [jpeg()]);
    assertEquals([r.code, r.retry_after, r.unconfirmed], [429, 120, undefined]);
    assertEquals(f.row(KEY, "instagram").commit_started_at, null);
  }
});

Deno.test("Instagram quota keeps 10 posts for the feed", async () => {
  const f = new Fake();
  f.quota.quota_usage = 90;
  const r = await f.publish(story(), [jpeg()]);
  assertEquals([r.code, r.retry_after, f.calls("POST", "IG/media").length], [429, 3600, 0]);
});

Deno.test("Meta's usage headers stop a story before Meta does", async () => {
  const f = new Fake();
  f.on = (c) => c.path === "IG/content_publishing_limit"
    ? Response.json({ data: [f.quota] }, { headers: { "x-app-usage": '{"call_count":97,"total_time":3}' } })
    : undefined;
  assertEquals((await f.publish(story(), [jpeg()])).code, 429);
  assertEquals(
    readUsage(new Headers({ "x-business-use-case-usage": '{"1":[{"call_count":100,"estimated_time_to_regain_access":5}]}' })),
    { percent: 100, retryAfter: 300 },
  );
});

// ── Status ──────────────────────────────────────────────────────────────────

Deno.test("Status shows expiry, and lists stories beside the feed post", async () => {
  const f = new Fake();
  await f.publish(story(), [jpeg()]);
  let s = await f.send("GET", `status?post_key=${KEY}`);
  assertEquals([s.posts[0].expired, "stories" in s], [false, false]);
  f.row(KEY, "instagram").published_at = "2026-01-01T00:00:00Z";
  s = await f.send("GET", "status?post_key=G60");
  assertEquals([s.posts, s.stories[0].expired, s.stories[0].expires_at], [[], true, "2026-01-02T00:00:00.000Z"]);
});

Deno.test("A missing link does not undo a published story", async () => {
  const f = new Fake();
  f.on = (c) => c.path === "PAGE/stories" ? metaError(100) : undefined;
  const r = await f.publish(story("facebook"), [jpeg()]);
  assertEquals([r.code, r.status, r.permalink], [200, "published", null]);
});

Deno.test("A failed story leaves the feed post alone, and no secret reaches an answer", async () => {
  const f = new Fake();
  await f.publish({ post_key: "G60", platform: "facebook", media_type: "image", caption: "Hi" }, [jpeg(1080, 1350)]);
  const before = JSON.stringify(f.row("G60", "facebook"));
  f.on = (c) => c.path === "PAGE/photo_stories" ? metaError(200, 403) : undefined;
  const r = await f.publish(story("facebook"), [jpeg()]);
  assertEquals(r.code, 502);
  assertEquals(JSON.stringify(f.row("G60", "facebook")), before);
  assert(!/user-token|page-token|app-secret|service-key/.test(JSON.stringify([r, f.rows])));
});
