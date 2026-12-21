// 在 electron-builder 完成目录打包后，为 MarkFlow.exe 写入图标与版本信息。
// 说明：构建环境下 electron-builder 内置的 rcedit 调用可能因新生成的 exe
// 正被安全软件扫描而瞬时锁定（Unable to commit changes），此脚本改为带间隔重试。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { signFile } from './sign-exe.mjs';

const root = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const productName = pkg.build?.productName || 'MarkFlow';
// 可通过命令行参数或 PACK_OUT_DIR 指定打包输出目录（默认 release）
const outDir = process.argv[2] || process.env.PACK_OUT_DIR || 'release';
const exePath = path.join(root, outDir, 'win-unpacked', `${productName}.exe`);
const iconPath = path.join(root, 'build', 'icon.ico');
const rcedit = path.join(
  process.env.LOCALAPPDATA || '',
  'electron-builder',
  'Cache',
  'winCodeSign',
  'winCodeSign-2.6.0',
  'rcedit-x64.exe',
);

if (!fs.existsSync(exePath)) {
  console.error(`找不到打包产物：${exePath}`);
  process.exit(1);
}
if (!fs.existsSync(iconPath)) {
  console.error(`找不到图标文件：${iconPath}`);
  process.exit(1);
}
if (!fs.existsSync(rcedit)) {
  console.warn(`未找到 rcedit，跳过图标与版本信息写入：${rcedit}`);
  process.exit(0);
}

const productVersion = /^\d+\.\d+\.\d+$/.test(pkg.version) ? `${pkg.version}.0` : pkg.version;
const args = [
  exePath,
  '--set-version-string',
  'FileDescription',
  pkg.description || productName,
  '--set-version-string',
  'ProductName',
  productName,
  '--set-version-string',
  'LegalCopyright',
  pkg.build?.copyright || `Copyright © ${new Date().getFullYear()} ${pkg.author || productName}`,
  '--set-file-version',
  pkg.version,
  '--set-product-version',
  productVersion,
  '--set-version-string',
  'InternalName',
  productName,
  '--set-version-string',
  'OriginalFilename',
  '',
  '--set-version-string',
  'CompanyName',
  pkg.author || productName,
  '--set-icon',
  iconPath,
];

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

let ok = false;
for (let attempt = 1; attempt <= 12; attempt += 1) {
  const res = spawnSync(rcedit, args, { encoding: 'utf8' });
  if (res.status === 0) {
    ok = true;
    console.log(`已写入应用图标与版本信息（第 ${attempt} 次尝试）`);
    break;
  }
  const detail = `${res.stderr || ''}${res.stdout || ''}`.trim() || `退出码 ${res.status}`;
  console.warn(`rcedit 第 ${attempt} 次尝试失败：${detail}`);
  sleep(1500);
}

if (!ok) {
  console.error('写入应用图标与版本信息失败');
  process.exit(1);
}

// 写图标/版本信息会改变 exe 内容，必须在 rcedit 之后再做代码签名；
// 未配置证书时 signFile 会跳过，不影响普通打包。
try {
  signFile(exePath);
} catch (error) {
  console.error(`应用签名失败：${error.message}`);
  process.exit(1);
}
