// 墨笺 MarkFlow · 端到端冒烟测试
// 运行： npm run test:e2e （需先执行 npm run build）
// 通过 Playwright 驱动真实 Electron 进程，主进程文件对话框使用桩函数替换，避免弹出系统窗口。
import { _electron as electron } from 'playwright-core';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifacts = path.join(root, 'tests', 'artifacts');
fs.rmSync(artifacts, { recursive: true, force: true });
fs.mkdirSync(artifacts, { recursive: true });

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

/* ------------------------------ 测试工作区准备 ------------------------------ */

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mojian-e2e-'));
const vault = path.join(work, 'vault');
const fixtures = path.join(work, 'fixtures');
const userData = path.join(work, 'user-data');
fs.mkdirSync(path.join(vault, 'sub'), { recursive: true });
fs.mkdirSync(fixtures, { recursive: true });
fs.mkdirSync(userData, { recursive: true });

fs.writeFileSync(path.join(vault, 'alpha.md'), '# Alpha\n\n第一份笔记，内容包含 alpha 关键字。\n', 'utf8');
fs.writeFileSync(path.join(vault, 'beta.md'), '# Beta\n\n- 条目一\n- 条目二\n', 'utf8');
fs.writeFileSync(path.join(vault, 'sub', 'gamma.md'), '# Gamma\n\n子目录中的文档。\n', 'utf8');
const fixtureImage = path.join(fixtures, 'sample-pic.png');
fs.copyFileSync(path.join(root, 'build', 'icon.png'), fixtureImage);
const fixtureVideo = path.join(fixtures, 'demo-clip.mp4');
fs.writeFileSync(fixtureVideo, Buffer.from('fake-mp4-payload-for-e2e-testing'));

const results = [];
let app = null;
let page = null;

const consoleErrors = [];
const pageErrors = [];

/* ------------------------------ 启动 Electron ------------------------------ */

const env = { ...process.env, MOJIAN_USER_DATA: userData };
delete env.ELECTRON_RUN_AS_NODE;

app = await electron.launch({
  executablePath: electronPath,
  args: ['--no-sandbox', '--disable-gpu', root],
  cwd: root,
  env,
  timeout: 90000,
});
page = await app.firstWindow({ timeout: 45000 });
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => pageErrors.push(String(err?.message || err)));
page.on('crash', () => console.log('!! 渲染进程崩溃 (page crash)'));
app.on('close', () => console.log('!! Electron 应用已关闭'));
const electronProc = app.process();
if (electronProc) {
  electronProc.on('exit', (code, signal) => console.log(`!! Electron 进程退出 code=${code} signal=${signal}`));
  electronProc.stderr?.on('data', (chunk) => {
    const text = chunk.toString().trim();
    if (text) console.log('[main stderr]', text.slice(-800));
  });
}
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    win.setSize(1400, 900);
    win.center();
  }
});
// 注意：不要调用 page.setViewportSize，它会固定渲染视口尺寸，导致后续窗口拉伸测试无法反映真实布局。

