import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'node_modules', 'vditor', 'dist');
const target = path.join(root, 'public', 'vditor', 'dist');

if (!fs.existsSync(source)) {
  console.error('未找到 vditor 资源，请先执行 npm install');
  process.exit(1);
}

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.cpSync(source, target, { recursive: true, force: true });

// 保留许可证信息，便于分发时合规。
const license = path.join(root, 'node_modules', 'vditor', 'LICENSE');
if (fs.existsSync(license)) {
  fs.copyFileSync(license, path.join(root, 'public', 'vditor', 'LICENSE'));
}

console.log('Vditor 静态资源已准备完成 → public/vditor/dist');
