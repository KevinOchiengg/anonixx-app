// The audio drop's doodle wall: small line drawings packed edge to edge, shuffled per drop.
// App twin: Frontend/src/utils/doodleWall.js (keep the two in step).

export const WALL_W = 420;
export const WALL_H = 900;
const CELL = 58;
export const ICON_GRID = 64;

/** A four-point sparkle centred on 0,0 with arms of length 1. */
export const SPARKLE = "M0 -1 C0.08 -0.3 0.3 -0.08 1 0 C0.3 0.08 0.08 0.3 0 1 C-0.08 0.3 -0.3 0.08 -1 0 C-0.3 -0.08 -0.08 -0.3 0 -1 Z";

// Monoline drawings on a 64-unit grid: one colour, one line weight, no fills, only the lines that make the object.
const ICONS: Record<string, string[]> = {
  rose: [
    "M32 13 C36 13 38 16 37 19 C36 22 32 22 30 20 C28 18 29 15 32 14",
    "M32 10 C40 10 43 17 40 23 C37 28 28 28 25 23 C22 18 25 12 30 11",
    "M24 12 C18 15 17 24 21 29 C25 34 36 35 41 30 C45 26 46 19 43 14",
    "M21 29 C22 35 28 38 32 38 C36 38 42 35 43 29",
    "M28 38 L25 42 M32 38 L32 43 M36 38 L39 42",
    "M32 38 C31 46 33 52 31 61",
    "M31.6 47 L28.8 46 L31.6 45.4 M32.4 53.5 L35.2 52.4 L32.4 51.8",
    "M32 50 C37 46 44 46 47 49 C43 53 37 54 32 50 Z",
    "M31 57 C26 54 20 55 17 58 C21 61 27 61 31 57 Z",
  ],
  candle: [
    "M32 6 C36 12 38 16 37 20 C36 24 34 26 32 26 C30 26 28 24 27 20 C26 16 28 12 32 6 Z",
    "M32 13 C34 16 34.5 19 33.5 21 C33 22.5 31 22.5 30.5 21 C29.6 19 30 16 32 13 Z",
    "M32 26 L32 30",
    "M24 31 C24 29.5 40 29.5 40 31 C40 32.5 24 32.5 24 31 Z",
    "M24 31 L24 56 M40 31 L40 56",
    "M27 32.2 C27 36 26.5 38 27.2 40 C28 41.5 29 40 28.8 38 L28.8 32.5 M35 32.3 C35 35 35.6 36.5 36.4 36.8 C37.3 37 37.6 35.5 37.4 33.8 L37.4 32.2 M38.6 32 C38.6 40 39.4 43 40 44.5",
    "M18 56 C18 54 46 54 46 56 C46 60 18 60 18 56 Z",
  ],
  lips: [
    "M6 32 C12 26 18 22 24 22 C28 22 30 24 32 25.5 C34 24 36 22 40 22 C46 22 52 26 58 32",
    "M6 32 C14 42 22 46 32 46 C42 46 50 42 58 32",
    "M6 32 C14 34 22 35 27 34 C29.5 33.5 31 32.6 32 32.6 C33 32.6 34.5 33.5 37 34 C42 35 50 34 58 32",
  ],
  brokenBed: [
    "M6 52 V16 C6 12 14 12 14 16 V36 M6 24 H14 M6 30 H14",
    "M58 52 V28 C58 24.5 52 24.5 52 28 V37",
    "M14 32 L30 40 L34 40 L52 34",
    "M14 38 L30 47 L34 47 L52 40",
    "M15 31 C15 27 22 27 24 30.5 C24.5 33 16 34 15 31 Z",
    "M36 39.4 C40 39 44 41 46 45 C47 48 45 51 44 54 M40 40.2 C43 42 44 46 43 50",
    "M30 40 L32 43.5 L31 45 L33 47",
    "M30 47 L28 50 L29.8 52.6 L27.6 56 M34 47 L36 50 L34.4 52.8 L36.6 56",
    "M6 52 L5 57 M58 52 L59 57",
  ],
  wine: [
    "M20 6 C19 18 23 29 32 31 C41 29 45 18 44 6",
    "M20 6 C20 4 44 4 44 6 C44 8 20 8 20 6 Z",
    "M21.2 16 C22 25 26 30 32 30.6 C38 30 42 25 42.8 16 C40 17.4 24 17.4 21.2 16 Z",
    "M31 31 L31 52 M33 31 L33 52",
    "M20 56 C20 53 44 53 44 56 C44 58.5 20 58.5 20 56 Z",
    "M31 52 C29 53 26 53.5 23 54 M33 52 C35 53 38 53.5 41 54",
  ],
  cherry: [
    "M13 46 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0",
    "M33 48 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0",
    "M22 37 C24 26 30 16 38 8 M42 39 C41 28 40 18 38 8",
    "M38 8 C44 4 52 5 56 10 C51 14 43 14 38 8 Z",
  ],
  cuffs: [
    "M5 41 a11 11 0 1 0 22 0 a11 11 0 1 0 -22 0",
    "M8.5 41 a7.5 7.5 0 1 0 15 0 a7.5 7.5 0 1 0 -15 0",
    "M37 41 a11 11 0 1 0 22 0 a11 11 0 1 0 -22 0",
    "M40.5 41 a7.5 7.5 0 1 0 15 0 a7.5 7.5 0 1 0 -15 0",
    "M11 26 L21 26 L21 31 L11 31 Z M43 26 L53 26 L53 31 L43 31 Z",
    "M21 27 C22 22 26.5 21.5 27.3 24 C28 26.5 23.5 27.6 22.6 25.4 M27.4 22.4 C28.4 19.6 32.6 19.6 33 22.2 C33.4 24.6 28.6 25 27.6 22.8 M33 23.6 C34 21 38.2 21.2 38.6 23.8 C39 26.2 34.6 27.2 33.4 25 M38.8 25.4 C40 23.2 43 24 43 26",
  ],
  heart: [
    "M32 54 C14 42 8 32 10 22 C12 13 24 10 32 20 C40 10 52 13 54 22 C56 32 50 42 32 54 Z",
    "M4 46 L60 12",
    "M60 12 L53.6 12.8 M60 12 L57.2 17.8",
    "M4 46 L2.4 41.6 M4 46 L-0.4 47.8 M7.6 43.8 L6 39.4 M7.6 43.8 L3.2 45.6 M11.2 41.6 L9.6 37.2 M11.2 41.6 L6.8 43.4",
  ],
  peach: [
    "M32 15 C46 13 58 23 56 38 C54 52 42 60 32 58 C22 60 10 52 8 38 C6 23 18 13 32 15 Z",
    "M32 15 C27 25 27 45 32 58",
    "M32 15 C34 7 42 3 50 5 C47 12 40 16 32 15 Z",
    "M32 15 L30.5 9",
  ],
  eggplant: [
    "M44 12 C52 16 54 26 48 36 C42 46 30 56 18 57 C10 58 7 51 11 46 C16 40 26 38 32 30 C36 24 38 16 44 12 Z",
    "M44 12 C46 8 52 7 56 9 C53 12 49 14 46 15 Z M44 12 C40 13 37 16 36 20 C40 18 43 16 44 12 Z",
    "M47 10 L52 3.6 L54.6 4.4",
  ],
  penis: [
    "M25 44 L25 19 M39 44 L39 19",
    "M25 19 C25 11 39 11 39 19 C39 21.5 36 23 32 23 C28 23 25 21.5 25 19 Z",
    "M25.4 21 C28 24 36 24 38.6 21",
    "M32 12.6 L32 15.4",
    "M25 44 C18 44 15 50 17 55 C19 60 27 60 30 56 C31 54 32 52 32 50 M39 44 C46 44 49 50 47 55 C45 60 37 60 34 56 C33 54 32 52 32 50",
    "M32 49 L32 58.5",
  ],
  vulva: [
    "M32 7 C45 15 47 40 32 59 C17 40 19 15 32 7 Z",
    "M32 16 C37.5 22 38.5 36 32 49 C25.5 36 26.5 22 32 16 Z",
    "M32 13.5 C34.4 16 35 19.4 32 21.6 C29 19.4 29.6 16 32 13.5 Z",
    "M32 34 C33.6 37 33.6 40.4 32 43.4 C30.4 40.4 30.4 37 32 34 Z",
    "M27.6 25 C26.4 30 27 36 28.8 41 M36.4 25 C37.6 30 37 36 35.2 41",
  ],
  condom: [
    "M9 9 L10.916 10.4 L12.833 9 L14.75 10.4 L16.666 9 L18.583 10.4 L20.5 9 L22.416 10.4 L24.333 9 L26.25 10.4 L28.166 9 L30.083 10.4 L32 9 L33.916 10.4 L35.833 9 L37.75 10.4 L39.666 9 L41.583 10.4 L43.5 9 L45.416 10.4 L47.333 9 L49.25 10.4 L51.166 9 L53.083 10.4 L55 9 L53.6 10.916 L55 12.833 L53.6 14.75 L55 16.666 L53.6 18.583 L55 20.5 L53.6 22.416 L55 24.333 L53.6 26.25 L55 28.166 L53.6 30.083 L55 32 L53.6 33.916 L55 35.833 L53.6 37.75 L55 39.666 L53.6 41.583 L55 43.5 L53.6 45.416 L55 47.333 L53.6 49.25 L55 51.166 L53.6 53.083 L55 55 L53.083 53.6 L51.166 55 L49.25 53.6 L47.333 55 L45.416 53.6 L43.5 55 L41.583 53.6 L39.666 55 L37.75 53.6 L35.833 55 L33.916 53.6 L32 55 L30.083 53.6 L28.166 55 L26.25 53.6 L24.333 55 L22.416 53.6 L20.5 55 L18.583 53.6 L16.666 55 L14.75 53.6 L12.833 55 L10.916 53.6 L9 55 L10.4 53.083 L9 51.166 L10.4 49.25 L9 47.333 L10.4 45.416 L9 43.5 L10.4 41.583 L9 39.666 L10.4 37.75 L9 35.833 L10.4 33.916 L9 32 L10.4 30.083 L9 28.166 L10.4 26.25 L9 24.333 L10.4 22.416 L9 20.5 L10.4 18.583 L9 16.666 L10.4 14.75 L9 12.833 L10.4 10.916 L9 9",
    "M20 32 a12 12 0 1 0 24 0 a12 12 0 1 0 -24 0",
    "M25.5 32 a6.5 6.5 0 1 0 13 0 a6.5 6.5 0 1 0 -13 0",
    "M55 18 L50.5 20.5 L55 22",
  ],
  lock: [
    "M16 30 H48 V55 C48 58 46 60 43 60 H21 C18 60 16 58 16 55 Z",
    "M22 30 V22 C22 10 42 10 42 22 V30 M26 30 V22 C26 15 38 15 38 22 V30",
    "M32 51 C27 47 26 44 28 42 C29.5 40.5 31.5 41 32 43 C32.5 41 34.5 40.5 36 42 C38 44 37 47 32 51 Z",
    "M20 34 h0.01 M44 34 h0.01 M20 56 h0.01 M44 56 h0.01",
  ],
  moon: [
    "M38 6 A26 26 0 1 0 58 42 A21 21 0 1 1 38 6 Z",
    "M21 40 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0 M28 50 a2 2 0 1 0 4 0 a2 2 0 1 0 -4 0 M16.4 30 a1.6 1.6 0 1 0 3.2 0 a1.6 1.6 0 1 0 -3.2 0 M20.8 52 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0",
    "M50 12 L50 19 M46.5 15.5 L53.5 15.5 M57 26 L57 30 M55 28 L59 28",
  ],
  bra: [
    "M10 26 C10 34 16 40 24 40 C29 40 32 35 32 30 C26 24 18 22 10 26 Z",
    "M54 26 C54 34 48 40 40 40 C35 40 32 35 32 30 C38 24 46 22 54 26 Z",
    "M10 26.5 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 M32 26.5 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0 q1.8 -2.2 3.6 0",
    "M12 25.4 C13 17 16 11 19 6 M52 25.4 C51 17 48 11 45 6",
    "M10 34 C6 36 3.6 38 2.4 41 M54 34 C58 36 60.4 38 61.6 41",
    "M32 31 C29 28 27 29 28 31.5 C29 33 31 32 32 31 C33 32 35 33 36 31.5 C37 29 35 28 32 31 Z",
    "M31 32.4 L29.6 36 M33 32.4 L34.4 36",
  ],
  flame: [
    "M32 59 C21 59 15 51 17 42 C19 33 27 29 27 18 C36 23 40 30 39 37 C42 35 43.5 32 43.5 28 C49 34 50.5 42 47 49 C44 55 38.5 59 32 59 Z",
    "M32 54 C26 54 23 49 24.5 44 C26 39 30 37 30.5 31 C35 34 37 39 36 43 C38 42 39 40.5 39 38 C42 42 42 47 39.5 50.5 C37.5 53 35 54 32 54 Z",
  ],
  drop: [
    "M32 6 C40 18 48 28 48 38 A16 16 0 0 1 16 38 C16 28 24 18 32 6 Z",
    "M42 10 C44 13.5 46 16 45 18 C44 19.6 42 18.8 42.2 16.4 C42.4 14.6 42 12 42 10 Z",
  ],
  spark: [
    "M32 6 C33.4 20 44 30.6 58 32 C44 33.4 33.4 44 32 58 C30.6 44 20 33.4 6 32 C20 30.6 30.6 20 32 6 Z",
    "M32 18 C32.6 26 38 31.4 46 32 C38 32.6 32.6 38 32 46 C31.4 38 26 32.6 18 32 C26 31.4 31.4 26 32 18 Z",
  ],
  roseToy: [
    "M32 10 C42 10 48 17 47 26 C46 34 40 38 32 38 C24 38 18 34 17 26 C16 17 22 10 32 10 Z",
    "M32 14 C38 14 42 19 41 25 C40 30 36 32 32 32 C28 32 24 30 23 25 C22 19 26 14 32 14",
    "M28.4 23 a3.6 3.6 0 1 0 7.2 0 a3.6 3.6 0 1 0 -7.2 0",
    "M24 38 L26 56 C26 58.6 38 58.6 38 56 L40 38",
    "M29.4 47 a2.6 2.6 0 1 0 5.2 0 a2.6 2.6 0 1 0 -5.2 0",
    "M38.6 43 C44 40.6 48 42 50 45 C45 47.4 41 46.6 38.6 43 Z",
  ],
  dildo: [
    "M27 52 L27 21 C27 17 26 13.6 28 10.4 C29.6 7.4 34.4 7.4 36 10.4 C38 13.6 37 17 37 21 L37 52",
    "M27.4 17.6 C30 20.2 34 20.2 36.6 17.6",
    "M30 26 C31 32 29 38 30.6 45 M34.6 28 C33.6 33 35 38 34 43 M31 34 C32.4 34.4 33.4 35.4 34 37",
    "M20 55 C20 52 44 52 44 55 C44 59 20 59 20 55 Z",
    "M27 52 C24 52.2 22 53.2 21 54.4 M37 52 C40 52.2 42 53.2 43 54.4",
  ],
  bullet: [
    "M14 44 L40 18 C44 14 50 14 52.4 17.6 C54.6 21.4 52.6 25.6 48.6 29.6 L22.6 55.6 C19.4 58.8 13.6 58.8 11.4 55 C9.4 51.4 11 47 14 44 Z",
    "M36.4 21.6 L44.6 29.8",
    "M41.8 23.4 h0.01",
    "M48 34 C52 36 54 40 54 45 M51.6 31 C57 34 60 40 59.6 47 M16 12 C14 15 14 19 15.4 22 M12.4 9.6 C9 14 8.6 20 11 25",
  ],
  wand: [
    "M21.5 15 a10.5 10.5 0 1 0 21 0 a10.5 10.5 0 1 0 -21 0",
    "M27 24.6 C27.6 26.4 28 27.6 28 29 M37 24.6 C36.4 26.4 36 27.6 36 29",
    "M28 29 L28 57 C28 60.4 36 60.4 36 57 L36 29 Z",
    "M32 37 h0.01 M32 42 h0.01 M30.2 47.6 a1.8 1.8 0 1 0 3.6 0 a1.8 1.8 0 1 0 -3.6 0",
    "M16 8 C13 11.6 13 18.4 16 22 M48 8 C51 11.6 51 18.4 48 22 M11.6 5.4 C7.4 10.6 7.4 19.4 11.6 24.6 M52.4 5.4 C56.6 10.6 56.6 19.4 52.4 24.6",
  ],
};

