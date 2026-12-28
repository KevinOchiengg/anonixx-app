import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { wordmark } from "@/components/Wordmark";

// The 1200×630 share cards of single drops (/og/drop/[id]). The site's own picture is in siteCard.ts.
export const OG_SIZE = { width: 1200, height: 630 };

export const BLUR = { media: 18, text: 30 } as const;

// One card at a time with no libvips cache: bots fetch many cards at once and each render holds large buffers.
sharp.concurrency(1);
sharp.cache(false);
const MAX_INPUT_PIXELS = 40_000_000;

let queue: Promise<unknown> = Promise.resolve();
export function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

const font = (file: string) => readFile(path.join(process.cwd(), "assets/fonts", file));
let loaded: Promise<ConstructorParameters<typeof ImageResponse>[1]> | undefined;
function options() {
  loaded ??= Promise.all([font("DMSans_500Medium.ttf"), font("DMSans_700Bold.ttf"), font("Fraunces_600SemiBold_Italic.ttf")])
    .then(([medium, bold, serif]) => ({
      ...OG_SIZE,
      fonts: [
        { name: "DM Sans", data: medium, weight: 500 as const, style: "normal" as const },
        { name: "DM Sans", data: bold, weight: 700 as const, style: "normal" as const },
        { name: "Fraunces", data: serif, weight: 600 as const, style: "italic" as const },
      ],
    }));
  return loaded;
}

// The same soft lights as the end of our videos.
function Lights({ strength = 1 }: { strength?: number }) {
  const light = (rgb: string, alpha: number, size: number, at: React.CSSProperties) => (
    <div style={{ position: "absolute", display: "flex", width: size, height: size, ...at,
      background: `radial-gradient(circle at 50% 50%, rgba(${rgb},${alpha * strength}) 0%, rgba(${rgb},0) 70%)` }} />
  );
  return (
    <div style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", display: "flex", overflow: "hidden" }}>
      {light("255,99,74", 0.55, 760, { right: -200, bottom: -330 })}
      {light("150,40,70", 0.5, 720, { left: -260, bottom: -260 })}
      {light("52,74,150", 0.45, 700, { right: -40, top: -360 })}
    </div>
  );
}

export async function ogCard(quote: string | null) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between",
          padding: "72px 80px", position: "relative", background: "#0b0f18", color: "#FFFFFF", fontFamily: "DM Sans",
        }}
      >
        <Lights />
        <div style={{ display: "flex" }}>{wordmark(34)}</div>
        {quote ? (
          <div style={{ display: "flex", fontSize: quote.length > 110 ? 48 : 60, lineHeight: 1.25, fontStyle: "italic" }}>
            “{quote}”
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontFamily: "Fraunces", fontStyle: "italic", fontSize: 112, lineHeight: 1.1 }}>Where secrets meet.</div>
          </div>
        )}
        <div style={{ display: "flex", fontSize: 32, fontWeight: 500, color: "#D5D5DE" }}>
          {quote ? "Someone confessed this on Anonixx. No name. No trace." : "Anonymous confessions. Link up only if you both want to."}
        </div>
      </div>
    ),
    await options(),
  );
}

async function blurred(source: Buffer, sigma: number): Promise<string> {
  const png = await sharp(source, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "none" })
    .resize(OG_SIZE.width, OG_SIZE.height, { fit: "cover" })
    .blur(sigma)
    .modulate({ brightness: 0.75 })
    .png()
    .toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

/** A drop's share card: its media or text, blurred beyond reading, with an invitation to open it. */
export async function blurredDropCard(source: Buffer, sigma: number = BLUR.media) {
  const background = await blurred(source, sigma);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", color: "#fff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={background} width={OG_SIZE.width} height={OG_SIZE.height} alt="" style={{ position: "absolute", top: 0, left: 0 }} />
        <div style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", display: "flex", background: "rgba(11,15,24,0.35)" }} />
        <Lights strength={1.1} />
        <div
          style={{
            position: "absolute", top: 0, left: 0, width: "100%", height: "100%",
            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          }}
        >
          {/* Chat apps crop the card to a centre square, so everything stays inside it. */}
          <div style={{ display: "flex" }}>{wordmark(46)}</div>
          <div style={{ display: "flex", marginTop: 16, fontFamily: "DM Sans", fontSize: 60, fontWeight: 700 }}>Be alone for this 🤫</div>
          <div style={{ display: "flex", marginTop: 14, fontFamily: "Fraunces", fontStyle: "italic", fontSize: 38 }}>Where secrets meet.</div>
        </div>
      </div>
    ),
    await options(),
  );
}