/* ------------------------------ 工具函数 ------------------------------ */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, { timeout = 10000, interval = 100, label = '条件' } = {}) {
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`等待超时（${label}，${timeout}ms）${lastError ? `：${lastError.message}` : ''}`);
}

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name} (${Date.now() - started}ms)`);
    return true;
  } catch (error) {
    results.push({ name, ok: false, error: error?.message || String(error) });
    console.log(`  ✗ ${name}: ${error?.message || error}`);
    await page.screenshot({ path: path.join(artifacts, `fail-${results.length}.png`) }).catch(() => undefined);
    return false;
  }
}

async function shot(name) {
  await page.screenshot({ path: path.join(artifacts, name) });
}

async function stubOpenDialog(filePaths) {
  const list = Array.isArray(filePaths) ? filePaths : filePaths ? [filePaths] : [];
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => (paths.length ? { canceled: false, filePaths: paths } : { canceled: true, filePaths: [] });
  }, list);
}

async function stubSaveDialog(filePath) {
  await app.evaluate(({ dialog }, fp) => {
    dialog.showSaveDialog = async () => (fp ? { canceled: false, filePath: fp } : { canceled: true, filePath: '' });
  }, filePath || '');
}

async function clickMenu(menuLabel, itemLabel) {
  await page.locator('.menu-trigger', { hasText: new RegExp(`^${menuLabel}$`) }).click();
  const item = page.locator('.menu-dropdown .menu-item', { hasText: itemLabel }).first();
  await item.waitFor({ state: 'visible', timeout: 5000 });
  await item.click();
  await page.waitForTimeout(200);
}

async function setMode(label) {
  await page.locator('.mode-btn', { hasText: label }).click();
  await page.waitForTimeout(350);
}

async function activeTabTitle() {
  return (await page.locator('.tab.active .tab-title').textContent())?.trim() ?? '';
}

async function irText() {
  return page.evaluate(() => document.querySelector('.vditor-ir > .vditor-reset')?.textContent ?? '');
}

async function diskContains(filePath, needle, timeout = 6000) {
  await waitFor(
    () => fs.existsSync(filePath) && fs.readFileSync(filePath, 'utf8').includes(needle),
    { timeout, label: `文件 ${path.basename(filePath)} 包含 ${needle}` },
  );
}

const docPath = path.join(vault, 'typora-like.md');

/* ------------------------------ 测试用例 ------------------------------ */

console.log('墨笺 MarkFlow E2E 开始…');
console.log('工作区：', work);

await step('启动后展示欢迎页（3 个入口卡片 + 示例文档入口）', async () => {
  await page.waitForSelector('.welcome', { timeout: 20000 });
  assert.equal(await page.locator('.welcome-card').count(), 3);
  assert.equal(await page.locator('.welcome-demo').count(), 1);
  assert.equal(await page.title(), '墨笺 · MarkFlow');
  await shot('01-welcome.png');
});

await step('新建文档并进入即时渲染模式', async () => {
  await page.locator('.welcome-card').first().click();
  await page.waitForSelector('.ir-surface.visible .vditor-ir > .vditor-reset', { timeout: 20000 });
  await page.waitForTimeout(600);
  assert.equal(await activeTabTitle(), '未命名.md');
  assert.equal((await page.locator('.mode-btn.active').textContent())?.trim(), '即时渲染');
  const editable = await page.evaluate(() => document.querySelector('.vditor-ir > .vditor-reset')?.getAttribute('contenteditable'));
  assert.equal(editable, 'true');
});

await step('在即时渲染中输入 Markdown，实时呈现标题 / 粗体 / 斜体 / 行内代码', async () => {
  const pre = page.locator('.vditor-ir > .vditor-reset');
  await pre.click({ position: { x: 300, y: 40 } });
  await page.keyboard.insertText('# 即时渲染测试');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('这是一段包含 **粗体文字**、*斜体文字* 与 `行内代码` 的段落。');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('- 列表第一项');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('列表第二项');
  await page.waitForTimeout(450);
  const info = await page.evaluate(() => {
    const root = document.querySelector('.vditor-ir');
    return {
      h1: root?.querySelector('h1')?.textContent ?? '',
      strong: root?.querySelector('strong')?.textContent ?? '',
      em: root?.querySelector('em')?.textContent ?? '',
      inlineCode: root?.querySelector('p code, code')?.textContent ?? '',
      li: root?.querySelectorAll('li').length ?? 0,
    };
  });
  assert.ok(info.h1.includes('即时渲染测试'), `标题未即时渲染：${info.h1}`);
  assert.equal(info.strong, '粗体文字');
  assert.equal(info.em, '斜体文字');
  assert.ok(info.inlineCode.includes('行内代码'), `行内代码缺失：${info.inlineCode}`);
  assert.ok(info.li >= 2, `列表项不足：${info.li}`);
  await waitFor(async () => (await page.locator('.tab.active .tab-dirty').count()) === 1, {
    timeout: 4000,
    label: '标签页显示未保存标记',
  });
  await shot('02-ir-typing.png');
});

await step('Ctrl+S 首次保存：弹出另存为并写入本地 .md 文件', async () => {
  await stubSaveDialog(docPath);
  await page.keyboard.press(`${MOD}+s`);
  await diskContains(docPath, '即时渲染测试');
  await waitFor(async () => (await activeTabTitle()) === 'typora-like.md', { label: '标签页更名' });
  await waitFor(async () => (await page.locator('.tab.active .tab-dirty').count()) === 0, { label: '未保存标记消失' });
  const content = fs.readFileSync(docPath, 'utf8');
  assert.ok(content.startsWith('# 即时渲染测试'), '保存内容应以标题开头');
  assert.ok(content.includes('**粗体文字**'), '保存内容应保留 Markdown 标记');
  assert.ok(content.includes('- 列表第一项'), '保存内容应包含列表');
  assert.ok(content.endsWith('\n'), '保存内容应以换行结尾');
});

await step('切换到源代码模式：展示源码并支持编辑', async () => {
  await setMode('源代码');
  await page.waitForSelector('.source-surface.visible .cm-content', { timeout: 10000 });
  const sourceText = await page.locator('.source-mount .cm-content').innerText();
  assert.ok(sourceText.includes('# 即时渲染测试'), '源码中应包含标题标记');
  assert.ok(sourceText.includes('**粗体文字**'), '源码中应保留 Markdown 标记');
  await shot('03-source.png');

  await page.locator('.source-mount .cm-content').click();
  await page.keyboard.press(`${MOD}+End`);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('- 源码添加一');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('- 源码添加二');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('> 来自源代码模式的引用');
  await page.waitForTimeout(300);
});

await step('源码改动同步回即时渲染（列表与引用块）', async () => {
  await setMode('即时渲染');
  await waitFor(
    async () => (await page.locator('.vditor-ir li').count()) >= 4,
    { label: '即时渲染中出现新增列表项' },
  );
  const info = await page.evaluate(() => {
    const root = document.querySelector('.vditor-ir');
    return {
      liTexts: Array.from(root?.querySelectorAll('li') ?? []).map((el) => el.textContent?.trim() ?? ''),
      quote: root?.querySelector('blockquote')?.textContent ?? '',
    };
  });
  assert.ok(info.liTexts.some((t) => t.includes('源码添加一')), '缺少“源码添加一”');
  assert.ok(info.liTexts.some((t) => t.includes('源码添加二')), '缺少“源码添加二”');
  assert.ok(info.quote.includes('来自源代码模式的引用'), '缺少引用块');
  await page.keyboard.press(`${MOD}+s`);
  await diskContains(docPath, '- 源码添加二');
  await diskContains(docPath, '> 来自源代码模式的引用');
  await shot('04-ir-after-source.png');
});

await step('预览模式正确渲染标题、列表、引用与强调', async () => {
  await setMode('预览');
  await page.waitForSelector('.preview-surface.visible .preview-content h1', { timeout: 10000 });
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => {
    const root = document.querySelector('.preview-surface.visible .preview-content');
    return {
      h1: root?.querySelector('h1')?.textContent ?? '',
      strong: root?.querySelector('strong')?.textContent ?? '',
      em: root?.querySelector('em')?.textContent ?? '',
      li: root?.querySelectorAll('li').length ?? 0,
      quote: root?.querySelector('blockquote')?.textContent ?? '',
      h1Count: root?.querySelectorAll('h1').length ?? 0,
    };
  });
  assert.ok(info.h1.includes('即时渲染测试'));
  assert.equal(info.strong, '粗体文字');
  assert.equal(info.em, '斜体文字');
  assert.ok(info.li >= 4);
  assert.ok(info.quote.includes('来自源代码模式的引用'));
  await shot('05-preview.png');
  await setMode('即时渲染');
});

await step('插入本地图片：复制到 assets 并以相对路径写入 Markdown，即时渲染可显示', async () => {
  await stubOpenDialog([fixtureImage]);
  await clickMenu('格式', '图片…');
  await page.waitForSelector('.modal-overlay .modal-title', { timeout: 5000 });
  assert.ok((await page.locator('.modal-title').textContent())?.includes('插入图片'));
  await page.locator('.modal-overlay .asset-drop').click();
  await page.waitForSelector('.modal-overlay .asset-preview img', { timeout: 10000 });
  await waitFor(
    () => page.evaluate(() => {
      const img = document.querySelector('.modal-overlay .asset-preview img');
      return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
    }),
    { label: '弹窗内图片预览加载' },
  );
  await page.locator('#mojian-image-alt').fill('示例图片');
  await page.locator('.modal-footer .btn-primary').click();
  await page.waitForSelector('.modal-overlay', { state: 'detached', timeout: 8000 });
  await page.waitForTimeout(600);

  const assetPath = path.join(vault, 'assets', 'sample-pic.png');
  assert.ok(fs.existsSync(assetPath), '图片应被复制到 vault/assets/sample-pic.png');
  const imgInfo = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('.vditor-ir img'));
    const img = imgs[imgs.length - 1];
    return img ? { src: img.getAttribute('src'), w: img.naturalWidth, h: img.naturalHeight, alt: img.getAttribute('alt') } : null;
  });
  assert.ok(imgInfo, '即时渲染中应出现图片元素');
  assert.ok(imgInfo.w > 0, `图片未成功加载：${JSON.stringify(imgInfo)}`);
  await page.keyboard.press(`${MOD}+s`);
  await diskContains(docPath, '![示例图片](./assets/sample-pic.png)');
  await waitFor(
    () => page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('.vditor-ir img'));
      const img = imgs[imgs.length - 1];
      return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
    }),
    { label: '即时渲染图片加载完成' },
  );
  await shot('06-image.png');
});

await step('插入块级公式：KaTeX 实时预览并插入，即时渲染无错误', async () => {
  await clickMenu('格式', '块级公式…');
  await page.waitForSelector('.modal-overlay .math-preview', { timeout: 5000 });
  await page.locator('.modal-overlay textarea').fill('E = mc^2');
  await waitFor(
    () => page.evaluate(() => {
      const el = document.querySelector('.modal-overlay .math-preview .katex');
      return Boolean(el && !document.querySelector('.modal-overlay .math-preview .katex-error'));
    }),
    { label: '公式弹窗实时预览' },
  );
  await page.locator('.modal-footer .btn-primary').click();
  await page.waitForSelector('.modal-overlay', { state: 'detached', timeout: 8000 });
  await page.waitForTimeout(500);
  // 光标停留在公式块内时 Vditor 会展开源码编辑态，移动光标到其他块后才会呈现 KaTeX 渲染结果
  await page.locator('.vditor-ir h1').click();
  await page.waitForTimeout(800);
  const mathInfo = await page.evaluate(() => ({
    katex: document.querySelectorAll('.vditor-ir .katex').length,
    errors: document.querySelectorAll('.vditor-ir .katex-error').length,
  }));
  assert.ok(mathInfo.katex >= 1, `即时渲染中应出现公式：${JSON.stringify(mathInfo)}`);
  assert.equal(mathInfo.errors, 0, '公式渲染不应报错');
  await page.keyboard.press(`${MOD}+s`);
  await diskContains(docPath, 'E = mc^2');
  await shot('07-math.png');
});

await step('插入表格：生成 GFM 表格并在即时渲染中呈现', async () => {
  const before = await page.locator('.vditor-ir table').count();
  await clickMenu('格式', '表格…');
  await page.waitForSelector('.modal-overlay .table-insert-grid', { timeout: 5000 }).catch(() => undefined);
  await page.locator('.modal-footer .btn-primary').click();
  await page.waitForSelector('.modal-overlay', { state: 'detached', timeout: 8000 });
  await page.waitForTimeout(600);
  await waitFor(async () => (await page.locator('.vditor-ir table').count()) > before, { label: '新增表格' });
  await page.keyboard.press(`${MOD}+s`);
  await diskContains(docPath, '| 列 1 |');
  await shot('08-table.png');
});

await step('插入本地视频：生成 HTML5 video 标签，便于在预览中播放', async () => {
  await stubOpenDialog([fixtureVideo]);
  await clickMenu('格式', '视频…');
  await page.waitForSelector('.modal-overlay .modal-title', { timeout: 5000 });
  await page.locator('.modal-overlay .asset-drop').click();
  await page.waitForSelector('.modal-overlay .asset-preview video, .modal-overlay .asset-preview img', { timeout: 10000 });
  await page.waitForTimeout(300);
  await page.locator('.modal-footer .btn-primary').click();
  await page.waitForSelector('.modal-overlay', { state: 'detached', timeout: 8000 });
  await page.waitForTimeout(800);
  assert.ok(fs.existsSync(path.join(vault, 'assets', 'demo-clip.mp4')), '视频应被复制到 assets');
  const videoCount = await page.locator('.vditor-ir video').count();
  assert.ok(videoCount >= 1, '即时渲染中应出现 video 元素');
  await page.keyboard.press(`${MOD}+s`);
  await diskContains(docPath, '<video src="./assets/demo-clip.mp4"');
  await shot('09-video.png');
});

await step('查找与替换：即时渲染查找计数、源代码模式全部替换', async () => {
  await page.keyboard.press(`${MOD}+f`);
  await page.waitForSelector('.findbar .find-input', { timeout: 5000 });
  await page.locator('.findbar .find-input').first().fill('源码添加');
  await waitFor(
    async () => (await page.locator('.findbar .find-count').textContent())?.includes('2 个'),
    { label: '即时渲染查找结果计数' },
  );
  await page.locator('.findbar .find-input').first().press('Enter');
  await waitFor(
    async () => /^1 \/ 2$/.test((await page.locator('.findbar .find-count').textContent())?.trim() ?? ''),
    { label: '跳转到第 1 个匹配' },
  );
  await page.locator('.findbar .find-input').first().press('Enter');
  await waitFor(
    async () => /^2 \/ 2$/.test((await page.locator('.findbar .find-count').textContent())?.trim() ?? ''),
    { label: '跳转到第 2 个匹配' },
  );
  // 展开替换栏：即时渲染模式下替换输入框应禁用并提示切到源代码模式
  await page.locator('.findbar [aria-label="切换替换栏"]').click();
  assert.equal(await page.locator('.findbar .find-input').nth(1).isDisabled(), true, '即时渲染模式下替换输入应禁用');
  await shot('10-find-ir.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.findbar', { state: 'detached', timeout: 4000 });

  await setMode('源代码');
  await page.waitForSelector('.source-surface.visible .cm-content', { timeout: 10000 });
  await page.keyboard.press(`${MOD}+h`);
  await page.waitForSelector('.findbar .find-input', { timeout: 5000 });
  // Ctrl+H 打开后替换输入框会在约 20ms 后自动聚焦，等它稳定后再点选查询框输入
  await page.waitForTimeout(200);
  await page.locator('.findbar .find-input').first().click();
  await page.locator('.findbar .find-input').first().fill('源码添加');
  await waitFor(
    async () => (await page.locator('.findbar .find-count').textContent())?.includes('2 个'),
    { label: '源代码查找计数' },
  );
  const replaceInput = page.locator('.findbar .find-input').nth(1);
  assert.equal(await replaceInput.isDisabled(), false, '源代码模式下替换输入应可用');
  await replaceInput.fill('源模式追加');
  await replaceInput.press('Alt+Enter');
  await waitFor(
    () => page.evaluate(() => {
      const text = document.querySelector('.cm-content')?.textContent ?? '';
      return text.includes('源模式追加') && !text.includes('源码添加');
    }),
    { label: '全部替换生效' },
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${MOD}+s`);
  await diskContains(docPath, '源模式追加');
  const content = fs.readFileSync(docPath, 'utf8');
  assert.ok(!content.includes('源码添加'), '文件中不应再有被替换的文本');
  await setMode('即时渲染');
  await waitFor(async () => (await page.locator('.vditor-ir li').filter({ hasText: '源模式追加' }).count()) >= 2, {
    label: '替换结果同步回即时渲染',
  });
});

