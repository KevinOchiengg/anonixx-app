// The audio drop's doodle wall: small line drawings packed edge to edge, shuffled per drop.
// App twin: Frontend/src/utils/doodleWall.js (keep the two in step).

export const WALL_W = 420;
export const WALL_H = 900;
const CELL = 40;

const circ = (cx: number, cy: number, r: number) => `M${cx - r} ${cy} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0`;

const ICONS: Record<string, string[]> = {
  penis: ["M9.6 16 V6.5 C9.6 3 14.4 3 14.4 6.5 V16", "M9.6 7.4 C11 8.4 13 8.4 14.4 7.4", circ(8.6, 18.6, 3), circ(15.4, 18.6, 3)],
  vulva: ["M12 2.5 C17 7 17 17 12 21.5 C7 17 7 7 12 2.5 Z", "M12 6.5 C13.5 9.5 13.5 14.5 12 17.5 C10.5 14.5 10.5 9.5 12 6.5 Z"],
  condom: ["M5 5 H19 V19 H5 Z", circ(12, 12, 4.2), circ(12, 12, 2.2)],
  eggplant: ["M15.5 5 C19 7 19.5 12 16 16.5 C13 20.5 7.5 21.5 5 19 C2.5 16.5 4 12 8.5 9 C11 7.3 12.5 5.5 15.5 5 Z", "M15.5 5 L17 2.5", "M14 5.6 C15.6 6.8 17.6 7 19 6.4"],
  peach: ["M12 6 C17 6 20 9.5 20 13.5 C20 18 16 21 12 21 C8 21 4 18 4 13.5 C4 9.5 7 6 12 6 Z", "M12 6 C11 10 11 16 12 21", "M12 6 C13 3.5 15.5 2.5 18 3 C16.5 5 14.5 6 12 6 Z"],
  cuffs: [circ(7, 15, 4.2), circ(17, 15, 4.2), "M10 11.6 C11 9 13 9 14 11.6", "M7 10.8 V8.8 M17 10.8 V8.8"],
  bra: ["M2 8 C4 8 5 9 6 10 C7.5 14 11 14 12 11 C13 14 16.5 14 18 10 C19 9 20 8 22 8", "M6 10 C6.5 7 8 5 9 4", "M18 10 C17.5 7 16 5 15 4"],
  brokenBed: ["M2 6 V18", "M22 9 V18", "M2 11 H10 L12 14.5", "M12 14.5 L14 11 H22", "M4 9.2 H8", "M10.6 19 L12 17 L13.4 19", "M2 15 H9 M15 15 H22"],
  rose: ["M12 4 C15 4 15.5 8 12.5 8.5 C9.5 9 9.3 5.6 11.6 5.4", "M12 4 C7 4 6.5 11 12 11.5 C17.5 12 18 4.5 14 3.4", "M12 11.5 V21", "M12 16 C10 14.4 8 14.8 7.6 16.4 C9.4 17.2 11 16.8 12 16"],
  candle: ["M12 2.5 C14 5 14 7 12 8.4 C10 7 10 5 12 2.5 Z", "M12 8.4 V10", "M9 10 H15 V20 H9 Z", "M6 21 H18"],
  lips: ["M2.5 12 C6 7.5 9.5 7.5 12 10 C14.5 7.5 18 7.5 21.5 12 C18 16.5 6 16.5 2.5 12 Z", "M2.5 12 C9 13 15 13 21.5 12"],
  heart: ["M12 20 C4 14.5 2.5 10.5 4.2 7.4 C6 4.2 10 4.6 12 7.6 C14 4.6 18 4.2 19.8 7.4 C21.5 10.5 20 14.5 12 20 Z"],
  wine: ["M7.5 3 H16.5 C17 9 14.8 12 12 12.4 C9.2 12 7 9 7.5 3 Z", "M12 12.4 V20", "M8.5 21 H15.5", "M7.8 7 H16.2"],
  drop: ["M12 3 C15 8 18 11.5 18 15 A6 6 0 0 1 6 15 C6 11.5 9 8 12 3 Z"],
  flame: ["M12 21 C7.5 21 5.5 17.5 6.5 14 C7.4 11 10 9.5 10 6 C13.5 8 15 10.5 14.6 13 C15.8 12.2 16.4 11 16.4 9.6 C18.5 12 19 15 17.6 17.6 C16.5 19.8 14.5 21 12 21 Z"],
  cherry: [circ(7.5, 17, 3.5), circ(16.5, 17.5, 3.5), "M7.5 13.5 C9 8 11.5 5 15 3", "M16.5 14 C15.6 9 15.2 6 15 3", "M15 3 C17 2.5 19.5 3.5 20 5 C18 5.6 16 5 15 3 Z"],
  lock: ["M7 11 H17 V20 H7 Z", "M9 11 V8 A3 3 0 0 1 15 8 V11", "M12 14.5 V16.5"],
  moon: ["M15 3.5 A8.5 8.5 0 1 0 20.5 15 A7 7 0 1 1 15 3.5 Z"],
  spark: ["M12 3 C12.6 8.5 15.5 11.4 21 12 C15.5 12.6 12.6 15.5 12 21 C11.4 15.5 8.5 12.6 3 12 C8.5 11.4 11.4 8.5 12 3 Z"],
};

