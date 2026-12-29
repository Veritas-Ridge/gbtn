// Pure checks on captions and media bytes. No network, no secrets.

export type Platform = "instagram" | "facebook";
export type MediaType = "image" | "carousel" | "reel" | "story";

export interface MediaInfo {
  kind: "jpeg" | "png" | "video" | "unknown";
  contentType?: string;
  ext?: string;
  width?: number;
  height?: number;
  moovLate?: boolean; // video index sits after the video data
  components?: number; // JPEG color channels: 3 is RGB, 4 is print (CMYK)
  video?: VideoInfo; // only when the video's index could be read
}

export interface VideoInfo {
  seconds: number;
  codec: string; // four letters, like avc1
  fps: number;
  fixedFps: boolean;
  audio: { codec: string; channels: number; rate: number } | null;
}

const MB = 1024 * 1024;
export const MAX_VIDEO_BYTES = 300 * MB;
// Instagram's own cap is 8 MB, Facebook's is 10 MB.
export const maxImageBytes = (p: Platform) => (p === "instagram" ? 8 : 10) * MB;

export function checkCaption(caption: string): string[] {
  const errors: string[] = [];
  if (caption.length >= 2200) {
    errors.push(`Caption is ${caption.length} characters; it must be under 2,200.`);
  }
  const tags = caption.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
  if (tags >= 30) errors.push(`Caption has ${tags} hashtags; it must have under 30.`);
  const mentions = caption.match(/(?<![\w.])@[\w.]+/g)?.length ?? 0;
  if (mentions > 20) errors.push(`Caption has ${mentions} @ mentions; Instagram allows 20.`);
  return errors;
}

export function checkMedia(
  info: MediaInfo,
  size: number,
  platform: Platform,
  mediaType: MediaType,
): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const mb = (size / MB).toFixed(1);

  if (mediaType === "story") return checkStory(info, size, platform);

  if (mediaType === "reel") {
    if (info.kind !== "video") errors.push("A reel needs an MP4 or MOV video.");
    if (size > MAX_VIDEO_BYTES) errors.push(`Video is ${mb} MB; the limit is 300 MB.`);
    if (info.moovLate) {
      warnings.push(
        "The video is not web optimized (its index is not at the front), which Instagram may reject. Re-export with 'fast start' on.",
      );
    }
    return { errors, warnings };
  }

  if (info.kind !== "jpeg" && !(info.kind === "png" && platform === "facebook")) {
    errors.push(
      platform === "instagram"
        ? `Instagram only accepts JPEG images; this is ${info.kind === "unknown" ? "not a recognized image" : info.kind}.`
        : "Image must be JPEG or PNG.",
    );
    return { errors, warnings };
  }
  const max = maxImageBytes(platform);
  if (size > max) errors.push(`Image is ${mb} MB; the ${platform} limit is ${max / MB} MB.`);
  if (!info.width || !info.height) {
    errors.push("Could not read the image dimensions; the file may be damaged.");
  } else if (!shape(info)) {
    errors.push(`Image is ${info.width}x${info.height}; it must be 4:5 or 1:1.`);
  }
  return { errors, warnings };
}

// Instagram's cap for story images; Facebook allows 10 MB, but one file goes to both.
const MAX_STORY_IMAGE_BYTES = 8 * MB;
export const MAX_STORY_VIDEO_BYTES = 100 * MB;

