import type { Heading, RecentFile, ThemeId } from '../types';

let idCounter = 0;

export function uid(prefix = 'id'): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export function dirname(filePath: string): string {
  const normalized = filePath.replace(/[\\/]+$/, '');
  const index = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  if (index < 0) return '';
  if (index === 0) return normalized.slice(0, 1);
  if (index === 2 && normalized[1] === ':') return normalized.slice(0, 3);
  return normalized.slice(0, index);
}

export function basename(filePath: string): string {
  const normalized = filePath.replace(/[\\/]+$/, '');
  const index = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  return index < 0 ? normalized : normalized.slice(index + 1);
}

export function stripExt(name: string): string {
  const index = name.lastIndexOf('.');
  return index > 0 ? name.slice(0, index) : name;
}

export function joinPath(dir: string, child: string): string {
  if (!dir) return child;
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  const cleanDir = dir.replace(/[\\/]+$/, '');
  const cleanChild = child.replace(/^\.?[\\/]+/, '');
  return `${cleanDir}${sep}${cleanChild}`;
}

export function normalizeKey(p: string): string {
  const normalized = p.replace(/\\/g, '/').replace(/\/+$/, '');
  return /^[a-zA-Z]:/.test(normalized) ? normalized.toLowerCase() : normalized;
}

export function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return normalizeKey(a) === normalizeKey(b);
}

export function isPathInside(parent: string, child: string): boolean {
  const p = normalizeKey(parent);
  const c = normalizeKey(child);
  return c === p || c.startsWith(p.endsWith('/') ? p : `${p}/`);
}

export function replacePathPrefix(target: string, oldPrefix: string, newPrefix: string): string {
  if (!isPathInside(oldPrefix, target)) return target;
  const rest = target.replace(/\\/g, '/').slice(oldPrefix.replace(/\\/g, '/').replace(/\/+$/, '').length);
  return `${newPrefix.replace(/[\\/]+$/, '')}${rest.replace(/\//g, newPrefix.includes('\\') ? '\\' : '/')}`;
}

export function isMarkdownExt(name: string): boolean {
  return /\.(md|markdown|mdown|mkd)$/i.test(name);
}

export function isTextExt(name: string): boolean {
  return /\.(md|markdown|mdown|mkd|txt)$/i.test(name);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatRelativeTime(time: number): string {
  const diff = Date.now() - time;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 172_800_000) return '昨天';
  const date = new Date(time);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return sameYear
    ? `${date.getMonth() + 1} 月 ${date.getDate()} 日`
    : `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

export function timestampForFile(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(
    date.getMinutes(),
  )}${pad(date.getSeconds())}`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 将标题转为稳定的锚点 id，兼容中文。 */
export function slugify(text: string): string {
  const base = text
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'section';
}

export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/==(.*?)==/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1')
    .trim();
}

export function parseHeadings(markdown: string): Heading[] {
  const lines = markdown.split('\n');
  const headings: Heading[] = [];
  let inFence = false;
  let fenceChar = '`';
  let fenceLen = 3;
  let inMath = false;
  let inFrontMatter = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (i === 0 && trimmed === '---') {
      inFrontMatter = true;
      continue;
    }
    if (inFrontMatter) {
      if (trimmed === '---' || trimmed === '...') inFrontMatter = false;
      continue;
    }

    const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        inFence = false;
      }
      continue;
    }
    if (inFence) continue;

    if (trimmed === '$$') {
      inMath = !inMath;
      continue;
    }
    if (inMath) continue;

    const atx = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+[ \t]*)?$/.exec(line);
    if (atx) {
      const text = stripInlineMarkdown(atx[2]);
      if (text) headings.push({ level: atx[1].length, text, line: i + 1, index: headings.length });
      continue;
    }
    if (/^ {0,3}#{1,6}[ \t]*$/.test(line)) continue;

    // Setext 标题
    const next = lines[i + 1];
    if (
      trimmed &&
      !/^ {0,3}([-*+]|\d+[.)])[ \t]+/.test(line) &&
      !/^ {0,3}>/.test(line) &&
      next !== undefined &&
      /^ {0,3}(=+|-+)[ \t]*$/.test(next)
    ) {
      const level = next.trim().startsWith('=') ? 1 : 2;
      const text = stripInlineMarkdown(trimmed);
      if (text) headings.push({ level, text, line: i + 1, index: headings.length });
      i += 1;
    }
  }
  return headings;
}

