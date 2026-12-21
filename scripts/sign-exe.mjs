// 为可执行文件（MarkFlow.exe / 安装包）写入 Authenticode 代码签名。
// 未配置证书时自动跳过，不影响普通打包；配置后签名失败会直接报错，避免误发未签名包。
//
// 支持两种本地签名方式（按优先级）：
//   1. PFX/P12 证书：环境变量 WIN_CSC_LINK 或 CSC_LINK（文件路径，或 pfx 内容的 base64），
//      密码用 WIN_CSC_KEY_PASSWORD 或 CSC_KEY_PASSWORD；
//      也可写在 package.json 的 build.win.certificateFile / certificatePassword。
//   2. 系统证书库指纹（USB 令牌或已导入系统的证书）：WIN_CSC_SHA1 或 CSC_SHA1，
//      或 package.json 的 build.win.certificateSha1。
// 云签名服务（Azure Trusted Signing 等）请使用 electron-builder 的 win.sign 钩子。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const DEFAULT_TIMESTAMP_URL = 'http://timestamp.digicert.com';

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const firstNonEmpty = (...values) =>
  values.find((value) => typeof value === 'string' && value.trim() !== '')?.trim() || '';

export function loadPkg() {
  return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
}

/** 读取签名配置；未配置任何证书时 configured 为 false */
export function resolveSignConfig(pkg = loadPkg()) {
  const win = pkg.build?.win || {};
  const toolOptions = win.signtoolOptions || {};
  const link = firstNonEmpty(
    process.env.WIN_CSC_LINK,
    process.env.CSC_LINK,
    toolOptions.certificateFile,
    win.certificateFile,
  );
  const password = firstNonEmpty(
    process.env.WIN_CSC_KEY_PASSWORD,
    process.env.CSC_KEY_PASSWORD,
    toolOptions.certificatePassword,
    win.certificatePassword,
  );
  const sha1 = firstNonEmpty(
    process.env.WIN_CSC_SHA1,
    process.env.CSC_SHA1,
    toolOptions.certificateSha1,
    win.certificateSha1,
  );
  const timestampUrl = firstNonEmpty(
    process.env.WIN_CSC_TIMESTAMP_URL,
    toolOptions.rfc3161TimeStampServer,
    win.rfc3161TimeStampServer,
    toolOptions.timeStampServer,
    win.timeStampServer,
    DEFAULT_TIMESTAMP_URL,
  );
  const mode = link ? 'pfx' : sha1 ? 'sha1' : '';
  return { configured: mode !== '', mode, link, password, sha1, timestampUrl };
}

/** 查找 signtool.exe：优先环境变量 SIGNTOOL_PATH，其次 Windows SDK，最后 electron-builder 缓存 */
export function findSigntool() {
  const candidates = [];
  if (process.env.SIGNTOOL_PATH) candidates.push(process.env.SIGNTOOL_PATH);

  const kitsBin = 'C:\\Program Files (x86)\\Windows Kits\\10\\bin';
  if (fs.existsSync(kitsBin)) {
    const versions = fs
      .readdirSync(kitsBin)
      .filter((name) => /^\d+\.\d+\.\d+\.\d+$/.test(name))
      .sort()
      .reverse();
    for (const version of versions) {
      candidates.push(path.join(kitsBin, version, 'x64', 'signtool.exe'));
    }
  }

  const cacheRoot = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache', 'winCodeSign');
  if (fs.existsSync(cacheRoot)) {
    for (const dir of fs.readdirSync(cacheRoot)) {
      candidates.push(path.join(cacheRoot, dir, 'windows-10', 'x64', 'signtool.exe'));
    }
  }

  return candidates.find((candidate) => fs.existsSync(candidate)) || '';
}

/** 将 CSC_LINK（路径或 base64）解析为磁盘上的 pfx 文件；base64 时会写到临时文件 */
function materializePfx(link) {
  if (fs.existsSync(link)) return { pfxPath: path.resolve(link), cleanup: () => {} };

  const compact = link.replace(/\s+/g, '');
  if (/^[A-Za-z0-9+/]+=*$/.test(compact)) {
    const buffer = Buffer.from(compact, 'base64');
    // PKCS#12 是 DER 编码的 SEQUENCE，首字节为 0x30
    if (buffer.length > 64 && buffer[0] === 0x30) {
      const tempPath = path.join(os.tmpdir(), `markflow-sign-${process.pid}-${Date.now()}.pfx`);
      fs.writeFileSync(tempPath, buffer);
      return { pfxPath: tempPath, cleanup: () => fs.rmSync(tempPath, { force: true }) };
    }
  }
  throw new Error(
    `签名证书无法解析：${link.startsWith('http') ? '暂不支持 URL，请先下载到本地再设置 CSC_LINK' : '文件不存在且不是有效的 base64 证书内容'}`,
  );
}