/** One full-screen 1080x1920 frame: a JPEG, or an MP4 from 3 to under 60 seconds. */
function checkStory(info: MediaInfo, size: number, platform: Platform) {
  const errors: string[] = [];
  const warnings: string[] = [];
  const mb = (size / MB).toFixed(1);
  const dimensions = () => {
    if (!info.width || !info.height) {
      errors.push("Could not read the dimensions; the file may be damaged.");
    } else if (info.width !== 1080 || info.height !== 1920) {
      errors.push(`Story is ${info.width}x${info.height}; it must be 1080x1920.`);
    }
  };

  if (info.kind === "jpeg") {
    if (size > MAX_STORY_IMAGE_BYTES) errors.push(`Image is ${mb} MB; the story limit is 8 MB.`);
    if (info.components === 4) errors.push("Image uses print colors (CMYK). Export it as sRGB.");
    dimensions();
    return { errors, warnings };
  }
  if (info.kind !== "video" || info.ext !== "mp4") {
    const what = info.kind === "unknown" ? "not a recognized file" : info.ext?.toUpperCase();
    errors.push(`A story must be a JPEG image or an MP4 video; this is ${what}.`);
    return { errors, warnings };
  }

  if (size > MAX_STORY_VIDEO_BYTES) errors.push(`Video is ${mb} MB; the story limit is 100 MB.`);
  if (info.moovLate) {
    errors.push("The video is not web optimized (its index is not at the front). Re-export with 'fast start' on.");
  }
  const v = info.video;
  if (!v) {
    // A late index on a hosted file is out of reach, and already reported.
    if (!info.moovLate) errors.push("Could not read the video's length and format; the file may be damaged.");
    return { errors, warnings };
  }
  dimensions();
  if (v.seconds < 3) errors.push(`Video is ${v.seconds.toFixed(1)} seconds; a story needs at least 3.`);
  if (v.seconds >= 60) errors.push(`Video is ${v.seconds.toFixed(1)} seconds; a story must be under 60.`);
  if (!/^avc[13]$/.test(v.codec)) errors.push(`Video codec is ${v.codec}; it must be H.264.`);
  const min = platform === "facebook" ? 24 : 23;
  // 23.976 and 29.97 are the broadcast spellings of 24 and 30.
  if (v.fps < min - 0.03 || v.fps > 60.03) {
    errors.push(`Video is ${v.fps.toFixed(2)} frames per second; ${platform} needs ${min} to 60.`);
  } else if (Math.abs(v.fps - 30) > 0.05) {
    warnings.push(`Video is ${v.fps.toFixed(2)} frames per second; 30 is preferred.`);
  }
  if (!v.fixedFps) {
    (platform === "facebook" ? errors : warnings).push(
      "The frame rate varies. Re-export at a fixed 30 frames per second.",
    );
  }
  if (!v.audio) {
    warnings.push("The video has no sound; GBTN videos need narration and music.");
  } else {
    if (v.audio.codec !== "mp4a") errors.push(`Audio codec is ${v.audio.codec}; it must be AAC.`);
    if (v.audio.rate !== 48_000 || v.audio.channels !== 2) {
      warnings.push(`Audio is ${v.audio.rate} Hz with ${v.audio.channels} channel(s); 48,000 Hz stereo is preferred.`);
    }
  }
  return { errors, warnings };
}

/** "4:5", "1:1" or null, allowing 1% for rounding. */
export function shape(i: MediaInfo): "4:5" | "1:1" | null {
  if (!i.width || !i.height) return null;
  const r = i.width / i.height;
  if (Math.abs(r - 1) <= 0.01) return "1:1";
  if (Math.abs(r - 0.8) <= 0.008) return "4:5";
  return null;
}

/** Identify a file from its bytes, never from its name or claimed type. */
export function sniff(b: Uint8Array): MediaInfo {
  if (b[0] === 0xff && b[1] === 0xd8) {
    return { kind: "jpeg", contentType: "image/jpeg", ext: "jpg", ...jpegSize(b) };
  }
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 24 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) {
    return {
      kind: "png",
      contentType: "image/png",
      ext: "png",
      width: v.getUint32(16),
      height: v.getUint32(20),
    };
  }
  if (b.length >= 12 && ascii(b, 4) === "ftyp") {
    const brand = ascii(b, 8);
    // Same container, but still images (HEIC/AVIF) rather than video.
    if (/^(heic|heix|heim|heis|hevc|mif1|msf1|avif|avis)$/.test(brand)) return { kind: "unknown" };
    const mov = brand === "qt  ";
    return {
      kind: "video",
      contentType: mov ? "video/quicktime" : "video/mp4",
      ext: mov ? "mov" : "mp4",
      moovLate: isMoovLate(v, b),
    };
  }
  return { kind: "unknown" };
}

const ascii = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

function isMoovLate(v: DataView, b: Uint8Array): boolean {
  let at = 0;
  while (at + 8 <= b.length) {
    const type = ascii(b, at + 4);
    if (type === "moov") return false;
    if (type === "mdat") return true;
    const size = v.getUint32(at);
    if (size < 8) return false; // unusual box; don't guess
    at += size;
  }
  return false;
}

interface Box {
  type: string;
  start: number; // first byte after the header
  end: number;
}

/** Boxes directly inside b[from, to). `end` can pass `to` when the file is cut off. */
function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Box[] = [];
  for (let at = from; at + 8 <= to;) {
    let size = v.getUint32(at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > to) break;
      size = Number(v.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) size = to - at; // runs to the end
    if (size < header) break;
    out.push({ type: ascii(b, at + 4), start: at + header, end: at + size });
    at += size;
  }
  return out;
}

/** True once these bytes hold the whole index, or show that it comes after the video. */
export function hasVideoIndex(b: Uint8Array): boolean {
  for (const x of boxes(b, 0, b.length)) {
    if (x.type === "mdat") return true;
    if (x.type === "moov") return x.end <= b.length;
  }
  return false;
}

