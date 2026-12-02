import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "icons");

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const name = Buffer.from(type);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([len, name, data, crc]);
}

function png(size, pixels) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    pixels.copy(raw, row + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function paint(size) {
  const data = Buffer.alloc(size * size * 4);
  const ink = [26, 22, 18, 255];
  const brass = [196, 132, 60, 255];
  const ivory = [246, 241, 232, 255];
  const radius = Math.max(2, Math.round(size * 0.18));

  function dot(x, y, color) {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    data[i] = color[0];
    data[i + 1] = color[1];
    data[i + 2] = color[2];
    data[i + 3] = color[3];
  }

  function inside(x, y) {
    const dx = x < radius ? radius - x : x >= size - radius ? x - (size - radius - 1) : 0;
    const dy = y < radius ? radius - y : y >= size - radius ? y - (size - radius - 1) : 0;
    if (!dx && !dy) return true;
    return dx * dx + dy * dy <= radius * radius;
  }

  function stroke(x0, y0, x1, y1, width, color) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2));
    const r = Math.max(0.6, width);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (ox * ox + oy * oy <= r * r) dot(Math.round(x + ox), Math.round(y + oy), color);
        }
      }
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (inside(x, y)) dot(x, y, ink);
    }
  }
  const bar = Math.max(2, Math.round(size * 0.085));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < bar; x++) if (inside(x, y)) dot(x, y, brass);
  }
  const left = size * 0.34;
  const right = size * 0.76;
  const top = size * 0.28;
  const bot = size * 0.74;
  const mid = (left + right) / 2;
  const thick = Math.max(0.8, size * 0.035);
  stroke(left, top, left, bot, thick, ivory);
  stroke(right, top, right, bot, thick, ivory);
  stroke(left, top, mid, bot, thick, ivory);
  stroke(mid, bot, right, top, thick, ivory);
  return png(size, data);
}

mkdirSync(root, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(join(root, `${size}.png`), paint(size));
}
console.log("wrote icons to", root);