/**
 * 对单个文件签名。未配置证书时返回 { skipped: true }。
 * @param {string} filePath 待签名文件（MarkFlow.exe 或 NSIS 安装包）
 * @param {{ quiet?: boolean, pkg?: object }} [options]
 */
export function signFile(filePath, options = {}) {
  const { quiet = false, pkg = loadPkg() } = options;
  const log = (...args) => {
    if (!quiet) console.log(...args);
  };
  const config = resolveSignConfig(pkg);
  if (!config.configured) {
    log('未配置代码签名证书，跳过签名（产物将显示“未知发布者”）');
    return { skipped: true, signed: false };
  }
  if (!fs.existsSync(filePath)) {
    throw new Error(`找不到待签名文件：${filePath}`);
  }
  const signtool = findSigntool();
  if (!signtool) {
    throw new Error('未找到 signtool.exe，请安装 Windows SDK 或设置环境变量 SIGNTOOL_PATH');
  }

  let cleanup = () => {};
  let args;
  try {
    if (config.mode === 'pfx') {
      const { pfxPath, cleanup: removeTemp } = materializePfx(config.link);
      cleanup = removeTemp;
      args = ['sign', '/fd', 'sha256', '/f', pfxPath];
      if (config.password) args.push('/p', config.password);
      args.push('/tr', config.timestampUrl, '/td', 'sha256', filePath);
    } else {
      const thumbprint = config.sha1.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
      if (thumbprint.length !== 40) {
        throw new Error(`证书指纹格式不正确（应为 40 位 SHA-1）：${config.sha1}`);
      }
      args = [
        'sign',
        '/fd',
        'sha256',
        '/sha1',
        thumbprint,
        '/tr',
        config.timestampUrl,
        '/td',
        'sha256',
        filePath,
      ];
    }

    let signed = false;
    let lastError = '';
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const res = spawnSync(signtool, args, { encoding: 'utf8' });
      if (res.status === 0) {
        signed = true;
        log(`已签名 ${path.basename(filePath)}（${config.mode === 'pfx' ? 'PFX 证书' : '证书库指纹'}，第 ${attempt} 次尝试）`);
        break;
      }
      lastError = `${res.stderr || ''}${res.stdout || ''}`.trim() || `退出码 ${res.status}`;
      if (attempt < 3) {
        log(`signtool 第 ${attempt} 次尝试失败：${lastError}`);
        sleep(1500);
      }
    }
    if (!signed) {
      throw new Error(`签名失败：${lastError}`);
    }
  } finally {
    cleanup();
  }

  const verify = spawnSync(signtool, ['verify', '/pa', '/v', filePath], { encoding: 'utf8' });
  if (verify.status !== 0) {
    const firstLine = `${verify.stderr || ''}${verify.stdout || ''}`.trim().split(/\r?\n/)[0] || '';
    log(`提示：签名完成，但本机 signtool 校验未通过（可能是证书链尚未被信任）：${firstLine}`);
  } else {
    log(`签名校验通过：${path.basename(filePath)}`);
  }
  return { skipped: false, signed: true };
}

/** 校验已有签名（不签名），用于发布前检查 */
export function verifyFile(filePath) {
  const signtool = findSigntool();
  const res = signtool
    ? spawnSync(signtool, ['verify', '/pa', '/v', filePath], { encoding: 'utf8' })
    : { status: 1, stdout: '', stderr: '未找到 signtool.exe' };
  const output = `${res.stdout || ''}${res.stderr || ''}`;
  const signer = output.match(/Issued to:\s*(.+)/)?.[1]?.trim() || '';
  return { valid: res.status === 0, signer, output: output.trim() };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  if (args[0] === '--verify') {
    const target = args[1];
    if (!target) {
      console.error('用法：node scripts/sign-exe.mjs --verify <文件路径>');
      process.exit(1);
    }
    const result = verifyFile(target);
    console.log(result.valid ? `签名有效${result.signer ? `，签名者：${result.signer}` : ''}` : '未通过签名校验（无签名或证书不受信任）');
    if (!result.valid) console.log(result.output.split(/\r?\n/).slice(0, 6).join('\n'));
    process.exit(result.valid ? 0 : 1);
  }
  if (args.length === 0) {
    const config = resolveSignConfig();
    if (!config.configured) {
      console.log('未配置代码签名证书：设置 WIN_CSC_LINK / CSC_LINK（PFX 路径或 base64）与 WIN_CSC_KEY_PASSWORD，');
      console.log('或设置 WIN_CSC_SHA1 / CSC_SHA1（系统证书库中的证书指纹）后重新打包即可自动签名。');
      process.exit(0);
    }
    console.log(`签名方式：${config.mode === 'pfx' ? 'PFX 证书' : '证书库指纹'}，时间戳服务：${config.timestampUrl}`);
    console.log(`signtool：${findSigntool() || '未找到'}`);
    process.exit(0);
  }
  try {
    for (const target of args) signFile(path.resolve(target));
  } catch (error) {
    console.error(`签名出错：${error.message}`);
    process.exit(1);
  }
}