// Drawn only on drops marked mature, which guests, crawlers and the store app never get.
const EXPLICIT = new Set(["penis", "vulva", "condom", "eggplant", "peach", "cuffs", "bra", "roseToy", "dildo", "bullet", "wand"]);
const STAR_EXPLICIT = ["penis", "vulva", "brokenBed", "rose", "candle", "roseToy", "dildo"];
const STAR_SAFE = ["brokenBed", "rose", "candle", "lips", "heart"];

const PALETTES = [
  { main: "#FF634A", soft: "#fbbf24", rgb: "255,99,74" },
  { main: "#ff5a86", soft: "#B36BFF", rgb: "255,90,134" },
  { main: "#ff3b5c", soft: "#ffb347", rgb: "255,59,92" },
  { main: "#FF634A", soft: "#ffb3c1", rgb: "255,99,74" },
];

export type Doodle = { x: number; y: number; s: number; r: number; o: number; color: string; paths: string[] };
export type Star = { x: number; y: number; size: number; o: number };
export type Sparkle = { x: number; y: number; s: number; o: number };
export type Wall = { main: string; soft: string; rgb: string; doodles: Doodle[]; flip: number[]; stars: Star[]; sparkles: Sparkle[] };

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
      doodles.push({
        x: Math.round(x + (r() - 0.5) * 10),
        y: Math.round(y + (r() - 0.5) * 10),
        s: 38 + Math.floor(r() * 16),
        r: Math.round((r() - 0.5) * 50),
        o: Math.round((0.12 + r() * 0.12) * 100) / 100,
        color: pal.main,
        paths: ICONS[key],
      });
    }
  }
  const flip = SPLASH_FLIPS[Math.floor(r() * SPLASH_FLIPS.length)];
  // A sky of coral stars, like the sign-up page: tiny dots and a few four-point sparkles.
  const stars = Array.from({ length: 40 }, () => ({
    x: Math.round(r() * WALL_W), y: Math.round(r() * WALL_H), size: Math.round((0.6 + r() * 1.8) * 10) / 10, o: Math.round((0.15 + r() * 0.45) * 100) / 100,
  }));
  const sparkles = Array.from({ length: 6 }, () => ({
    x: Math.round(20 + r() * (WALL_W - 40)), y: Math.round(40 + r() * (WALL_H - 120)), s: Math.round(8 + r() * 9), o: Math.round((0.35 + r() * 0.35) * 100) / 100,
  }));
  return { ...pal, doodles, flip, stars, sparkles };
}