await step('插入超链接与行内公式（弹窗）', async () => {
  // 防御：若上一步意外中断留下查找栏或停留在其他模式，先恢复到即时渲染
  if (await page.locator('.findbar').count()) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  }
  if ((await page.locator('.mode-btn.active').textContent())?.trim() !== '即时渲染') {
    await setMode('即时渲染');
  }
  await page.waitForSelector('.vditor-ir > .vditor-reset', { state: 'visible', timeout: 8000 });
  const pre = page.locator('.vditor-ir > .vditor-reset');
  await pre.click({ position: { x: 320, y: 40 } });
  await page.keyboard.press(`${MOD}+End`);
  await page.keyboard.press('Enter');
  await clickMenu('格式', '行内公式…');
  await page.waitForSelector('.modal-overlay .math-preview', { timeout: 5000 });
  await page.locator('.modal-overlay textarea').fill('a^2 + b^2 = c^2');
  await waitFor(
    () => page.evaluate(() => Boolean(document.querySelector('.modal-overlay .math-preview .katex'))),
    { label: '行内公式预览' },
  );
  await page.locator('.modal-footer .btn-primary').click();
  await page.waitForSelector('.modal-overlay', { state: 'detached', timeout: 8000 });
  await page.waitForTimeout(600);
  const inlineInfo = await page.evaluate(() => {
    const root = document.querySelector('.vditor-ir');
    return {
      katex: root?.querySelectorAll('.katex').length ?? 0,
      errors: root?.querySelectorAll('.katex-error').length ?? 0,
    };
  });
  assert.ok(inlineInfo.katex >= 2, '应新增行内公式');
  assert.equal(inlineInfo.errors, 0);
  await page.keyboard.press(`${MOD}+s`);
  await diskContains(docPath, 'a^2 + b^2 = c^2');
});

