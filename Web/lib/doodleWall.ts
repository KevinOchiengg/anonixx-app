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
export type Wall = { main: string; soft: string; rgb: string; doodles: Doodle[]; flip: number[] };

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
        o: Math.round((0.1 + r() * 0.14) * 100) / 100,
        color,
        fill: r() < 0.08 ? `${color}1f` : "none",
        paths: ICONS[key],
        twinkle: soft && r() < 0.5,
      });
    }
  }
  return { ...pal, doodles, flip: SPLASH_FLIPS[Math.floor(r() * SPLASH_FLIPS.length)] };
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

/** Bar heights (0..1) for one frame: a low hairline buzz with sharp bursts that fade out on both
 *  sides. Louder voice = more bursts, taller ones. */
export function waveFrame(level: number, frame: number): number[] {
  const bursts = Array.from({ length: 3 + Math.round(level * 5) }, (_, b) => ({
    at: Math.floor(grain(b + 101, frame) * WAVE_BARS),
    peak: (0.4 + 0.6 * level ** 1.3) * (0.55 + 0.45 * grain(b + 201, frame)),
    reach: 1.5 + 3.5 * grain(b + 301, frame),
  }));
  return Array.from({ length: WAVE_BARS }, (_, i) => {
    let h = 0.03 + 0.07 * grain(i, frame);
    for (const { at, peak, reach } of bursts) {
      const d = Math.abs(i - at);
      h = Math.max(h, d === 0 ? peak : peak * Math.exp(-d / reach) * (0.5 + 0.5 * grain(i + at, frame)));
    }
    return Math.min(1, h);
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