// Coral paint splashes from the sign-up background (Web/public/bg-drops.svg), drawn over the wall.
export const SPLASH_W = 400;
export const SPLASH_H = 820;
export const SPLASHES: { line: boolean; o: number; d: string }[] = [
  { line: false, o: 0.3, d: "M363.3,85.9 Q341.9,86.9 355.5,110.4 Q334.5,92.5 330.0,117.6 Q324.8,94.2 311.3,102.2 Q316.1,88.0 301.8,85.0 Q314.7,77.3 304.7,65.4 Q321.4,69.7 317.8,46.5 Q330.0,61.9 340.3,51.6 Q339.1,69.1 364.0,60.4 Q348.6,76.7 363.3,85.9Z" },
  { line: false, o: 0.3, d: "M272.7 51.9 a3.9 3.9 0 1 0 7.8 0 a3.9 3.9 0 1 0 -7.8 0" },
  { line: false, o: 0.3, d: "M396.9 100.9 a2.3 2.3 0 1 0 4.6 0 a2.3 2.3 0 1 0 -4.6 0" },
  { line: false, o: 0.3, d: "M360.4 121.8 a2.3 2.3 0 1 0 4.6 0 a2.3 2.3 0 1 0 -4.6 0" },
  { line: false, o: 0.26, d: "M80.1,162.7 Q66.9,170.7 76.4,180.0 Q64.6,177.1 62.2,187.2 Q57.4,177.7 49.8,180.4 Q53.8,172.3 44.2,168.4 Q52.7,165.5 50.3,155.0 Q59.1,162.7 66.1,151.7 Q65.5,164.4 80.1,162.7Z" },
  { line: false, o: 0.26, d: "M47.5 203.6 a1.6 1.6 0 1 0 3.2 0 a1.6 1.6 0 1 0 -3.2 0" },
  { line: false, o: 0.26, d: "M59.8 202.4 a1.4 1.4 0 1 0 2.8 0 a1.4 1.4 0 1 0 -2.8 0" },
  { line: false, o: 0.38, d: "M368.3,307.1 Q359.5,304.5 358.8,310.4 Q355.2,306.1 351.1,308.5 Q352.0,303.1 342.9,303.5 Q351.6,299.4 345.6,294.0 Q353.4,296.6 352.6,287.4 Q356.8,294.3 362.2,289.2 Q360.7,296.4 366.6,297.2 Q361.6,300.7 368.3,307.1Z" },
  { line: false, o: 0.38, d: "M337.6 288.2 a0.9 0.9 0 1 0 1.8 0 a0.9 0.9 0 1 0 -1.8 0" },
  { line: false, o: 0.38, d: "M368.1 279.5 a0.9 0.9 0 1 0 1.8 0 a0.9 0.9 0 1 0 -1.8 0" },
  { line: true, o: 0.17, d: "M97.9,360.0 Q66.4,364.7 89.8,387.5 Q63.5,375.8 68.3,410.2 Q52.0,380.8 40.2,396.2 Q41.7,374.2 14.8,387.1 Q37.8,364.6 10.2,360.0 Q36.8,355.1 24.0,339.6 Q43.1,347.7 37.1,314.3 Q52.0,344.3 63.5,324.5 Q62.3,345.8 92.6,330.5 Q66.6,355.3 97.9,360.0Z" },
  { line: false, o: 0.22, d: "M316.9,455.6 Q303.8,456.0 309.2,472.8 Q297.4,460.7 289.2,475.2 Q290.7,456.9 277.6,460.6 Q287.0,451.2 270.5,443.2 Q287.0,443.1 286.8,434.0 Q294.9,441.7 301.0,431.4 Q301.2,443.2 315.1,439.0 Q305.9,448.7 316.9,455.6Z" },
  { line: false, o: 0.22, d: "M292.0 480.0 a1.6 1.6 0 1 0 3.2 0 a1.6 1.6 0 1 0 -3.2 0" },
  { line: false, o: 0.22, d: "M267.2 478.4 a2.3 2.3 0 1 0 4.6 0 a2.3 2.3 0 1 0 -4.6 0" },
  { line: false, o: 0.22, d: "M280.3 414.6 a1.8 1.8 0 1 0 3.6 0 a1.8 1.8 0 1 0 -3.6 0" },
  { line: false, o: 0.34, d: "M106.9,557.9 Q96.7,561.5 104.0,571.4 Q94.4,566.2 90.6,576.3 Q88.6,565.8 81.1,567.3 Q86.3,560.8 81.3,556.6 Q87.4,555.7 88.1,549.8 Q92.4,555.1 98.1,549.7 Q96.3,557.1 106.9,557.9Z" },
  { line: false, o: 0.34, d: "M81.1 576.3 a0.6 0.6 0 1 0 1.2 0 a0.6 0.6 0 1 0 -1.2 0" },
  { line: false, o: 0.34, d: "M102.6 576.1 a0.9 0.9 0 1 0 1.8 0 a0.9 0.9 0 1 0 -1.8 0" },
  { line: true, o: 0.12, d: "M374.3,633.9 Q358.8,634.8 369.3,661.4 Q345.8,636.9 341.9,662.3 Q335.3,639.0 317.4,658.8 Q327.2,632.1 289.9,645.6 Q315.5,624.6 292.9,615.4 Q320.8,612.3 309.9,596.2 Q329.9,605.7 325.6,578.0 Q339.2,601.2 353.3,565.8 Q349.0,604.5 366.8,594.6 Q361.9,608.8 387.9,610.9 Q357.8,621.8 374.3,633.9Z" },
  { line: false, o: 0.19, d: "M187.4,682.7 Q169.7,690.8 185.5,701.9 Q170.1,700.1 173.8,719.6 Q161.1,702.9 153.7,713.7 Q153.5,699.3 141.0,703.3 Q147.1,693.4 131.9,687.5 Q147.9,684.4 142.0,672.0 Q155.5,680.3 157.2,658.2 Q163.7,676.2 178.6,663.4 Q171.0,682.3 187.4,682.7Z" },
  { line: false, o: 0.19, d: "M180.0 642.8 a1.6 1.6 0 1 0 3.2 0 a1.6 1.6 0 1 0 -3.2 0" },
  { line: false, o: 0.19, d: "M114.5 685.1 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0" },
  { line: false, o: 0.19, d: "M200.6 697.5 a1.7 1.7 0 1 0 3.4 0 a1.7 1.7 0 1 0 -3.4 0" },
  { line: false, o: 0.29, d: "M66.1,771.6 Q55.6,773.9 58.4,782.4 Q50.5,778.1 46.2,790.5 Q44.1,777.5 36.1,780.0 Q41.9,771.9 33.6,768.7 Q42.4,767.1 38.8,759.1 Q45.7,762.8 49.7,750.2 Q51.8,762.7 60.6,759.4 Q55.3,767.7 66.1,771.6Z" },
  { line: false, o: 0.29, d: "M53.8 747.6 a1.4 1.4 0 1 0 2.8 0 a1.4 1.4 0 1 0 -2.8 0" },
  { line: false, o: 0.29, d: "M73.2 753.0 a1.5 1.5 0 1 0 3.0 0 a1.5 1.5 0 1 0 -3.0 0" },
  { line: false, o: 0.36, d: "M307.7,786.5 Q301.6,783.5 299.7,791.6 Q298.1,783.7 290.7,787.0 Q294.9,781.0 290.6,777.6 Q296.8,777.3 294.9,768.7 Q300.1,775.2 303.9,772.4 Q303.0,777.7 308.3,778.3 Q305.0,781.3 307.7,786.5Z" },
  { line: false, o: 0.36, d: "M304.1 766.1 a1.0 1.0 0 1 0 2.0 0 a1.0 1.0 0 1 0 -2.0 0" },
  { line: false, o: 0.36, d: "M317.6 777.7 a0.7 0.7 0 1 0 1.4 0 a0.7 0.7 0 1 0 -1.4 0" },
  { line: false, o: 0.36, d: "M217.6,240.0 Q212.4,241.4 212.8,244.9 Q210.0,243.8 206.0,246.9 Q207.2,241.6 201.0,240.0 Q207.3,238.4 205.6,232.4 Q210.0,236.4 213.2,234.5 Q212.5,238.6 217.6,240.0Z" },
  { line: false, o: 0.36, d: "M206.4 250.8 a0.6 0.6 0 1 0 1.2 0 a0.6 0.6 0 1 0 -1.2 0" },
  { line: false, o: 0.36, d: "M208.9 252.2 a0.4 0.4 0 1 0 0.8 0 a0.4 0.4 0 1 0 -0.8 0" },
  { line: false, o: 0.29, d: "M241.4,543.4 Q234.2,542.6 233.4,548.0 Q230.7,543.5 224.4,546.4 Q228.6,540.6 222.6,536.6 Q229.7,537.2 230.5,531.7 Q233.2,536.6 236.9,535.9 Q235.5,539.4 241.4,543.4Z" },
  { line: false, o: 0.29, d: "M235.8 550.3 a0.8 0.8 0 1 0 1.6 0 a0.8 0.8 0 1 0 -1.6 0" },
  { line: false, o: 0.29, d: "M237.8 552.4 a0.8 0.8 0 1 0 1.6 0 a0.8 0.8 0 1 0 -1.6 0" },
];
export const SPLASH_FLIPS = [[1, 1], [-1, 1], [1, -1], [-1, -1]];