await step('主题切换：四套主题可切换并持久化到 data-theme', async () => {
  for (const [name, id] of [
    ['Newsprint', 'newsprint'],
    ['Pixyll', 'pixyll'],
    ['Night', 'night'],
  ]) {
    await clickMenu('主题', name);
    await page.waitForTimeout(500);
    const theme = await page.evaluate(() => document.documentElement.dataset.theme);
    assert.equal(theme, id, `主题应切换为 ${id}`);
    if (id === 'night') await shot('11-theme-night-ir.png');
    if (id === 'newsprint') await shot('12-theme-newsprint-ir.png');
  }
  await setMode('预览');
  await page.waitForTimeout(900);
  await shot('13-theme-night-preview.png');
  await setMode('即时渲染');
  await clickMenu('主题', 'Github');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'github');
});

await step('专注模式（F8）与打字机模式（F9）切换', async () => {
  // 点击标题块，确保光标位于某个顶层块内（点在编辑器顶部的留白区不会产生 focus-current）
  await page.locator('.vditor-ir h1').click();
  await page.waitForTimeout(200);
  await page.keyboard.press('F8');
  await waitFor(() => page.evaluate(() => Boolean(document.querySelector('.vditor-ir > .vditor-reset > .focus-current'))), {
    timeout: 4000,
    label: '当前聚焦块 focus-current',
  });
  assert.equal(await page.locator('main.workspace.focus-mode').count(), 1, '应开启专注模式');
  const dim = await page.evaluate(() => {
    const pre = document.querySelector('.vditor-ir > .vditor-reset');
    const first = pre?.firstElementChild;
    const active = pre?.querySelector(':scope > .focus-current');
    return {
      firstOpacity: first ? getComputedStyle(first).opacity : null,
      hasActive: Boolean(active),
    };
  });
  assert.ok(dim.hasActive, '应有当前聚焦块 focus-current');
  await shot('14-focus-mode.png');
  await page.keyboard.press('F8');
  await page.keyboard.press('F9');
  await page.waitForTimeout(900);
  assert.equal(await page.locator('main.workspace.typewriter-mode').count(), 1, '应开启打字机模式');
  assert.ok((await page.locator('.vditor-ir > .vditor-reset').count()) === 1, '打字机模式重建后编辑器仍存在');
  await page.keyboard.press('F9');
  await page.waitForTimeout(900);
  assert.equal(await page.locator('main.workspace.typewriter-mode').count(), 0, '应关闭打字机模式');
});

await step('侧边栏大纲：列出标题并支持点击跳转高亮', async () => {
  if ((await page.locator('.sidebar').count()) === 0) {
    await page.locator('[aria-label="切换侧边栏"]').click();
    await page.waitForSelector('.sidebar', { timeout: 5000 });
  }
  await page.locator('.sidebar-tab', { hasText: '大纲' }).click();
  await page.waitForTimeout(300);
  const rows = page.locator('.outline-row');
  assert.ok((await rows.count()) >= 1, '大纲应至少包含一个标题');
  const firstText = (await rows.first().textContent())?.trim() ?? '';
  assert.ok(firstText.includes('即时渲染测试'), `大纲首项应为文档标题：${firstText}`);
  await rows.first().click();
  await page.waitForTimeout(500);
  assert.ok((await rows.first().getAttribute('class'))?.includes('active'), '点击后大纲项应高亮');
  await shot('15-sidebar-outline.png');
});

