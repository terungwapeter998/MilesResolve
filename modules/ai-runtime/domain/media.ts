// What a picture or a recording must be before it may be sent. The limits are this platform's own safety caps, not figures
// published by a provider.
import { createHash } from "node:crypto";
import type { Capability, Media, MediaType } from "./contract.ts";

export const MEDIA_LIMITS = { items: 4, itemBytes: 5_000_000, totalBytes: 10_000_000 } as const;

const at = (data: Uint8Array, offset: number, text: string) => Buffer.from(data.subarray(offset, offset + text.length)).toString("latin1") === text;
// The first bytes must say what the label says: a mislabelled file is refused, not guessed at.
const SIGNATURE: Record<MediaType, (d: Uint8Array) => boolean> = {
  "image/png": (d) => at(d, 0, "\x89PNG"),
  "image/jpeg": (d) => d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff,
  "image/webp": (d) => at(d, 0, "RIFF") && at(d, 8, "WEBP"),
  "audio/wav": (d) => at(d, 0, "RIFF") && at(d, 8, "WAVE"),
  "audio/mpeg": (d) => at(d, 0, "ID3") || (d[0] === 0xff && ((d[1] ?? 0) & 0xe0) === 0xe0),
};

/** A short code saying why these may not be sent, or null. */
export function mediaProblem(media: readonly Media[]): "media_count" | "media_size" | "media_type" | null {
  if (media.length > MEDIA_LIMITS.items) return "media_count";
  let total = 0;
  for (const m of media) {
    total += m.data.byteLength;
    if (m.data.byteLength === 0 || m.data.byteLength > MEDIA_LIMITS.itemBytes || total > MEDIA_LIMITS.totalBytes) return "media_size";
    if (!Object.hasOwn(SIGNATURE, m.mediaType) || !SIGNATURE[m.mediaType](m.data)) return "media_type";
  }
  return null;
}

export const mediaCapabilities = (media: readonly Media[]): Capability[] =>
  [...new Set(media.map((m): Capability => (m.mediaType.startsWith("image/") ? "image_input" : "audio_input")))];

/**
 * Tokens reserved against the budget for attachments. An assumption, not a published figure: a flat amount for a picture
 * (providers scale large ones down) and one token per 16 bytes of sound, which is above what low-bitrate speech costs.
 */
export const mediaTokens = (media: readonly Media[]) =>
  media.reduce((sum, m) => sum + (m.mediaType.startsWith("image/") ? 20_000 : Math.ceil(m.data.byteLength / 16)), 0);

export const mediaDigest = (media: readonly Media[]) =>
  media.map((m) => createHash("sha256").update(m.mediaType).update(m.data).digest("hex")).join(",");
