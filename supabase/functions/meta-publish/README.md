# meta-publish

Posts to GBTN's own Instagram account and Facebook Page through Meta's Graph API (v27.0).

* Function: `https://yvzrtwswvdlxwtqetiqs.supabase.co/functions/v1/meta-publish`
* Tables: `meta_posts` (one row per post_key and platform), `meta_token_checks` (daily token log)
* Bucket: `meta-media`. **It is public.** Never put client files in it.
* Schema: `supabase/migrations/0043_meta_publish.sql`, plus `0050_meta_stories.sql` for stories

Set these once for the examples below:

```bash
export META_URL="https://yvzrtwswvdlxwtqetiqs.supabase.co/functions/v1/meta-publish"
export META_PUBLISH_SECRET="your bearer secret"
```

## POST /publish

| Field | Notes |
| --- | --- |
| `post_key` | Your ID for the post, like `G53`. Letters, numbers, `_` and `-`. |
| `platform` | `instagram` or `facebook` |
| `media_type` | `image`, `carousel` (2 to 10 images), `reel` (one video) or `story` (one image or video) |
| `caption` | Under 2,200 characters and under 30 hashtags |
| `files` or `media_urls` | One or the other. Files are copied to the bucket, 50 MB at most in total. |
| `dry_run` | `true` checks everything and creates nothing |
| `confirm_not_live` | Only after an `unconfirmed` failure. See below. |
| `is_ai_generated` | Stories only. `true` asks Meta for its AI label. A retry that leaves it out keeps the first answer. |

Dry run with a hosted image:

```bash
curl -X POST "$META_URL/publish" \
  -H "Authorization: Bearer $META_PUBLISH_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "post_key": "G53",
    "platform": "instagram",
    "media_type": "image",
    "caption": "Know your numbers. #cfo",
    "media_urls": ["https://example.com/g53.jpg"],
    "dry_run": true
  }'
```

Live carousel with files from disk:

```bash
curl -X POST "$META_URL/publish" \
  -H "Authorization: Bearer $META_PUBLISH_SECRET" \
  -F post_key=G54 \
  -F platform=instagram \
  -F media_type=carousel \
  -F "caption=Three numbers to check every Friday" \
  -F files=@slide1.jpg \
  -F files=@slide2.jpg
```

JSON callers can send files as `"files": [{ "data_base64": "..." }]`.

### Media rules

* Images: 4:5 or 1:1. Instagram takes JPEG only, up to 8 MB. Facebook also takes PNG, up to 10 MB.
* Reels: MP4 or MOV, up to 300 MB. Use `media_urls` for anything over 50 MB. The dry run checks
  the file type and size. Meta checks length and codec when it processes the video.
* `media_urls` must be public https links straight to the file, with no redirect.

### Stories

```bash
curl -X POST "$META_URL/publish" \
  -H "Authorization: Bearer $META_PUBLISH_SECRET" \
  -F post_key=G60-story \
  -F platform=instagram \
  -F media_type=story \
  -F files=@g60-ig-story.jpg \
  -F dry_run=true
```

* The `post_key` is the feed post's key plus `-story`. The story and its feed post are separate
  rows, and so are Instagram and Facebook.
* One frame, exactly 1080x1920. JPEG up to 8 MB, or MP4 (H.264, AAC, fast start) from 3 to under
  60 seconds and up to 100 MB. Use `media_urls` over 50 MB.
* No caption: one that is sent is left out, with a warning. No link stickers: Meta's API cannot add
  them, so asking for one is a 400. Put the call to action in the frame.
* `is_ai_generated` reaches Instagram and Facebook video stories. Facebook has no such setting for
  photo stories, so that case comes back with a warning.
* The dry run also returns the key, length, AI label and the Graph endpoint it would use.
* 10 of Instagram's daily posts are kept for the feed. Below that a story gets 429.
* Not checked, because it needs a full decode: safe zones, color profile, closed GOP, interlacing.
* Publish a story only after its feed post is live and Tyler has approved the story. This function
  does not check either one.

### Answers

| Code | Meaning |
| --- | --- |
| 200 | Live, with `permalink`. `already_published: true` means it was live before this call. |
| 200 with `dry_run: true` | It would be accepted. |
| 202 | Meta is still processing (common for reels). Send the same request again in a minute. |
| 400, 422 | The request or the media needs fixing. Nothing was posted. |
| 401 | Wrong bearer secret |
| 409 | Another call is working on this post, or an earlier attempt needs a look. Read `error`. |
| 429 | Stories only: a Meta limit. Wait `retry_after` seconds and send the same key again. |
| 502 | Meta refused or did not answer. Read `error`. |
| 503 | A Supabase secret is missing. |

**`unconfirmed: true`** means Meta never said whether the post went live. Send the same request
again: the function looks for the post first. If it cannot tell, it answers 409. Look at the
account, and only if the post is not there, resend with `"confirm_not_live": true`.

Published keys stay used, even after the post is deleted. Use a new `post_key` to post it again.

## GET /status

```bash
curl "$META_URL/status?post_key=G53" -H "Authorization: Bearer $META_PUBLISH_SECRET"
```

Asking for a feed post also lists its `stories`. Story rows carry `expires_at` and `expired`. An
expired story keeps its key and is never posted again by itself.

## GET /health

```bash
curl "$META_URL/health" -H "Authorization: Bearer $META_PUBLISH_SECRET"
```

`ok: false` comes with a plain list of `problems`. It also shows the token expiry and the
Instagram posts remaining in the current 24 hours.

## Secrets

Supabase dashboard, Edge Functions, Secrets. Never in code.

`META_PUBLISH_SECRET`, `META_APP_ID`, `META_APP_SECRET`, `META_LONG_LIVED_TOKEN`,
`META_IG_USER_ID`, `META_PAGE_ID`

## Token refresh

* pg_cron job `meta-token-refresh` runs daily at 4:20 a.m. Arizona and calls `/refresh-token`.
* In the last 30 days before expiry it asks Meta for a new token.
* A function cannot rewrite its own secrets, so the new token is saved encrypted in Supabase
  Vault. Pasting a new `META_LONG_LIVED_TOKEN` always takes over from the saved one.
* Every run adds a row to `meta_token_checks`. `ok = false` is the alert, and `/health` repeats it.

Run it by hand:

```bash
curl -X POST "$META_URL/refresh-token" -H "Authorization: Bearer $META_PUBLISH_SECRET"
```

## Tests

```bash
cd supabase/functions/meta-publish
npx deno test --allow-env --no-lock tests
```

Supabase and Meta are both faked, and without `--allow-net` Deno blocks any real request.

## Deploy

Run migration `0050_meta_stories.sql` first. The version before it keeps working either way.


`supabase/config.toml` turns off the gateway JWT check, because this function checks its own
secret. Pushing to `main` does not deploy it:

```bash
npx supabase functions deploy meta-publish --project-ref yvzrtwswvdlxwtqetiqs
```