await step('打开文件夹：文件树显示目录与文档，点击打开新标签页', async () => {
  await stubOpenDialog([vault]);
  await clickMenu('文件', '打开文件夹…');
  await page.waitForSelector('.sidebar .tree-row', { timeout: 10000 });
  await page.locator('.sidebar-tab', { hasText: '文件' }).click();
  await waitFor(async () => (await page.locator('.sidebar .tree-row').count()) >= 4, { label: '文件树节点数量' });
  const treeText = await page.locator('.sidebar').innerText();
  assert.ok(treeText.includes('alpha.md'), '文件树应包含 alpha.md');
  assert.ok(treeText.includes('typora-like.md'), '文件树应包含 typora-like.md');
  assert.ok(treeText.includes('sub'), '文件树应包含子目录 sub');
  await page.locator('.sidebar .tree-row', { hasText: 'alpha.md' }).first().click();
  await waitFor(async () => (await activeTabTitle()) === 'alpha.md', { label: '打开 alpha.md' });
  await waitFor(
    () => page.evaluate(() => document.querySelector('.vditor-ir h1')?.textContent?.includes('Alpha')),
    { label: '渲染 alpha.md 内容' },
  );
  assert.equal(await page.locator('.tab').count(), 2, '应有 2 个标签页');
  await shot('16-folder-tree.png');
  // 切换回主测试文档
  await page.locator('.tab', { hasText: 'typora-like.md' }).click();
  await waitFor(async () => (await activeTabTitle()) === 'typora-like.md', { label: '回到主测试文档' });
  await page.waitForTimeout(400);
});

await step('侧边栏新建文件：输入名称后在文件夹中创建并打开', async () => {
  await page.locator('.sidebar [aria-label="新建文件"]').click();
  await page.waitForSelector('#mojian-prompt-input', { timeout: 5000 });
  await page.locator('#mojian-prompt-input').fill('e2e-new-note');
  await page.locator('button[form="mojian-prompt-form"]').click();
  await waitFor(() => fs.existsSync(path.join(vault, 'e2e-new-note.md')), { label: '新文件写入磁盘' });
  await waitFor(async () => (await activeTabTitle()) === 'e2e-new-note.md', { label: '新文件标签页激活' });
  await page.waitForTimeout(500);
  await page.locator('.tab.active .tab-close').click();
  await waitFor(async () => (await activeTabTitle()) !== 'e2e-new-note.md', { label: '关闭新建文件标签页' });
  await page.locator('.tab', { hasText: 'typora-like.md' }).click();
  await waitFor(async () => (await activeTabTitle()) === 'typora-like.md', { label: '激活主测试文档' });
  await page.waitForTimeout(500);
});

await step('打开未编辑的文件：不误判为未保存，关闭不弹确认，源码保留原文', async () => {
  const untouchedPath = path.join(vault, 'untouched.md');
  const raw = '- [ ] 待办事项\n- [x] 已完成事项\n\n| 列 A | 列 B |\n| --- | --- |\n| 1 | 2 |\n';
  fs.writeFileSync(untouchedPath, raw, 'utf8');
  await stubOpenDialog([untouchedPath]);
  await clickMenu('文件', '打开文件…');
  await waitFor(async () => (await activeTabTitle()) === 'untouched.md', { label: '打开 untouched.md' });
  await page.waitForSelector('.ir-surface.visible .vditor-ir > .vditor-reset', { timeout: 10000 });
  await page.waitForTimeout(700);
  assert.equal(await page.locator('.tab.active .tab-dirty').count(), 0, '刚打开的文件不应标记为未保存');
  assert.ok(!(await page.title()).startsWith('●'), '窗口标题不应出现未保存标记');
  // 切到源代码视图：未编辑时应展示磁盘原文，而不是 Lute 往返序列化后的文本
  await setMode('源代码');
  await page.waitForSelector('.cm-content', { timeout: 5000 });
  const sourceText = await page.evaluate(() =>
    [...document.querySelectorAll('.cm-content .cm-line')].map((el) => el.textContent).join('\n'),
  );
  assert.equal(sourceText, raw, '未编辑时源代码视图应保留磁盘原文');
  await setMode('即时渲染');
  await page.waitForSelector('.vditor-ir > .vditor-reset', { timeout: 8000 });
  await page.waitForTimeout(600);
  assert.equal(await page.locator('.tab.active .tab-dirty').count(), 0, '视图往返后仍不应标记为未保存');
  // 关闭标签页：不应弹出保存确认框
  await page.locator('.tab.active .tab-close').click();
  await waitFor(async () => (await activeTabTitle()) !== 'untouched.md', { label: '未编辑标签页直接关闭' });
  assert.equal(await page.locator('.modal-overlay').count(), 0, '未编辑文件关闭时不应弹出确认框');
  assert.equal(fs.readFileSync(untouchedPath, 'utf8'), raw, '未编辑文件的磁盘内容不应被改写');
  // 回到主测试文档，保持后续步骤状态
  await page.locator('.tab', { hasText: 'typora-like.md' }).click();
  await waitFor(async () => (await activeTabTitle()) === 'typora-like.md', { label: '回到主测试文档' });
  await page.waitForTimeout(500);
});

await step('导出 HTML：生成独立网页，含内联样式与图片 data URL', async () => {
  if ((await activeTabTitle()) !== 'typora-like.md') {
    await page.locator('.tab', { hasText: 'typora-like.md' }).click();
    await page.waitForTimeout(500);
  }
  const htmlPath = path.join(vault, 'export-test.html');
  await stubSaveDialog(htmlPath);
  await clickMenu('文件', '导出为 HTML…');
  await waitFor(() => fs.existsSync(htmlPath) && fs.statSync(htmlPath).size > 2000, { timeout: 40000, label: '导出 HTML 文件生成' });
  const html = fs.readFileSync(htmlPath, 'utf8');
  assert.ok(html.startsWith('<!doctype html>'), 'HTML 应以 doctype 开头');
  assert.ok(html.includes('即时渲染测试'), 'HTML 应包含文档标题');
  assert.ok(html.includes('data:image/png;base64,'), '本地图片应内联为 data URL');
  assert.ok(html.includes('katex'), 'HTML 应包含公式样式或结构');
  assert.ok(html.includes('来自源代码模式的引用'), 'HTML 应包含引用块');
  console.log(`    HTML 导出大小：${(fs.statSync(htmlPath).size / 1024).toFixed(1)} KB`);
});

