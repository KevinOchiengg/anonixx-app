// Turns a studio edit into one finished MP4 in the browser (ffmpeg.wasm): clips joined at their
// speeds, the look, text, stickers and captions burned in, voiceover mixed. Also pulls the
// edit's speech track for auto-captions.
import type { FFmpeg } from "@ffmpeg/ffmpeg";
import { drawOverlay } from "@/lib/coverFrame";
import { FILTERS, type FilterId, type VideoOverlay } from "@/lib/videoEdit";
import { clipLength, type Clip, type Media } from "./model";

// ffmpeg.wasm 0.12.15 is served from /public/ffmpeg (its worker has to be same-origin), the core from the CDN.
const LIB = "/ffmpeg/index.js";
const CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm";
const W = 720;
const H = 1280;

type Progress = (pct: number) => void;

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

async function bytes(m: Media): Promise<Uint8Array> {
  if (m.file) return new Uint8Array(await m.file.arrayBuffer());
  const r = await fetch(m.remote || m.url);
  if (!r.ok) throw new Error("Couldn't load a clip from the draft.");
  return new Uint8Array(await r.arrayBuffer());
}

// Which inputs carry sound: ffmpeg lists an "Audio:" stream for each that does.
async function withSound(ff: FFmpeg, names: string[], log: string[]): Promise<boolean[]> {
  const out: boolean[] = [];
  for (const n of names) {
    log.length = 0;
    await ff.exec(["-hide_banner", "-i", n]).catch(() => {});
    out.push(log.some((l) => /Stream #.*Audio:/.test(l)));
  }
  return out;
}

function clipChain(i: number, c: Clip, m: Media, sound: boolean, audioOnly = false) {
  const portrait = m.w && m.h ? m.w / m.h < 0.7 : true;
  const fit = portrait
    ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`
    : `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`;
  const len = clipLength(c).toFixed(3);
  const v = `[${i}:v]trim=start=${c.start}:end=${c.end},setpts=(PTS-STARTPTS)/${c.speed},${fit},setsar=1,fps=30[v${i}]`;
  const a = sound
    ? `[${i}:a]atrim=start=${c.start}:end=${c.end},asetpts=PTS-STARTPTS,atempo=${c.speed},aresample=44100,aformat=channel_layouts=stereo[a${i}]`
    : `anullsrc=channel_layout=stereo:sample_rate=44100,atrim=0:${len}[a${i}]`;
  return audioOnly ? [a] : [v, a];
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

async function writeClips(ff: FFmpeg, clips: Clip[], media: Media[]) {
  const names: string[] = [];
  const used = new Map<string, string>();
  for (const c of clips) {
    let n = used.get(c.media);
    if (!n) {
      const m = media.find((x) => x.id === c.media);
      if (!m) throw new Error("A clip is missing. Add it again.");
      n = `src${used.size}.mp4`;
      await ff.writeFile(n, await bytes(m));
      used.set(c.media, n);
    }
    names.push(n);
  }
  return names;
}

export type RenderInput = {
  clips: Clip[];
  media: Media[];
  filter: FilterId;
  volume: number;
  layers: VideoOverlay[];
  voice: { file?: Blob; url: string; remote?: string; volume: number } | null;
};

export async function renderVideo(input: RenderInput, onProgress: Progress): Promise<File> {
  const log: string[] = [];
  const ff = await engine((l) => log.push(l));
  try {
    const total = input.clips.reduce((n, c) => n + clipLength(c), 0);
    onProgress(2);
    const names = await writeClips(ff, input.clips, input.media);
    const sound = await withSound(ff, [...new Set(names)], log);
    const soundOf = (n: string) => sound[[...new Set(names)].indexOf(n)];

    const args: string[] = [];
    names.forEach((n) => args.push("-i", n));
    const graph: string[] = [];
    input.clips.forEach((c, i) => graph.push(...clipChain(i, c, input.media.find((m) => m.id === c.media)!, soundOf(names[i]))));
    graph.push(`${input.clips.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${input.clips.length}:v=1:a=1[vc][ac]`);

    const look = FILTERS.find((f) => f.id === input.filter)?.ff;
    graph.push(`[vc]${look || "null"}[v_0]`);

    let next = input.clips.length;
    let last = "v_0";
    const layers = input.layers.filter((o) => o.text.trim());
    for (let k = 0; k < layers.length; k++) {
      const o = layers[k];
      const png = `layer${k}.png`;
      await ff.writeFile(png, await layerPng(o));
      args.push("-i", png);
      const from = o.at ?? 0;
      const to = o.until ?? total + 1;
      graph.push(`[${last}][${next}:v]overlay=0:0:enable='between(t,${from.toFixed(2)},${to.toFixed(2)})'[v_${k + 1}]`);
      last = `v_${k + 1}`;
      next++;
    }

    graph.push(`[ac]volume=${input.volume.toFixed(2)}[a_own]`);
    let audio = "a_own";
    if (input.voice) {
      const vb = input.voice.file ? new Uint8Array(await input.voice.file.arrayBuffer()) : new Uint8Array(await (await fetch(input.voice.remote || input.voice.url)).arrayBuffer());
      await ff.writeFile("voice.webm", vb);
      args.push("-i", "voice.webm");
      graph.push(`[${next}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${input.voice.volume.toFixed(2)}[a_voice]`);
      graph.push(`[a_own][a_voice]amix=inputs=2:duration=first:normalize=0[a_mix]`);
      audio = "a_mix";
    }

    ff.on("progress", ({ time }) => {
      if (total > 0 && time > 0) onProgress(Math.min(99, 5 + Math.round((time / 1e6 / total) * 94)));
    });
    const code = await ff.exec([
      ...args,
      "-filter_complex", graph.join(";"),
      "-map", `[${last}]`, "-map", `[${audio}]`,
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "26", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-t", total.toFixed(3),
      "out.mp4",
    ]);
    if (code !== 0) throw new Error("The video couldn't be put together here.");
    const out = await ff.readFile("out.mp4");
    onProgress(100);
    return new File([out as Uint8Array<ArrayBuffer>], `anonixx-${Date.now()}.mp4`, { type: "video/mp4" });
  } finally {
    ff.terminate();
  }
}

// The edit's sound as small mono audio on the edited timeline, for auto-captions.
export async function speechTrack(clips: Clip[], media: Media[]): Promise<Blob> {
  const log: string[] = [];
  const ff = await engine((l) => log.push(l));
  try {
    const names = await writeClips(ff, clips, media);
    const uniq = [...new Set(names)];
    const sound = await withSound(ff, uniq, log);
    if (!sound.some(Boolean)) throw new Error("These clips have no sound to caption.");
    const args: string[] = [];
    names.forEach((n) => args.push("-i", n));
    const graph = clips.flatMap((c, i) => clipChain(i, c, media.find((m) => m.id === c.media)!, sound[uniq.indexOf(names[i])], true));
    graph.push(`${clips.map((_, i) => `[a${i}]`).join("")}concat=n=${clips.length}:v=0:a=1[a]`);
    const code = await ff.exec([...args, "-filter_complex", graph.join(";"), "-map", "[a]", "-ac", "1", "-ar", "16000", "-b:a", "48k", "speech.mp3"]);
    if (code !== 0) throw new Error("Couldn't pull the sound out for captions.");
    const out = await ff.readFile("speech.mp3");
    return new Blob([out as Uint8Array<ArrayBuffer>], { type: "audio/mpeg" });
  } finally {
    ff.terminate();
  }
}
