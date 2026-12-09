// Shrinks a video in the browser before upload: 1080p max, H.264 at ~4 Mbps, sound copied when it can be.
// Videos already within that are sent as they are, and any failure falls back to the original file.

const MAX_EDGE = 1920;
const VIDEO_BITRATE = 4_000_000;
// Leaves room for sound and container overhead before a file counts as "too heavy".
const SKIP_BELOW_BITRATE = 5_000_000;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

export async function compressVideo(file: Blob, onProgress?: (pct: number) => void, signal?: AbortSignal): Promise<Blob> {
  if (typeof window === "undefined" || !("VideoEncoder" in window)) return file;
  try {
    const mb = await import("mediabunny");
    if (!(await mb.canEncode("avc"))) return file;
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
    const track = await input.getPrimaryVideoTrack();
    const duration = await input.computeDuration();
    if (!track || !duration) return file;

    const w = track.displayWidth;
    const h = track.displayHeight;
    const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
    if (scale === 1 && (file.size * 8) / duration <= SKIP_BELOW_BITRATE) return file;

    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
    const conversion = await mb.Conversion.init({
      input,
      output,
      video: { width: even(w * scale), height: even(h * scale), fit: "fill", codec: "avc", bitrate: VIDEO_BITRATE },
    });
    if (!conversion.isValid) return file;
    conversion.onProgress = (p) => onProgress?.(Math.round(p * 100));
    signal?.addEventListener("abort", () => { conversion.cancel(); }, { once: true });
    await conversion.execute();

    const buffer = output.target.buffer;
    if (!buffer || buffer.byteLength >= file.size * 0.9) return file;
    return new File([buffer], "video.mp4", { type: "video/mp4" });
  } catch {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    return file;
  }
}