/**
 * Size, length, frame rate and codecs from an MP4's index. Empty if any part is
 * unreadable. Kept out of sniff() so reel answers stay exactly as they were.
 */
export function readMoov(b: Uint8Array): Pick<MediaInfo, "width" | "height" | "video"> {
  try {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const moov = boxes(b, 0, b.length).find((x) => x.type === "moov");
    if (!moov || moov.end > b.length) return {};
    const inside = (p: Box, type: string) => boxes(b, p.start, p.end).filter((x) => x.type === type);
    const need = (p: Box, ...path: string[]) =>
      path.reduce((box, type) => {
        const [hit] = inside(box, type);
        if (!hit) throw new Error(`no ${type}`);
        return hit;
      }, p);
    // mvhd and mdhd both hold a time scale and a length, wider in version 1.
    const seconds = (x: Box) => {
      const wide = b[x.start] === 1;
      const scale = v.getUint32(x.start + (wide ? 20 : 12));
      const length = wide ? Number(v.getBigUint64(x.start + 24)) : v.getUint32(x.start + 16);
      return length / scale;
    };

    let width: number | undefined, height: number | undefined;
    let picture: Omit<VideoInfo, "seconds" | "audio"> | undefined;
    let audio: VideoInfo["audio"] = null;
    for (const trak of inside(moov, "trak")) {
      const mdia = need(trak, "mdia");
      const kind = ascii(b, need(mdia, "hdlr").start + 8);
      if (kind !== "vide" && kind !== "soun") continue;
      const stbl = need(mdia, "minf", "stbl");
      const entry = need(stbl, "stsd").start + 8;
      const codec = ascii(b, entry + 4);
      if (kind === "soun") {
        audio ??= { codec, channels: v.getUint16(entry + 24), rate: v.getUint16(entry + 32) };
        continue;
      }
      if (picture) continue;
      const tkhd = need(trak, "tkhd");
      const at = tkhd.start + (b[tkhd.start] === 1 ? 52 : 40); // display matrix, then size
      const w = Math.round(v.getUint32(at + 36) / 65536);
      const h = Math.round(v.getUint32(at + 40) / 65536);
      const turned = v.getInt32(at) === 0 && v.getInt32(at + 4) !== 0;
      [width, height] = turned ? [h, w] : [w, h];
      const stts = need(stbl, "stts").start;
      const rows = v.getUint32(stts + 4);
      let frames = 0;
      const steps = new Map<number, number>(); // frame length -> how many frames
      for (let i = 0; i < rows; i++) {
        const n = v.getUint32(stts + 8 + i * 8);
        const step = v.getUint32(stts + 12 + i * 8);
        frames += n;
        steps.set(step, (steps.get(step) ?? 0) + n);
      }
      // Encoders often stretch or trim the last frame, so one odd frame is still fixed.
      picture = {
        codec,
        fps: frames / seconds(need(mdia, "mdhd")),
        fixedFps: frames - Math.max(...steps.values()) <= 1,
      };
    }
    const total = seconds(need(moov, "mvhd"));
    if (!picture || !(total > 0) || !(picture.fps > 0) || !Number.isFinite(picture.fps)) return {};
    return { width, height, video: { ...picture, seconds: total, audio } };
  } catch {
    return {}; // damaged or unusual; the caller reports it
  }
}

function jpegSize(b: Uint8Array): { width?: number; height?: number; components?: number } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 2;
  let rotated = false;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return {};
    const m = b[at + 1];
    if (m === 0xff) { at++; continue; } // padding
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { at += 2; continue; } // no payload
    if (m === 0xda || m === 0xd9) return {};
    const len = v.getUint16(at + 2);
    if (m === 0xe1) rotated = exifRotated(b.subarray(at + 4, at + 2 + len));
    // Every start-of-frame marker except DHT, JPG and DAC, which share the range.
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (at + 9 > b.length) return {};
      const h = v.getUint16(at + 5);
      const w = v.getUint16(at + 7);
      const components = b[at + 9];
      return rotated ? { width: h, height: w, components } : { width: w, height: h, components };
    }
    at += 2 + len;
  }
  return {};
}

/** True when EXIF says the photo displays turned 90 degrees (phone photos). */
function exifRotated(seg: Uint8Array): boolean {
  if (seg.length < 14 || ascii(seg, 0) !== "Exif") return false;
  const t = seg.subarray(6);
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const le = t[0] === 0x49;
  const ifd = v.getUint32(4, le);
  if (ifd + 2 > t.length) return false;
  const n = v.getUint16(ifd, le);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > t.length) return false;
    if (v.getUint16(e, le) === 0x0112) return v.getUint16(e + 8, le) >= 5;
  }
  return false;
}
