// Image, carousel and reel posts, as they behaved before stories were added.
// Run against version 6 as well, this file passes there too.
import { assertEquals } from "./assert.ts";
import { Fake, jpeg, metaError, mp4, png } from "./fake.ts";

const post = (platform: string, media_type: string, more = {}) =>
  ({ post_key: "G1", platform, media_type, caption: "Know your numbers", ...more });
const feed = () => jpeg(1080, 1350);

for (const [platform, type, files, path] of [
  ["instagram", "image", [feed()], "IG/media_publish"],
  ["instagram", "carousel", [feed(), feed()], "IG/media_publish"],
  ["instagram", "reel", [mp4()], "IG/media_publish"],
  ["facebook", "image", [png(1080, 1350)], "PAGE/photos"],
  ["facebook", "carousel", [feed(), feed()], "PAGE/feed"],
  ["facebook", "reel", [mp4()], "PAGE/videos"],
] as const) {
  Deno.test(`${platform} ${type} publishes once with its caption`, async () => {
    const f = new Fake();
    const r = await f.publish(post(platform, type), [...files]);
    assertEquals([r.code, r.status, r.already_published], [200, "published", undefined]);
    assertEquals(f.calls("POST", path).length, 1);
    assertEquals(JSON.stringify(f.meta.map((c) => c.body)).includes("Know your numbers"), true);
    assertEquals(f.calls("GET", "IG/content_publishing_limit").length, 0);
    assertEquals((await f.publish(post(platform, type), [...files])).already_published, true);
  });
}

Deno.test("Dry run answer is unchanged and writes nothing", async () => {
  const f = new Fake();
  const file = mp4();
  const r = await f.publish(post("instagram", "reel", { dry_run: true }), [file]);
  assertEquals(r, {
    code: 200, ok: true, dry_run: true, errors: [], warnings: [], media: [{ kind: "video", bytes: file.length }],
  });
  assertEquals([f.meta.length, f.dbWrites.length, f.uploads.length], [0, 0, 0]);
});

Deno.test("Shape, field and count rules still hold", async () => {
  const f = new Fake();
  assertEquals((await f.publish(post("instagram", "image"), [jpeg()])).code, 422);
  assertEquals((await f.publish(post("instagram", "image"), [png(1080, 1350)])).code, 422);
  assertEquals((await f.publish(post("instagram", "carousel"), [feed()])).code, 400);
  assertEquals((await f.publish(post("instagram", "image", { dryrun: true }), [feed()])).code, 400);
  assertEquals(f.meta.length, 0);
});

Deno.test("A rate limit on a feed post still answers 502", async () => {
  const f = new Fake();
  f.on = (c) => c.path === "IG/media" ? metaError(4) : undefined;
  const r = await f.publish(post("instagram", "image"), [feed()]);
  assertEquals([r.code, "retry_after" in r], [502, false]);
});

Deno.test("An unclear reel still asks for a person to look", async () => {
  const f = new Fake();
  f.on = (c) => c.path === "PAGE/videos" ? metaError(2, 500) : undefined;
  assertEquals((await f.publish(post("facebook", "reel"), [mp4()])).unconfirmed, true);
  assertEquals((await f.publish(post("facebook", "reel"), [mp4()])).code, 409);
  assertEquals(f.calls("POST", "PAGE/videos").length, 1);
});
