// Turns a studio edit into one finished MP4 in the browser (ffmpeg.wasm): the trimmed clip with its
// text, word stickers and captions baked in, so the socials get them too. Also pulls the clip's
// speech for auto-captions.
import type { FFmpeg } from "@ffmpeg/ffmpeg";
import { drawOverlay } from "@/lib/coverFrame";
import type { VideoOverlay } from "@/lib/videoEdit";
import { clipLength, type Clip, type Media } from "./model";

// ffmpeg.wasm 0.12.15 is served from /public/ffmpeg (its worker has to be same-origin), the core from the CDN.
const LIB = "/ffmpeg/index.js";
const CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";
const W = 720;
const H = 1280;

async function toBlobURL(url: string, type: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("Couldn't load the video tools. Check the connection.");
  return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type }));
}

async function engine(onLog?: (line: string) => void): Promise<FFmpeg> {
  const lib: { FFmpeg: new () => FFmpeg } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ LIB);
  const ff = new lib.FFmpeg();
  if (onLog) ff.on("log", ({ message }) => onLog(message));
  await ff.load({
    coreURL: await toBlobURL(`${CORE}/ffmpeg-core.js`, "text/javascript"),
    wasmURL: await toBlobURL(`${CORE}/ffmpeg-core.wasm`, "application/wasm"),
  });
  return ff;
}

async function load(ff: FFmpeg, m: Media, log: string[]): Promise<boolean> {
  const data = m.file ? new Uint8Array(await m.file.arrayBuffer()) : new Uint8Array(await (await fetch(m.remote || m.url)).arrayBuffer());
  await ff.writeFile("src.mp4", data);
  log.length = 0;
  await ff.exec(["-hide_banner", "-i", "src.mp4"]).catch(() => {});
  return log.some((l) => /Stream #.*Audio:/.test(l));
}

async function layerPng(o: VideoOverlay): Promise<Uint8Array> {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  drawOverlay(c.getContext("2d")!, o, family, W, H);
  const blob = await new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("Couldn't draw the text."))), "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

export type RenderInput = { clip: Clip; media: Media; volume: number; layers: VideoOverlay[] };

export async function renderVideo({ clip, media, volume, layers }: RenderInput, onProgress: (pct: number) => void): Promise<File> {
  const log: string[] = [];
  const ff = await engine((l) => log.push(l));
  try {
    const total = clipLength(clip);
    onProgress(2);
    const sound = await load(ff, media, log);
    const portrait = media.w && media.h ? media.w / media.h < 0.7 : true;
    const fit = portrait
      ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`
      : `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`;

    const args = ["-ss", clip.start.toFixed(3), "-t", total.toFixed(3), "-i", "src.mp4"];
    const graph = [`[0:v]setpts=PTS-STARTPTS,${fit},setsar=1,fps=30[v_0]`];
    const shown = layers.filter((o) => o.text.trim());
    for (let k = 0; k < shown.length; k++) {
      const o = shown[k];
      await ff.writeFile(`layer${k}.png`, await layerPng(o));
      args.push("-i", `layer${k}.png`);
      graph.push(`[v_${k}][${k + 1}:v]overlay=0:0:enable='between(t,${(o.at ?? 0).toFixed(2)},${(o.until ?? total + 1).toFixed(2)})'[v_${k + 1}]`);
    }
    const audio = sound ? ["-map", "0:a", "-af", `volume=${volume.toFixed(2)}`, "-c:a", "aac", "-b:a", "128k"] : ["-an"];

    ff.on("progress", ({ time }) => {
      if (total > 0 && time > 0) onProgress(Math.min(99, 5 + Math.round((time / 1e6 / total) * 94)));
    });
    const code = await ff.exec([
      ...args,
      "-filter_complex", graph.join(";"),
      "-map", `[v_${shown.length}]`, ...audio,
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "26", "-pix_fmt", "yuv420p",
      "-movflags", "+faststart", "-t", total.toFixed(3), "out.mp4",
    ]);
    if (code !== 0) throw new Error("The video couldn't be put together here.");
    const out = await ff.readFile("out.mp4");
    onProgress(100);
    return new File([out as Uint8Array<ArrayBuffer>], `anonixx-${Date.now()}.mp4`, { type: "video/mp4" });
  } finally {
    ff.terminate();
  }
}

// The trimmed clip's sound as small mono audio, for auto-captions.
export async function speechTrack(clip: Clip, media: Media): Promise<Blob> {
  const log: string[] = [];
  const ff = await engine((l) => log.push(l));
  try {
    if (!(await load(ff, media, log))) throw new Error("This video has no sound to caption.");
    const code = await ff.exec(["-ss", clip.start.toFixed(3), "-t", clipLength(clip).toFixed(3), "-i", "src.mp4", "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", "speech.mp3"]);
    if (code !== 0) throw new Error("Couldn't pull the sound out for captions.");
    const out = await ff.readFile("speech.mp3");
    return new Blob([out as Uint8Array<ArrayBuffer>], { type: "audio/mpeg" });
  } finally {
    ff.terminate();
  }
}
