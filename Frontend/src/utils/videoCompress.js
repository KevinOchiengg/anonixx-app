/** Shrinks a video on the phone before upload: 1080p max, H.264 at ~4 Mbps. Videos already within
 * that are sent as they are, and any failure falls back to the original. Web twin: Web/lib/videoCompress.ts. */
import { Video, getVideoMetaData } from 'react-native-compressor';

const MAX_EDGE = 1920;
const VIDEO_BITRATE = 4_000_000;
const SKIP_BELOW_BITRATE = 5_000_000;

export async function compressVideo(uri, onProgress) {
  try {
    const meta = await getVideoMetaData(uri);
    const seconds = meta.duration > 10000 ? meta.duration / 1000 : meta.duration;
    const bitrate = seconds ? (meta.size * 8) / seconds : Infinity;
    if (Math.max(meta.width, meta.height) <= MAX_EDGE && bitrate <= SKIP_BELOW_BITRATE) return uri;
    const out = await Video.compress(
      uri,
      { compressionMethod: 'manual', maxSize: MAX_EDGE, bitrate: VIDEO_BITRATE, progressDivider: 5 },
      onProgress,
    );
    if (!out) return uri;
    const after = await getVideoMetaData(out).catch(() => null);
    return after && after.size && after.size < meta.size * 0.9 ? out : uri;
  } catch {
    return uri;
  }
}
