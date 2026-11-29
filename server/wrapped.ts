import { deflateSync } from "node:zlib";
import type { ListeningStatsDTO } from "@shared/types";

const WIDTH = 960;
const HEIGHT = 540;

// Compact 5x7 uppercase + lowercase + digits + punctuation bitmap font (each row is 5 bits, MSB left)
const FONT_5X7: Record<string, number[]> = {
  " ": [0, 0, 0, 0, 0, 0, 0],
  "!": [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
  "#": [0x0a, 0x1f, 0x0a, 0x0a, 0x1f, 0x0a, 0x00],
  "%": [0x19, 0x19, 0x02, 0x04, 0x08, 0x13, 0x13],
  "&": [0x0c, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0d],
  "'": [0x04, 0x04, 0x08, 0x00, 0x00, 0x00, 0x00],
  "(": [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ")": [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  "+": [0x00, 0x04, 0x04, 0x1f, 0x04, 0x04, 0x00],
  ",": [0x00, 0x00, 0x00, 0x00, 0x04, 0x04, 0x08],
  "-": [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  ".": [0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x0c],
  "/": [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
  ":": [0x00, 0x0c, 0x0c, 0x00, 0x0c, 0x0c, 0x00],
  "|": [0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  "0": [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  "1": [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  "2": [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
  "3": [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  "4": [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  "5": [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  "6": [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  "7": [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  "8": [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  "9": [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  a: [0x00, 0x00, 0x0e, 0x01, 0x0f, 0x11, 0x0f],
  b: [0x10, 0x10, 0x1e, 0x11, 0x11, 0x11, 0x1e],
  c: [0x00, 0x00, 0x0e, 0x11, 0x10, 0x11, 0x0e],
  d: [0x01, 0x01, 0x0f, 0x11, 0x11, 0x11, 0x0f],
  e: [0x00, 0x00, 0x0e, 0x11, 0x1f, 0x10, 0x0e],
  f: [0x06, 0x08, 0x1c, 0x08, 0x08, 0x08, 0x08],
  g: [0x00, 0x0f, 0x11, 0x11, 0x0f, 0x01, 0x0e],
  h: [0x10, 0x10, 0x1e, 0x11, 0x11, 0x11, 0x11],
  i: [0x04, 0x00, 0x0c, 0x04, 0x04, 0x04, 0x0e],
  j: [0x02, 0x00, 0x06, 0x02, 0x02, 0x12, 0x0c],
  k: [0x10, 0x10, 0x12, 0x14, 0x18, 0x14, 0x12],
  l: [0x0c, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  m: [0x00, 0x00, 0x1a, 0x15, 0x15, 0x15, 0x11],
  n: [0x00, 0x00, 0x1e, 0x11, 0x11, 0x11, 0x11],
  o: [0x00, 0x00, 0x0e, 0x11, 0x11, 0x11, 0x0e],
  p: [0x00, 0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10],
  q: [0x00, 0x0f, 0x11, 0x11, 0x0f, 0x01, 0x01],
  r: [0x00, 0x00, 0x16, 0x19, 0x10, 0x10, 0x10],
  s: [0x00, 0x00, 0x0f, 0x10, 0x0e, 0x01, 0x1e],
  t: [0x08, 0x08, 0x1e, 0x08, 0x08, 0x09, 0x06],
  u: [0x00, 0x00, 0x11, 0x11, 0x11, 0x11, 0x0f],
  v: [0x00, 0x00, 0x11, 0x11, 0x11, 0x0a, 0x04],
  w: [0x00, 0x00, 0x11, 0x11, 0x15, 0x15, 0x0a],
  x: [0x00, 0x00, 0x11, 0x0a, 0x04, 0x0a, 0x11],
  y: [0x00, 0x11, 0x11, 0x11, 0x0f, 0x01, 0x0e],
  z: [0x00, 0x00, 0x1f, 0x02, 0x04, 0x08, 0x1f],
  "?": [0x0e, 0x11, 0x02, 0x04, 0x04, 0x00, 0x04],
  "@": [0x0e, 0x11, 0x17, 0x15, 0x17, 0x10, 0x0e],
  "_": [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f],
};

function sanitizeAscii(text: string, maxChars: number): string {
  const normalized = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const base = normalized || "Track";
  if (base.length <= maxChars) return base;
  return `${base.slice(0, Math.max(1, maxChars - 3)).trim()}...`;
}

export function formatListeningHours(ms: number): string {
  const mins = Math.round(Math.max(0, ms) / 60_000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcInput = Buffer.concat([typeBuf, Buffer.from(data)]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, Buffer.from(data), crcBuf]);
}

function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const dst = y * (stride + 1);
    raw[dst] = 0; // filter type 0 (None)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), dst + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
}

class PixelCanvas {
  readonly data: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number
  ) {
    this.data = new Uint8Array(width * height * 4);
  }

  blendPixel(x: number, y: number, r: number, g: number, b: number, a: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || a <= 0) return;
    const idx = (y * this.width + x) * 4;
    if (a >= 1) {
      this.data[idx] = r;
      this.data[idx + 1] = g;
      this.data[idx + 2] = b;
      this.data[idx + 3] = 255;
      return;
    }
    const inv = 1 - a;
    this.data[idx] = Math.round(r * a + this.data[idx] * inv);
    this.data[idx + 1] = Math.round(g * a + this.data[idx + 1] * inv);
    this.data[idx + 2] = Math.round(b * a + this.data[idx + 2] * inv);
    this.data[idx + 3] = 255;
  }

  fillBackground(): void {
    for (let y = 0; y < this.height; y++) {
      const ty = y / this.height;
      for (let x = 0; x < this.width; x++) {
        const tx = x / this.width;
        // Deep slate/AMOLED base gradient
        let r = 10 + 10 * tx;
        let g = 11 + 6 * ty;
        let b = 18 + 14 * (1 - tx * 0.5);

        // Top-right Cadence crimson glow
        const dx1 = (x - this.width * 0.86) / 340;
        const dy1 = (y - this.height * 0.14) / 260;
        const d1 = Math.max(0, 1 - Math.sqrt(dx1 * dx1 + dy1 * dy1));
        if (d1 > 0) {
          const w = d1 * d1 * 0.42;
          r += 255 * w;
          g += 38 * w;
          b += 72 * w;
        }

        // Bottom-left violet glow
        const dx2 = (x - this.width * 0.14) / 360;
        const dy2 = (y - this.height * 0.88) / 280;
        const d2 = Math.max(0, 1 - Math.sqrt(dx2 * dx2 + dy2 * dy2));
        if (d2 > 0) {
          const w = d2 * d2 * 0.3;
          r += 110 * w;
          g += 62 * w;
          b += 245 * w;
        }

        const idx = (y * this.width + x) * 4;
        this.data[idx] = Math.min(255, Math.round(r));
        this.data[idx + 1] = Math.min(255, Math.round(g));
        this.data[idx + 2] = Math.min(255, Math.round(b));
        this.data[idx + 3] = 255;
      }
    }
  }

  fillRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
    border?: [number, number, number, number]
  ): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width - 1, Math.ceil(x + w));
    const y1 = Math.min(this.height - 1, Math.ceil(y + h));
    const rad = Math.min(radius, w / 2, h / 2);

    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const cx = px < x + rad ? x + rad : px > x + w - rad ? x + w - rad : px;
        const cy = py < y + rad ? y + rad : py > y + h - rad ? y + h - rad : py;
        const dist = Math.hypot(px - cx, py - cy);
        if (dist <= rad) {
          this.blendPixel(px, py, r, g, b, alpha);
          if (border && dist >= rad - 1.2) {
            this.blendPixel(px, py, border[0], border[1], border[2], border[3]);
          } else if (
            border &&
            (px === x0 || px === x1 || py === y0 || py === y1) &&
            px >= x + rad &&
            px <= x + w - rad
          ) {
            this.blendPixel(px, py, border[0], border[1], border[2], border[3]);
          } else if (
            border &&
            (px === x0 || px === x1) &&
            py >= y + rad &&
            py <= y + h - rad
          ) {
            this.blendPixel(px, py, border[0], border[1], border[2], border[3]);
          }
        }
      }
    }
  }

  drawText(
    text: string,
    x: number,
    y: number,
    scale: number,
    r: number,
    g: number,
    b: number,
    alpha = 1
  ): void {
    let cursorX = Math.round(x);
    const startY = Math.round(y);
    const step = 6 * scale;

    for (const ch of text) {
      const glyph = FONT_5X7[ch] ?? FONT_5X7[ch.toUpperCase()] ?? FONT_5X7[" "];
      for (let row = 0; row < 7; row++) {
        const bits = glyph[row];
        if (!bits) continue;
        for (let col = 0; col < 5; col++) {
          if ((bits & (1 << (4 - col))) !== 0) {
            for (let sy = 0; sy < scale; sy++) {
              for (let sx = 0; sx < scale; sx++) {
                this.blendPixel(
                  cursorX + col * scale + sx,
                  startY + row * scale + sy,
                  r,
                  g,
                  b,
                  alpha
                );
              }
            }
          }
        }
      }
      cursorX += step;
    }
  }
}

export function renderWrappedCardPng(stats: ListeningStatsDTO): Buffer {
  const canvas = new PixelCanvas(WIDTH, HEIGHT);
  canvas.fillBackground();

  // Outer card frame
  canvas.fillRoundedRect(20, 20, WIDTH - 40, HEIGHT - 40, 22, 16, 17, 24, 0.78, [255, 255, 255, 0.12]);

  // Accent badge pill
  const badgeText = stats.scope === "guild" ? "SERVER WRAPPED" : "CADENCE WRAPPED";
  canvas.fillRoundedRect(46, 44, badgeText.length * 12 + 28, 30, 15, 255, 45, 70, 0.92);
  canvas.drawText(badgeText, 60, 52, 2, 255, 255, 255, 1);

  // Header Title & Period
  canvas.drawText(sanitizeAscii(stats.title, 34), 46, 88, 3, 255, 255, 255, 1);
  canvas.drawText(sanitizeAscii(stats.subtitle, 54), 46, 118, 2, 168, 174, 192, 1);

  // 4 KPI Summary Cards
  const kpiY = 152;
  const kpiW = 206;
  const kpiH = 74;
  const kpiGap = 14;
  const kpis = [
    { label: "TOTAL PLAYS", value: String(stats.totalPlays) },
    { label: "LISTENING TIME", value: formatListeningHours(stats.totalDurationMs) },
    { label: "UNIQUE ARTISTS", value: String(stats.uniqueArtists) },
    {
      label: stats.peakHour !== null ? "PEAK HOUR" : "ACTIVE DAYS",
      value:
        stats.peakHour !== null
          ? `${String(stats.peakHour).padStart(2, "0")}:00`
          : `${stats.activeDays}d`,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const kx = 46 + idx * (kpiW + kpiGap);
    canvas.fillRoundedRect(kx, kpiY, kpiW, kpiH, 14, 255, 255, 255, 0.06, [255, 255, 255, 0.1]);
    canvas.drawText(kpi.label, kx + 14, kpiY + 14, 1, 160, 168, 188, 1);
    canvas.drawText(sanitizeAscii(kpi.value, 11), kx + 14, kpiY + 34, 3, 255, 255, 255, 1);
  });

  // Left panel: Top Tracks
  const panelY = 244;
  const panelH = 250;
  canvas.fillRoundedRect(46, panelY, 444, panelH, 16, 255, 255, 255, 0.05, [255, 255, 255, 0.09]);
  canvas.drawText("TOP TRACKS", 64, panelY + 16, 2, 255, 100, 120, 1);

  if (stats.topTracks.length === 0) {
    canvas.drawText("No listening history recorded yet.", 64, panelY + 56, 2, 150, 156, 175, 1);
  } else {
    stats.topTracks.slice(0, 5).forEach((track, idx) => {
      const rowY = panelY + 48 + idx * 38;
      canvas.drawText(`${idx + 1}.`, 64, rowY + 4, 2, 255, 86, 108, 1);
      canvas.drawText(sanitizeAscii(track.title, 27), 96, rowY, 2, 255, 255, 255, 1);
      canvas.drawText(
        `${sanitizeAscii(track.author, 28)} - ${track.plays}x`,
        96,
        rowY + 18,
        1,
        160,
        168,
        186,
        1
      );
    });
  }

  // Right panel: Top Artists (+ Top Listeners bar if server scope)
  const rightX = 508;
  const rightW = 406;
  canvas.fillRoundedRect(rightX, panelY, rightW, panelH, 16, 255, 255, 255, 0.05, [255, 255, 255, 0.09]);
  canvas.drawText("TOP ARTISTS", rightX + 18, panelY + 16, 2, 168, 130, 255, 1);

  const maxArtistPlays = Math.max(1, stats.topArtists[0]?.plays ?? 1);
  const artistLimit = stats.scope === "guild" && stats.topListeners.length > 0 ? 3 : 5;

  if (stats.topArtists.length === 0) {
    canvas.drawText("Play songs to build stats.", rightX + 18, panelY + 56, 2, 150, 156, 175, 1);
  } else {
    stats.topArtists.slice(0, artistLimit).forEach((artist, idx) => {
      const rowY = panelY + 48 + idx * 38;
      const ratio = Math.max(0.08, artist.plays / maxArtistPlays);
      const barW = Math.round((rightW - 36) * ratio);
      canvas.drawText(
        `${idx + 1}. ${sanitizeAscii(artist.name, 22)} (${artist.plays})`,
        rightX + 18,
        rowY,
        2,
        245,
        245,
        250,
        1
      );
      canvas.fillRoundedRect(rightX + 18, rowY + 19, rightW - 36, 8, 4, 255, 255, 255, 0.08);
      canvas.fillRoundedRect(rightX + 18, rowY + 19, barW, 8, 4, 255, 65, 95, 0.92);
    });
  }

  if (stats.scope === "guild" && stats.topListeners.length > 0) {
    const djY = panelY + 168;
    canvas.drawText("TOP SERVER DJS", rightX + 18, djY, 2, 92, 225, 180, 1);
    stats.topListeners.slice(0, 3).forEach((listener, idx) => {
      const ly = djY + 24 + idx * 18;
      canvas.drawText(
        `${idx + 1}. ${sanitizeAscii(listener.username, 20)} - ${listener.plays} plays (${formatListeningHours(listener.durationMs)})`,
        rightX + 18,
        ly,
        1,
        210,
        216,
        232,
        1
      );
    });
  }

  // Footer
  canvas.drawText("CADENCE MUSIC - GENERATED DIRECTLY FROM PLAY HISTORY", 46, HEIGHT - 38, 1, 128, 134, 154, 1);

  return encodeRgbaPng(WIDTH, HEIGHT, canvas.data);
}
