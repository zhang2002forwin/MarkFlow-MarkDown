// 将 public/logo.svg 光栅化并打包为 build/icon.ico（多尺寸 PNG 帧）与 build/icon.png。
// 依赖临时安装的 sharp（npm i --no-save sharp）。运行： node scripts/make-icon.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = fs.readFileSync(path.join(root, 'public', 'logo.svg'));
const buildDir = path.join(root, 'build');
fs.mkdirSync(buildDir, { recursive: true });

function buildIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const dir = Buffer.alloc(16 * frames.length);
  let offset = 6 + dir.length;
  frames.forEach((frame, i) => {
    const base = i * 16;
    dir.writeUInt8(frame.size >= 256 ? 0 : frame.size, base);
    dir.writeUInt8(frame.size >= 256 ? 0 : frame.size, base + 1);
    dir.writeUInt8(0, base + 2);
    dir.writeUInt8(0, base + 3);
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(frame.png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += frame.png.length;
  });
  return Buffer.concat([header, dir, ...frames.map((f) => f.png)]);
}

const sizes = [16, 24, 32, 48, 64, 128, 256];
const frames = [];
for (const size of sizes) {
  const png = await sharp(svg, { density: Math.max(96, Math.ceil((size / 64) * 72 * 4)) })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  frames.push({ size, png });
  if (size === 256) fs.writeFileSync(path.join(buildDir, 'icon.png'), png);
}
fs.writeFileSync(path.join(buildDir, 'icon.ico'), buildIco(frames));
console.log('icon generated:', sizes.join(','), 'ico bytes:', fs.statSync(path.join(buildDir, 'icon.ico')).size);