// Drawn only on drops marked mature, which guests, crawlers and the store app never get.
const EXPLICIT = new Set(["penis", "vulva", "condom", "eggplant", "peach", "cuffs", "bra"]);
const STAR_EXPLICIT = ["penis", "vulva", "brokenBed", "rose", "candle"];
const STAR_SAFE = ["brokenBed", "rose", "candle", "lips", "heart"];

const PALETTES = [
  { main: "#FF634A", soft: "#fbbf24", rgb: "255,99,74" },
  { main: "#ff5a86", soft: "#B36BFF", rgb: "255,90,134" },
  { main: "#ff3b5c", soft: "#ffb347", rgb: "255,59,92" },
  { main: "#FF634A", soft: "#ffb3c1", rgb: "255,99,74" },
];

export type Doodle = { x: number; y: number; s: number; r: number; o: number; color: string; fill: string; paths: string[]; twinkle: boolean };
export type Wall = { main: string; soft: string; rgb: string; doodles: Doodle[] };

function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildWall(seed: string, explicit: boolean): Wall {
  const r = rng(seed);
  const pal = PALETTES[Math.floor(r() * PALETTES.length)];
  const keys = Object.keys(ICONS).filter((k) => explicit || !EXPLICIT.has(k));
  const deck = keys.map((k) => [r(), k] as const).sort((a, b) => a[0] - b[0]).map(([, k]) => k);
  const star = explicit ? STAR_EXPLICIT : STAR_SAFE;
  const doodles: Doodle[] = [];
  let n = 0;
  for (let y = 0; y < WALL_H; y += CELL) {
    for (let x = ((y / CELL) % 2) * (CELL / 2) - CELL / 2; x < WALL_W; x += CELL) {
      const key = r() < 0.34 ? star[Math.floor(r() * star.length)] : deck[n++ % deck.length];
      const soft = r() < 0.22;
      const color = soft ? pal.soft : pal.main;
      doodles.push({
        x: Math.round(x + (r() - 0.5) * 12),
        y: Math.round(y + (r() - 0.5) * 12),
        s: 20 + Math.floor(r() * 12),
        r: Math.round((r() - 0.5) * 70),
        o: Math.round((0.28 + r() * 0.34) * 100) / 100,
        color,
        fill: r() < 0.08 ? `${color}33` : "none",
        paths: ICONS[key],
        twinkle: soft && r() < 0.5,
      });
    }
  }
  return { ...pal, doodles };
}

export const WAVE_BARS = 76;
const STEP = 0.1;

const grain = (i: number, k: number) => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** 0..1 loudness at `t` seconds, from the server's envelope; a gentle made-up swell while it's missing. */
export function levelAt(envelope: string | null | undefined, t: number): number {
  if (envelope) {
    const i = Math.min(envelope.length - 1, Math.max(0, Math.floor(t / STEP)));
    return parseInt(envelope[i], 36) / 35;
  }
  return 0.35 + 0.2 * Math.max(0, Math.sin(t * 1.85)) + 0.15 * grain(Math.floor(t * 6), 3);
}

/** Bar heights (0..1) for one frame: thin, spiky, taller as the voice gets louder. */
export function waveFrame(level: number, frame: number): number[] {
  return Array.from({ length: WAVE_BARS }, (_, i) => {
    const hump = 0.35 + 0.65 * Math.sin((i / (WAVE_BARS - 1)) * Math.PI);
    const spike = grain(i, frame) < 0.14 ? 1 : 0.12 + 0.6 * grain(i + 31, frame);
    return Math.max(0.03, hump * Math.max(0.18, level) * spike);
  });
}

export function waveColor(wall: Wall, i: number): string {
  const f = Math.abs((i / (WAVE_BARS - 1)) * 2 - 1);
  const p = (h: string, o: number) => parseInt(h.slice(o, o + 2), 16);
  const c = (o: number) => Math.round(p(wall.soft, o) * (1 - f) + p(wall.main, o) * f);
  return `rgb(${c(1)},${c(3)},${c(5)})`;
}