export const WAVE_BARS = 86;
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

/** Bar heights (0..1) at `t` seconds, straight from the sound: the middle bar is the voice right now and
 *  each bar further out is a moment earlier, so every beat lands in the middle and travels outward. */
export function waveFrame(envelope: string | null | undefined, t: number): number[] {
  const half = (WAVE_BARS - 1) / 2;
  return Array.from({ length: WAVE_BARS }, (_, i) => {
    const d = Math.abs(i - half);
    const at = t - Math.round(d) * STEP;
    const v = at < 0 ? 0 : levelAt(envelope, at);
    const taper = (1 - d / (half + 1)) ** 1.6;   // narrows to a sharp point at both ends
    const texture = 0.82 + 0.18 * grain(i, 7);
    return Math.max(0.03, Math.min(1, v ** 2.2 * taper * texture));
  });
}

const WAVE_STOPS = [[143, 209, 79], [255, 178, 26], [255, 122, 26], [255, 59, 48], [255, 31, 107]];

/** Green in the middle through yellow, orange and red to pink at both ends; bars not played yet are faint. */
export function waveColor(i: number, alpha = 1): string {
  const x = Math.abs((i / (WAVE_BARS - 1)) * 2 - 1) * (WAVE_STOPS.length - 1);
  const k = Math.min(WAVE_STOPS.length - 2, Math.floor(x));
  const f = x - k;
  const [r, g, b] = WAVE_STOPS[k].map((v, j) => Math.round(v * (1 - f) + WAVE_STOPS[k + 1][j] * f));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const UNPLAYED_ALPHA = 0.3;

/** Where the voice is loudest for about two seconds, as 0..1 of the clip; null without an envelope. */
export function bestMoment(envelope: string | null | undefined): number | null {
  const n = envelope?.length ?? 0;
  const win = 20;
  if (!envelope || n < win * 2) return null;
  const v = (i: number) => parseInt(envelope[i], 36);
  let sum = 0;
  for (let i = 0; i < win; i++) sum += v(i);
  let best = sum;
  let at = 0;
  for (let i = win; i < n; i++) {
    sum += v(i) - v(i - win);
    if (sum > best) { best = sum; at = i - win + 1; }
  }
  return (at + win / 2) / n;
}

export type Caption = { s: number; e: number; t: string };

/** The subtitle line playing at `t` seconds. */
export function captionAt(captions: Caption[] | null | undefined, t: number): string {
  return captions?.find((c) => t >= c.s && t <= c.e)?.t ?? "";
}

export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
