import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  protocol,
  screen,
  shell,
  webContents,
} from 'electron';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_NAME = '墨笺';

// 允许通过环境变量指定用户数据目录（便于自动化测试与多环境隔离）。
if (process.env.MOJIAN_USER_DATA) {
  try {
    app.setPath('userData', path.resolve(process.env.MOJIAN_USER_DATA));
  } catch {
    // ignore
  }
}
const APP_SCHEME = 'mflow';
const IS_DEV = Boolean(process.env.VITE_DEV_SERVER_URL);
const TEXT_EXTS = new Set(['.md', '.markdown', '.mdown', '.mkd', '.txt']);
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif'];
const VIDEO_EXTS = ['.mp4', '.webm', '.ogv', '.mov', '.m4v'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow = null;
let allowClose = false;
let currentDocDir = '';
let rendererReady = false;
let pendingOpenFile = null;

function isPathInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function mimeOf(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

async function serveFile(request, filePath) {
  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    return new Response('Not Found', { status: 404 });
  }
  if (!stat.isFile()) return new Response('Not Found', { status: 404 });

  const headers = new Headers({
    'Content-Type': mimeOf(filePath),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
  });

  const range = request.headers.get('range');
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    if (match && (match[1] || match[2])) {
      let start;
      let end;
      if (!match[1]) {
        const suffix = parseInt(match[2], 10);
        start = Math.max(stat.size - suffix, 0);
        end = stat.size - 1;
      } else {
        start = parseInt(match[1], 10);
        end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
      }
      if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < stat.size) {
        headers.set('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        headers.set('Content-Length', String(end - start + 1));
        if (request.method === 'HEAD') return new Response(null, { status: 206, headers });
        const stream = Readable.toWeb(fs.createReadStream(filePath, { start, end }));
        return new Response(stream, { status: 206, headers });
      }
      headers.set('Content-Range', `bytes */${stat.size}`);
      return new Response(null, { status: 416, headers });
    }
  }

  headers.set('Content-Length', String(stat.size));
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
  const stream = Readable.toWeb(fs.createReadStream(filePath));
  return new Response(stream, { status: 200, headers });
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== 'bundle') return new Response('Not Found', { status: 404 });
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 });
      }
      let pathname = decodeURIComponent(url.pathname);
      if (!pathname || pathname === '/') pathname = '/index.html';

      const distDir = path.resolve(__dirname, '..', 'dist');
      const bundleTarget = path.resolve(distDir, `.${pathname}`);
      if (isPathInside(distDir, bundleTarget)) {
        try {
          const s = await fsp.stat(bundleTarget);
          if (s.isFile()) return await serveFile(request, bundleTarget);
        } catch {
          // 继续尝试从当前文档目录读取相对资源
        }
      }

      if (currentDocDir) {
        const base = path.resolve(currentDocDir);
        const docTarget = path.resolve(base, `.${pathname}`);
        if (isPathInside(base, docTarget)) {
          try {
            const s = await fsp.stat(docTarget);
            if (s.isFile()) return await serveFile(request, docTarget);
          } catch {
            // 文件不存在
          }
        }
      }
      return new Response('Not Found', { status: 404 });
    } catch (error) {
      console.error('[protocol]', error);
      return new Response('Bad Request', { status: 400 });
    }
  });
}