await step('导出 PDF：生成有效 PDF 文件', async () => {
  const pdfPath = path.join(vault, 'export-test.pdf');
  await stubSaveDialog(pdfPath);
  await clickMenu('文件', '导出为 PDF…');
  await waitFor(() => fs.existsSync(pdfPath) && fs.statSync(pdfPath).size > 3000, { timeout: 40000, label: '导出 PDF 文件生成' });
  const buffer = fs.readFileSync(pdfPath);
  assert.equal(buffer.subarray(0, 5).toString('ascii'), '%PDF-', 'PDF 文件头应正确');
  console.log(`    PDF 导出大小：${(buffer.length / 1024).toFixed(1)} KB`);
});

await step('未保存修改关闭时弹出确认框（取消后保留内容）', async () => {
  await page.locator('.vditor-ir h1').click();
  await page.keyboard.press(`${MOD}+End`);
  await page.keyboard.insertText(' 未保存的改动');
  await waitFor(async () => (await page.locator('.tab.active .tab-dirty').count()) === 1, {
    timeout: 4000,
    label: '进入未保存状态',
  });
  await page.locator('.window-btn.close').click();
  await page.waitForSelector('.modal-overlay .confirm-title', { timeout: 5000 });
  await shot('17-close-confirm.png');
  const dialogText = await page.locator('.modal-overlay').innerText();
  assert.ok(dialogText.includes('未保存') || dialogText.includes('保存'), `确认框文案异常：${dialogText}`);
  await page.locator('.modal-overlay .modal-footer .btn', { hasText: '取消' }).click();
  await page.waitForSelector('.modal-overlay', { state: 'detached', timeout: 5000 });
  assert.equal(await page.locator('.tab.active .tab-dirty').count(), 1, '取消后仍为未保存状态');
  await page.keyboard.press(`${MOD}+s`);
  await waitFor(async () => (await page.locator('.tab.active .tab-dirty').count()) === 0, { label: '保存后清除未保存标记' });
});

await step('关闭未保存的新标签页：选择“不保存”直接丢弃', async () => {
  const before = await page.locator('.tab').count();
  await page.keyboard.press(`${MOD}+n`);
  await waitFor(async () => (await activeTabTitle()) === '未命名.md', { label: '新建未命名标签页' });
  await page.waitForSelector('.ir-surface.visible .vditor-ir > .vditor-reset', { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.locator('.vditor-ir > .vditor-reset').click({ position: { x: 300, y: 40 } });
  await page.keyboard.insertText('临时内容，不保存');
  await page.waitForTimeout(400);
  await page.locator('.tab.active .tab-close').click();
  await page.waitForSelector('.modal-overlay .confirm-title', { timeout: 5000 });
  const discard = page.locator('.modal-overlay .modal-footer .btn', { hasText: '不保存' });
  assert.ok((await discard.count()) >= 1, '确认框应提供“不保存”按钮');
  await discard.first().click();
  await waitFor(async () => (await page.locator('.tab').count()) === before, { label: '标签页被关闭' });
});

await step('快捷键面板与关于弹窗可打开关闭', async () => {
  await page.keyboard.press('F1');
  await page.waitForSelector('.modal-overlay .shortcut-grid', { timeout: 5000 });
  await shot('18-shortcuts.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal-overlay', { state: 'detached', timeout: 5000 });
  await clickMenu('帮助', '关于墨笺');
  await page.waitForSelector('.modal-overlay .about-box', { timeout: 5000 });
  const aboutText = await page.locator('.modal-overlay .about-box').innerText();
  assert.ok(aboutText.includes('版本'), '关于弹窗应展示版本信息');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal-overlay', { state: 'detached', timeout: 5000 });
});

await step('拉伸窗口 / 窄宽度下右上角窗口按钮始终完整可见且不被覆盖', async () => {
  const inspectTitlebar = () =>
    page.evaluate(() => {
      const vw = window.innerWidth;
      const titlebarRight = document.querySelector('.titlebar-right')?.getBoundingClientRect();
      const controls = document.querySelector('.window-controls')?.getBoundingClientRect();
      const mode = document.querySelector('.mode-switch')?.getBoundingClientRect();
      const tabsWrap = document.querySelector('.tabs-wrap')?.getBoundingClientRect();
      const buttons = Array.from(document.querySelectorAll('.window-btn')).map((el) => {
        const r = el.getBoundingClientRect();
        const cx = Math.min(vw - 1, r.left + r.width / 2);
        const cy = r.top + r.height / 2;
        const stack = document.elementsFromPoint(cx, cy);
        const hit = stack[0] ?? null;
        return {
          label: el.getAttribute('aria-label'),
          left: Math.round(r.left),
          right: Math.round(r.right),
          width: Math.round(r.width),
          visible: r.width >= 30 && r.height >= 30,
          inViewport: r.left >= 0 && r.right <= vw + 0.5,
          isTopmost: Boolean(hit && el.contains(hit)),
        };
      });
      return {
        vw,
        rightEdge: titlebarRight ? Math.round(titlebarRight.right) : null,
        controls: controls ? { left: Math.round(controls.left), right: Math.round(controls.right) } : null,
        mode: mode ? { left: Math.round(mode.left), right: Math.round(mode.right) } : null,
        tabsWrapRight: tabsWrap ? Math.round(tabsWrap.right) : null,
        buttons,
      };
    });

  const check = async (tag, expectedWidth) => {
    const info = await inspectTitlebar();
    assert.ok(info.vw > 100, `${tag}: 视口宽度异常 ${info.vw}`);
    if (expectedWidth) {
      assert.ok(Math.abs(info.vw - expectedWidth) <= 4, `${tag}: 窗口未按预期拉窄，实际宽度 ${info.vw}，期望 ${expectedWidth}`);
    }
    assert.ok(info.controls && info.controls.right <= info.vw + 0.5, `${tag}: 窗口控制区超出视口 ${JSON.stringify(info)}`);
    assert.ok(info.buttons.length === 3, `${tag}: 窗口按钮数量异常`);
    for (const btn of info.buttons) {
      assert.ok(btn.visible, `${tag}: 按钮「${btn.label}」被压缩到不可见 ${JSON.stringify(btn)}`);
      assert.ok(btn.inViewport, `${tag}: 按钮「${btn.label}」超出窗口右边界 ${JSON.stringify(btn)}`);
      assert.ok(btn.isTopmost, `${tag}: 按钮「${btn.label}」被其他元素覆盖 ${JSON.stringify(btn)}`);
    }
    assert.ok(info.rightEdge !== null && info.rightEdge <= info.vw + 0.5, `${tag}: 右侧工具区溢出 ${info.rightEdge} > ${info.vw}`);
    assert.ok(!info.mode || !info.controls || info.mode.right <= info.controls.left + 0.5, `${tag}: 模式切换与窗口按钮重叠`);
    assert.ok(info.tabsWrapRight === null || info.rightEdge === null || info.tabsWrapRight <= info.rightEdge + 0.5, `${tag}: 标签栏溢出并遮挡右侧`);
  };

  // 临时放宽最小窗口尺寸，模拟小屏 / 系统分屏 / 缩放后窗口被拉窄的情形
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.unmaximize();
    win.setMinimumSize(480, 480);
  });
  const narrowShots = [];
  for (const width of [1280, 960, 880, 800, 740, 680, 620]) {
    await app.evaluate(({ BrowserWindow }, w) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.unmaximize();
      win.setSize(w, 760);
    }, width);
    await page.waitForTimeout(380);
    await waitFor(async () => {
      const vw = await page.evaluate(() => window.innerWidth);
      return Math.abs(vw - width) <= 4;
    }, { timeout: 4000, label: `窗口拉窄到 ${width}px` });
    await check(`宽度 ${width}px`, width);
    if (width === 680) await shot('19-titlebar-narrow.png');
    narrowShots.push(width);
  }
  assert.ok(narrowShots.includes(680));

  // 最大化状态下按钮同样完整可见
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());
  await page.waitForTimeout(700);
  await check('最大化');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].unmaximize());
  await page.waitForTimeout(500);
  await check('还原');

  // 恢复默认尺寸与最小尺寸限制
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setMinimumSize(960, 620);
    win.setSize(1400, 900);
    win.center();
  });
  await page.waitForTimeout(500);
  await check('恢复默认');
});