export function markdownToPlainText(markdown: string): string {
  let text = markdown.replace(/\r\n?/g, '\n');
  text = text.replace(/^---\n[\s\S]*?\n(?:---|\.\.\.)\n?/, '');
  text = text.replace(/```[^\n]*\n([\s\S]*?)```/g, '$1');
  text = text.replace(/~~~[^\n]*\n([\s\S]*?)~~~$/gm, '$1');
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/!\[\[([^\]]+)\]\]/g, '$1');
  text = text.replace(/<[^>]+>/g, ' ');
  text = text.replace(/^\s{0,3}(#{1,6}|>+|[-*+]|\d+[.)])\s+/gm, '');
  text = text.replace(/^\s*\[[ xX]\]\s+/gm, '');
  text = text.replace(/^\s*([-*_]\s*){3,}$/gm, '');
  text = text.replace(/[`*_~=|]/g, ' ');
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1');
  return text;
}

export function countWords(markdown: string): { words: number; chars: number; minutes: number } {
  const plain = markdownToPlainText(markdown);
  const cjk = plain.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g)?.length ?? 0;
  const withoutCjk = plain.replace(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g, ' ');
  const latin = withoutCjk.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
  const words = cjk + latin;
  const chars = plain.replace(/\s+/g, '').length;
  const minutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 300));
  return { words, chars, minutes };
}

export function formatNumber(n: number): string {
  return n.toLocaleString('zh-CN');
}

export function readRecentFiles(): RecentFile[] {
  try {
    const raw = localStorage.getItem('mojian.recentFiles');
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.path === 'string')
      .slice(0, 8) as RecentFile[];
  } catch {
    return [];
  }
}

export function writeRecentFiles(list: RecentFile[]): void {
  try {
    localStorage.setItem('mojian.recentFiles', JSON.stringify(list.slice(0, 8)));
  } catch {
    // ignore
  }
}

export function addRecentFile(list: RecentFile[], path: string, name: string): RecentFile[] {
  const next = [{ path, name, time: Date.now() }, ...list.filter((item) => !samePath(item.path, path))].slice(0, 8);
  writeRecentFiles(next);
  return next;
}

export function removeRecentFile(list: RecentFile[], path: string): RecentFile[] {
  const next = list.filter((item) => !samePath(item.path, path));
  writeRecentFiles(next);
  return next;
}

export const THEMES: { id: ThemeId; name: string; dark: boolean; editorTheme: 'classic' | 'dark' }[] = [
  { id: 'github', name: 'Github', dark: false, editorTheme: 'classic' },
  { id: 'newsprint', name: 'Newsprint', dark: false, editorTheme: 'classic' },
  { id: 'pixyll', name: 'Pixyll', dark: false, editorTheme: 'classic' },
  { id: 'night', name: 'Night', dark: true, editorTheme: 'dark' },
];

export function readStoredTheme(): ThemeId {
  const value = localStorage.getItem('mojian.theme');
  return THEMES.some((t) => t.id === value) ? (value as ThemeId) : 'github';
}

export function readStoredNumber(key: string, fallback: number): number {
  const value = Number(localStorage.getItem(key));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const SAMPLE_MARKDOWN = `# 欢迎使用墨笺 MarkFlow

> 一款安静、专注、完全本地化的 Markdown 写作工具。

## 为什么选择墨笺？

墨笺延续了 **Typora** 的极简写作体验：没有多余的面板，没有复杂的配置，打开就能写。

- 即时渲染：输入 Markdown 语法后立即看到排版效果
- 源代码模式：一键查看并编辑原始 Markdown
- 预览模式：沉浸式阅读最终成稿
- 完全本地：所有文件都保存在你的电脑上

## 快速开始

| 功能 | 快捷键 | 说明 |
| --- | --- | --- |
| 新建文档 | \`Ctrl + N\` | 创建一个空白 Markdown 文件 |
| 打开文件 | \`Ctrl + O\` | 打开本地 .md 文件 |
| 保存 | \`Ctrl + S\` | 保存到当前文件 |
| 切换源代码 | \`Ctrl + /\` | 在即时渲染与源码之间切换 |
| 查找替换 | \`Ctrl + F\` | 在当前文档中查找内容 |

## 数学公式

行内公式示例：质能方程 $E = mc^2$，欧拉恒等式 $e^{i\\pi} + 1 = 0$。

块级公式：

$$
\\int_{-\\infty}^{\\infty} e^{-x^2} \\, dx = \\sqrt{\\pi}
$$

## 代码块

\`\`\`javascript
function greet(name) {
  return \`你好，\${name}！欢迎使用墨笺。\`;
}

console.log(greet('世界'));
\`\`\`

## 图片与视频

通过「格式 → 图片」插入本地图片，墨笺会自动复制到文档同级的 \`assets\` 文件夹，并以相对路径引用。

视频同样支持本地文件与网络地址，插入后会生成 HTML5 视频标签，在预览模式中可直接播放。

## 任务清单

- [x] 完成今日写作目标
- [ ] 整理文章大纲
- [ ] 导出为 PDF 分享给朋友

---

*开始写作吧，愿你笔下的每一个字都恰到好处。*
`;