function sanitizeAssetName(inputName) {
  const ext = path.extname(inputName).toLowerCase();
  let base = path.basename(inputName, path.extname(inputName));
  base = base
    .replace(/[\s\u3000]+/g, '-')
    .replace(/[\[\]()<>#?%&{}"'`|\\/:*]/g, '')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  if (!base) base = 'asset';
  if (base.length > 80) base = base.slice(0, 80);
  return `${base}${ext}`;
}

function uniquePath(dir, fileName) {
  const ext = path.extname(fileName);
  const base = path.basename(fileName, ext);
  let candidate = path.join(dir, fileName);
  let i = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base}-${i}${ext}`);
    i += 1;
  }
  return candidate;
}

async function copyIntoAssets(sourcePaths, docDir) {
  if (!docDir) return { error: 'no-doc' };
  const assetsDir = path.join(docDir, 'assets');
  await fsp.mkdir(assetsDir, { recursive: true });
  const results = [];
  for (const src of sourcePaths) {
    try {
      const stat = await fsp.stat(src);
      if (!stat.isFile()) continue;
      const safeName = sanitizeAssetName(path.basename(src));
      const dest = uniquePath(assetsDir, safeName);
      await fsp.copyFile(src, dest);
      results.push(`./assets/${path.basename(dest)}`);
    } catch (error) {
      console.error('复制资源失败：', src, error);
    }
  }
  return { paths: results };
}

function resolveDefaultDir(defaultDir) {
  try {
    if (defaultDir && fs.existsSync(defaultDir) && fs.statSync(defaultDir).isDirectory()) return defaultDir;
  } catch {
    // ignore
  }
  return app.getPath('documents');
}

async function readTextFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (!TEXT_EXTS.has(ext)) {
    throw new Error('仅支持打开 Markdown / 纯文本文件');
  }
  const raw = await fsp.readFile(filePath, 'utf8');
  return raw.replace(/^\uFEFF/, '');
}

async function writeTextFile(filePath, content) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, content, 'utf8');
  return true;
}

function ensureExtension(filePath, ext) {
  return path.extname(filePath) ? filePath : `${filePath}${ext}`;
}

function parseLaunchFile(argv) {
  for (const arg of argv) {
    if (!arg || arg.startsWith('-')) continue;
    const resolved = path.resolve(arg);
    if (resolved === path.resolve(process.cwd()) || resolved === path.resolve(__dirname, '..')) continue;
    try {
      const ext = path.extname(resolved).toLowerCase();
      if (TEXT_EXTS.has(ext) && fs.statSync(resolved).isFile()) return resolved;
    } catch {
      // 忽略不存在的参数
    }
  }
  return null;
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function createWindow() {
  allowClose = false;
  rendererReady = false;
  // 初始窗口不超过当前屏幕工作区，避免在 1366×768 等小屏上右侧窗口按钮超出屏幕。
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const minWidth = Math.min(960, workArea.width);
  const minHeight = Math.min(620, workArea.height);
  mainWindow = new BrowserWindow({
    width: Math.max(minWidth, Math.min(1400, workArea.width)),
    height: Math.max(minHeight, Math.min(900, workArea.height)),
    minWidth,
    minHeight,
    frame: false,
    show: false,
    backgroundColor: '#ffffff',
    title: APP_NAME,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      webSecurity: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => sendToRenderer('window:maximized', true));
  mainWindow.on('unmaximize', () => sendToRenderer('window:maximized', false));

  mainWindow.on('close', (event) => {
    if (!allowClose) {
      event.preventDefault();
      if (rendererReady) {
        sendToRenderer('app:request-close');
      } else {
        allowClose = true;
        mainWindow?.close();
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('did-finish-load', () => {
    rendererReady = true;
  });

  // 阻止页面内导航到外部地址或把本地资源拖入页面。
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowedPrefix = IS_DEV ? process.env.VITE_DEV_SERVER_URL : `${APP_SCHEME}://bundle/`;
    if (allowedPrefix && url.startsWith(allowedPrefix)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  if (IS_DEV) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    if (process.env.MOJIAN_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadURL(`${APP_SCHEME}://bundle/index.html`);
  }
}

function registerIpc() {
  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:toggle-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', () => {
    if (!mainWindow) return;
    if (rendererReady) sendToRenderer('app:request-close');
    else {
      allowClose = true;
      mainWindow.close();
    }
  });
  ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false);
  ipcMain.on('window:toggle-fullscreen', () => {
    if (!mainWindow) return;
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
  });

  ipcMain.handle('app:force-close', () => {
    allowClose = true;
    app.quit();
    return true;
  });

  ipcMain.handle('app:get-launch-file', () => {
    const file = pendingOpenFile;
    pendingOpenFile = null;
    return file;
  });

  ipcMain.handle('app:get-info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    isPackaged: app.isPackaged,
  }));

  ipcMain.handle('app:set-doc-dir', (_event, dir) => {
    currentDocDir = dir && typeof dir === 'string' ? dir : '';
    return true;
  });

  ipcMain.handle('app:open-external', async (_event, url) => {
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) return false;
      await shell.openExternal(url);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('app:open-path', async (_event, targetPath) => {
    try {
      const resolved = path.resolve(targetPath);
      const stat = await fsp.stat(resolved);
      if (stat.isDirectory()) {
        await shell.openPath(resolved);
        return { opened: 'external' };
      }
      const ext = path.extname(resolved).toLowerCase();
      if (TEXT_EXTS.has(ext)) {
        if (!mainWindow || mainWindow.isMinimized()) mainWindow?.restore();
        mainWindow?.focus();
        sendToRenderer('app:open-path', resolved);
        return { opened: 'editor' };
      }
      await shell.openPath(resolved);
      return { opened: 'external' };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('app:pick-local-file', async (_event, options = {}) => {
    if (!mainWindow) return { canceled: true };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: options.title || '选择文件',
      properties: ['openFile'],
      filters: options.filters,
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    return { canceled: false, path: result.filePaths[0] };
  });

  ipcMain.handle('app:reveal-path', (_event, targetPath) => {
    try {
      shell.showItemInFolder(path.resolve(targetPath));
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('edit:action', (_event, action) => {
    if (!mainWindow) return false;
    const wc = webContents.getFocusedWebContents() || mainWindow.webContents;
    const allowed = ['cut', 'copy', 'paste', 'selectAll'];
    if (!allowed.includes(action)) return false;
    wc[action]();
    return true;
  });

  ipcMain.handle('dialog:open-file', async () => {
    if (!mainWindow) return { canceled: true };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '打开 Markdown 文件',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Markdown 文档', extensions: ['md', 'markdown', 'mdown', 'mkd'] },
        { name: '纯文本', extensions: ['txt'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true };
    const files = [];
    for (const filePath of result.filePaths) {
      try {
        const content = await readTextFile(filePath);
        files.push({ path: filePath, name: path.basename(filePath), content });
      } catch (error) {
        files.push({ path: filePath, name: path.basename(filePath), error: String(error?.message || error) });
      }
    }
    return { canceled: false, files };
  });

  ipcMain.handle('dialog:open-folder', async () => {
    if (!mainWindow) return { canceled: true };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '打开文件夹',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    return { canceled: false, path: result.filePaths[0] };
  });

  ipcMain.handle('fs:read-file', async (_event, filePath) => {
    try {
      const content = await readTextFile(filePath);
      return { content };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('fs:write-file', async (_event, filePath, content) => {
    try {
      await writeTextFile(filePath, content);
      return { ok: true };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('fs:save-as', async (_event, options) => {
    if (!mainWindow) return { canceled: true };
    const dir = resolveDefaultDir(options.defaultDir);
    const result = await dialog.showSaveDialog(mainWindow, {
      title: options.title || '另存为',
      defaultPath: path.join(dir, options.defaultName || '未命名.md'),
      filters: options.filters || [
        { name: 'Markdown 文档', extensions: ['md'] },
        { name: '纯文本', extensions: ['txt'] },
      ],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const filePath = ensureExtension(result.filePath, options.extension || '.md');
    try {
      await writeTextFile(filePath, options.content ?? '');
      return { canceled: false, path: filePath, name: path.basename(filePath) };
    } catch (error) {
      return { canceled: false, error: String(error?.message || error) };
    }
  });

  ipcMain.handle('fs:read-dir', async (_event, dirPath) => {
    try {
      const entries = await fsp.readdir(dirPath, { withFileTypes: true });
      const result = [];
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const fullPath = path.join(dirPath, entry.name);
        const isDir = entry.isDirectory();
        const ext = path.extname(entry.name).toLowerCase();
        if (!isDir && !TEXT_EXTS.has(ext) && !IMAGE_EXTS.includes(ext) && !VIDEO_EXTS.includes(ext)) {
          // 保留其他普通文件，但不在树中展示以免干扰写作
          continue;
        }
        result.push({
          name: entry.name,
          path: fullPath,
          isDir,
          isMarkdown: !isDir && TEXT_EXTS.has(ext),
          isText: !isDir && TEXT_EXTS.has(ext),
          kind: isDir ? 'dir' : TEXT_EXTS.has(ext) ? 'text' : IMAGE_EXTS.includes(ext) ? 'image' : 'video',
        });
      }
      result.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
      });
      return { entries: result };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('fs:create-file', async (_event, parentDir, requestedName) => {
    try {
      let name = String(requestedName || '未命名.md').trim();
      if (!name) name = '未命名.md';
      if (/[\\/:*?"<>|]/.test(name)) return { error: '文件名不能包含 \\ / : * ? " < > |' };
      if (!path.extname(name)) name += '.md';
      const target = path.join(parentDir, name);
      if (fs.existsSync(target)) return { error: '同名文件或文件夹已存在' };
      await fsp.writeFile(target, '', 'utf8');
      return { path: target, name, isDir: false };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('fs:create-folder', async (_event, parentDir, requestedName) => {
    try {
      const name = String(requestedName || '新建文件夹').trim();
      if (!name) return { error: '请输入文件夹名称' };
      if (/[\\/:*?"<>|]/.test(name)) return { error: '名称不能包含 \\ / : * ? " < > |' };
      const target = path.join(parentDir, name);
      if (fs.existsSync(target)) return { error: '同名文件或文件夹已存在' };
      await fsp.mkdir(target, { recursive: false });
      return { path: target, name, isDir: true };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('fs:rename', async (_event, oldPath, requestedName) => {
    try {
      const oldExt = path.extname(oldPath);
      let name = String(requestedName || '').trim();
      if (!name) return { error: '名称不能为空' };
      if (/[\\/:*?"<>|]/.test(name)) return { error: '名称不能包含 \\ / : * ? " < > |' };
      const stat = await fsp.stat(oldPath);
      if (stat.isFile() && !path.extname(name) && oldExt) name += oldExt;
      const target = path.join(path.dirname(oldPath), name);
      if (target === oldPath) return { path: target, name };
      if (fs.existsSync(target)) return { error: '同名文件或文件夹已存在' };
      await fsp.rename(oldPath, target);
      return { path: target, name };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('fs:delete', async (_event, targetPath) => {
    try {
      await shell.trashItem(path.resolve(targetPath));
      return { ok: true };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('assets:pick', async (_event, kind, docDir) => {
    if (!mainWindow) return { canceled: true };
    if (!docDir) return { error: 'no-doc' };
    const isVideo = kind === 'video';
    const exts = (isVideo ? VIDEO_EXTS : IMAGE_EXTS).map((e) => e.slice(1));
    const result = await dialog.showOpenDialog(mainWindow, {
      title: isVideo ? '插入视频' : '插入图片',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: isVideo ? '视频文件' : '图片文件',
          extensions: exts,
        },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true };
    const copied = await copyIntoAssets(result.filePaths, docDir);
    if (copied.error) return copied;
    return { canceled: false, paths: copied.paths };
  });

  ipcMain.handle('assets:copy', async (_event, paths, docDir) => {
    try {
      if (!Array.isArray(paths) || paths.length === 0) return { paths: [] };
      return await copyIntoAssets(paths, docDir);
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('assets:save-buffer', async (_event, docDir, fileName, buffer) => {
    try {
      if (!docDir) return { error: 'no-doc' };
      const assetsDir = path.join(docDir, 'assets');
      await fsp.mkdir(assetsDir, { recursive: true });
      const dest = uniquePath(assetsDir, sanitizeAssetName(fileName || 'image.png'));
      await fsp.writeFile(dest, Buffer.from(buffer));
      return { path: `./assets/${path.basename(dest)}` };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('assets:to-data-url', async (_event, filePath) => {
    try {
      const buf = await fsp.readFile(filePath);
      const mime = mimeOf(filePath);
      return { dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
    } catch (error) {
      return { error: String(error?.message || error) };
    }
  });

  ipcMain.handle('export:pdf', async (_event, options = {}) => {
    if (!mainWindow) return { canceled: true };
    const dir = resolveDefaultDir(options.defaultDir);
    const defaultName = ensureExtension(options.defaultName || '未命名.pdf', '.pdf');
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '导出为 PDF',
      defaultPath: path.join(dir, defaultName),
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const filePath = ensureExtension(result.filePath, '.pdf');
    try {
      const pdf = await mainWindow.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { top: 0.65, bottom: 0.65, left: 0.65, right: 0.65 },
        preferCSSPageSize: false,
        generateTaggedPDF: true,
      });
      await fsp.writeFile(filePath, pdf);
      return { canceled: false, path: filePath };
    } catch (error) {
      return { canceled: false, error: String(error?.message || error) };
    }
  });

  ipcMain.handle('export:html', async (_event, options = {}) => {
    if (!mainWindow) return { canceled: true };
    const dir = resolveDefaultDir(options.defaultDir);
    const defaultName = ensureExtension(options.defaultName || '未命名.html', '.html');
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '导出为 HTML',
      defaultPath: path.join(dir, defaultName),
      filters: [{ name: 'HTML 网页', extensions: ['html', 'htm'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const filePath = ensureExtension(result.filePath, '.html');
    try {
      await fsp.writeFile(filePath, options.html || '', 'utf8');
      return { canceled: false, path: filePath };
    } catch (error) {
      return { canceled: false, error: String(error?.message || error) };
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  pendingOpenFile = parseLaunchFile(process.argv);

  app.on('second-instance', (_event, argv) => {
    const file = parseLaunchFile(argv);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (file) {
        if (rendererReady) sendToRenderer('app:open-path', file);
        else pendingOpenFile = file;
      }
    }
  });

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (mainWindow) {
      if (rendererReady) sendToRenderer('app:open-path', filePath);
      else pendingOpenFile = filePath;
    } else {
      pendingOpenFile = filePath;
    }
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.mojian.markflow');
    Menu.setApplicationMenu(null);
    registerAppProtocol();
    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