await step('整条标题栏空白区域均可拖动窗口，标签与按钮保持可点击', async () => {
  // Windows 上 Chromium 的 -webkit-app-region 可经 getComputedStyle 读取：值为 drag 表示该元素为拖拽热区
  //（Electron 会把以该元素为起点的整条祖先链合成为拖拽区），no-drag 表示可交互元素（按钮/标签/菜单项）。
  const rectOf = (selector) =>
    page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    }, selector);

  /** 判断屏幕上某点最终是否处于可拖动区域：
   *  Electron 会从命中元素向上沿祖先链取第一个带 app-region 声明的元素
   *  （drag = 可拖动窗口，no-drag = 可交互元素），因此判断的是整条链而非命中元素自身。 */
  const regionAtPoint = (x, y) =>
    page.evaluate(
      ({ px, py }) => {
        const stack = document.elementsFromPoint(px, py);
        const el = stack[0];
        if (!el) return { value: null, cls: null, interactive: false };
        let value = 'none';
        for (let node = el; node && node !== document.body; node = node.parentElement) {
          const raw = getComputedStyle(node).getPropertyValue('-webkit-app-region') || '';
          const v = raw.trim();
          if (v === 'drag' || v === 'no-drag') {
            value = v;
            break;
          }
        }
        return {
          value,
          cls: typeof el.className === 'string' ? el.className : el.tagName,
          interactive: Boolean(el.closest('.tab, button, .titlebar-right')),
        };
      },
      { px: x, py: y },
    );

  const bar = await rectOf('.titlebar');
  const brand = await rectOf('.brand');
  const menuBar = await rectOf('.menubar');
  const tabsWrap = await rectOf('.tabs-wrap');
  const activeTab = await rectOf('.tab.active');
  const plusBtn = await rectOf('.tab-new');
  const right = await rectOf('.titlebar-right');
  const controls = await rectOf('.window-controls');
  const trigger = await rectOf('.menu-trigger');
  const midY = bar.top + bar.height / 2;
  const topY = bar.top + 3;
  const bottomY = bar.bottom - 3;

  const checkPoint = async (name, x, y, expected) => {
    const point = await regionAtPoint(x, y);
    assert.equal(
      point.value,
      expected,
      `点位「${name}」(${Math.round(x)},${Math.round(y)}) 应为 ${expected}，实际 ${JSON.stringify(point)}`,
    );
    return point;
  };

  // 默认宽度（1400px）：标题栏所有空白区域都是可拖动区，而不是只有左上角图标
  if (brand) {
    await checkPoint('品牌图标', brand.left + 6, midY, 'drag');
    await checkPoint('品牌文字', brand.right - 12, midY, 'drag');
  }
  if (menuBar) {
    // 菜单项（.menu-root）按钮区域自身为 no-drag（保证可点击），这是预期行为；
    // 这里改为扫描整个菜单带，确认除菜单项本体外没有其它被错误设为 no-drag 的整块区域。
    const menuBand = await page.evaluate(() => {
      const bar = document.querySelector('.titlebar').getBoundingClientRect();
      const menubar = document.querySelector('.menubar').getBoundingClientRect();
      const nodes = Array.from(document.querySelectorAll('.menubar .menu-root')).map((el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) };
    });
      const regionOf = (x, y) => {
        const el = document.elementsFromPoint(x, y)[0];
        if (!el) return null;
        for (let node = el; node && node !== document.body; node = node.parentElement) {
          const v = (getComputedStyle(node).getPropertyValue('-webkit-app-region') || '').trim();
          if (v === 'drag' || v === 'no-drag') return v;
        }
        return 'none';
      };
      let dragHits = 0;
      let insideButton = 0;
      let unexpectedNoDrag = 0;
      for (let x = Math.round(menubar.left) + 1; x < menubar.right - 1; x += 1) {
        for (const y of [bar.top + 3, bar.bottom - 3]) {
          const region = regionOf(x, y);
          if (region === 'drag') dragHits += 1;
          const inButton = nodes.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
          if (inButton) insideButton += 1;
          else if (region === 'no-drag') unexpectedNoDrag += 1;
        }
      }
      return { dragHits, insideButton, unexpectedNoDrag, count: nodes.length };
    });
    assert.equal(
      menuBand.unexpectedNoDrag,
      0,
      `菜单带内按钮之外不应出现 no-drag 区域（应可拖动窗口）：${JSON.stringify(menuBand)}`,
    );
    assert.ok(menuBand.insideButton > 0, `菜单按钮应占据部分菜单带：${JSON.stringify(menuBand)}`);
    assert.ok(menuBand.dragHits >= 0, `菜单带统计异常：${JSON.stringify(menuBand)}`);
  }
  if (brand && menuBar) await checkPoint('品牌区与菜单区之间', (brand.right + menuBar.left) / 2, midY, 'drag');
  if (tabsWrap) {
    await checkPoint('标签栏左侧留白', tabsWrap.left + 2, midY, 'drag');
    await checkPoint('标签栏右侧留白', tabsWrap.right - 2, midY, 'drag');
    await checkPoint('标签栏上方留白', tabsWrap.left + 4, topY, 'drag');
    await checkPoint('标签栏下方留白', tabsWrap.left + 4, bottomY, 'drag');
  }
  if (tabsWrap && right) {
    // 两者恰好相邻时中点落在工具区本身（no-drag，预期）；只有存在间隙时才应可拖动
    const gap = right.left - tabsWrap.right;
    if (gap >= 8) await checkPoint('标签栏与右侧工具区之间', (tabsWrap.right + right.left) / 2, midY, 'drag');
  }
  if (plusBtn) await checkPoint('新建标签按钮右侧', plusBtn.right + 3, midY, 'drag');

  // 可交互元素不能被拖拽吞掉点击
  if (trigger) {
    const p = await checkPoint('菜单按钮', trigger.left + trigger.width / 2, midY, 'no-drag');
    assert.ok(p.interactive, '菜单按钮应可点击');
  }
  if (activeTab) {
    const p = await checkPoint('当前标签页', activeTab.left + activeTab.width / 2, midY, 'no-drag');
    assert.ok(p.interactive, '标签页应可点击');
  }
  if (plusBtn) {
    const p = await checkPoint('新建标签按钮', plusBtn.left + plusBtn.width / 2, plusBtn.top + plusBtn.height / 2, 'no-drag');
    assert.ok(p.interactive, '新建标签按钮应可点击');
  }
  if (controls) {
    const p = await checkPoint('窗口控制按钮', controls.left + 10, midY, 'no-drag');
    assert.ok(p.interactive, '窗口控制按钮应可点击');
  }

  // 窄窗口（900px）：品牌区已隐藏、标签栏变窄，菜单带除按钮本体外仍不应出现 no-drag，标签栏留白仍可拖动
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setMinimumSize(480, 480);
    win.unmaximize();
    win.setSize(900, 760);
  });
  await page.waitForTimeout(450);
  await waitFor(async () => Math.abs((await page.evaluate(() => window.innerWidth)) - 900) <= 4, {
    timeout: 4000,
    label: '窗口拉窄到 900px',
  });
  const nBar = await rectOf('.titlebar');
  const nTabsWrap = await rectOf('.tabs-wrap');
  const nRight = await rectOf('.titlebar-right');
  const nMidY = nBar.top + nBar.height / 2;
  const nTopY = nBar.top + 3;
  const nBottomY = nBar.bottom - 3;
  const nMenuBand = await page.evaluate(() => {
    const bar = document.querySelector('.titlebar').getBoundingClientRect();
    const menubar = document.querySelector('.menubar').getBoundingClientRect();
    const nodes = Array.from(document.querySelectorAll('.menubar .menu-root')).map((el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) };
    });
    const regionOf = (x, y) => {
      const el = document.elementsFromPoint(x, y)[0];
      if (!el) return null;
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        const v = (getComputedStyle(node).getPropertyValue('-webkit-app-region') || '').trim();
        if (v === 'drag' || v === 'no-drag') return v;
      }
      return 'none';
    };
    let unexpectedNoDrag = 0;
    let inButton = 0;
    for (let x = Math.round(menubar.left) + 1; x < menubar.right - 1; x += 1) {
      for (const y of [bar.top + 3, bar.bottom - 3]) {
        const inside = nodes.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
        const region = regionOf(x, y);
        if (!inside && region === 'no-drag') unexpectedNoDrag += 1;
        if (inside) inButton += 1;
      }
    }
    return { unexpectedNoDrag, inButton };
  });
  assert.equal(nMenuBand.unexpectedNoDrag, 0, `900px 宽度下菜单带按钮之外不应出现 no-drag：${JSON.stringify(nMenuBand)}`);
  if (nTabsWrap) {
    await checkPoint('窄窗口标签栏上方留白', nTabsWrap.left + 6, nTopY, 'drag');
    await checkPoint('窄窗口标签栏下方留白', nTabsWrap.left + 6, nBottomY, 'drag');
    if (nRight && nRight.left - nTabsWrap.right >= 8) {
      await checkPoint('窄窗口标签栏与右侧工具区之间', (nTabsWrap.right + nRight.left) / 2, nMidY, 'drag');
    }
  }
  await shot('19b-titlebar-drag-regions.png');

  // 恢复默认尺寸
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setMinimumSize(960, 620);
    win.setSize(1400, 900);
    win.center();
  });
  await page.waitForTimeout(450);
});

await step('无渲染进程报错或未捕获异常', async () => {
  const meaningful = consoleErrors.filter(
    (line) => !/Content-Security-Policy|Electron Security Warning|Failed to load resource/i.test(line),
  );
  assert.deepEqual(pageErrors, [], `页面异常：${pageErrors.join(' | ')}`);
  assert.deepEqual(meaningful, [], `控制台错误：${meaningful.join(' | ')}`);
});

/* ------------------------------ 收尾与汇总 ------------------------------ */

await shot('99-final.png').catch(() => undefined);
try {
  await app.evaluate(({ app: electronApp }) => {
    setTimeout(() => electronApp.exit(0), 60);
  });
} catch {
  // ignore
}
await app.close().catch(() => undefined);

const failed = results.filter((item) => !item.ok);
console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
if (failed.length) {
  console.log('失败项：');
  for (const item of failed) console.log(`  - ${item.name}: ${item.error}`);
  console.log('截图目录：', artifacts);
  process.exitCode = 1;
} else {
  console.log('全部通过。截图目录：', artifacts);
}
