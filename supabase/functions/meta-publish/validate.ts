// Pure checks on captions and media bytes. No network, no secrets.

export type Platform = "instagram" | "facebook";
export type MediaType = "image" | "carousel" | "reel";

export interface MediaInfo {
  kind: "jpeg" | "png" | "video" | "unknown";
  contentType?: string;
  ext?: string;
  width?: number;
  height?: number;
  moovLate?: boolean; // video index sits after the video data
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

function jpegSize(b: Uint8Array): { width?: number; height?: number } {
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
      return rotated ? { width: h, height: w } : { width: w, height: h };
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
