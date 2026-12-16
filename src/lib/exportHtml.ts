import type { ThemeId } from '../types';
import { dirname, escapeHtml, isPathInside, joinPath } from './utils';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function fetchAsDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > 8 * 1024 * 1024) return null;
    const mime = response.headers.get('content-type') || 'application/octet-stream';
    const cleanMime = mime.split(';')[0].trim();
    return `data:${cleanMime};base64,${arrayBufferToBase64(buffer)}`;
  } catch {
    return null;
  }
}

/** 将 CSS 中的本地资源引用（字体、图片）替换为 data URL，保证导出的 HTML 独立可用。 */
async function inlineCssUrls(css: string, cssUrl: string, cache: Map<string, string | null>): Promise<string> {
  const refs = new Set<string>();
  const urlPattern = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = urlPattern.exec(css)) !== null) {
    const ref = match[2].trim();
    if (!ref || ref.startsWith('data:') || ref.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(ref)) continue;
    try {
      const absolute = new URL(ref, cssUrl).href;
      if (absolute.startsWith('http://localhost') || absolute.startsWith('mflow://') || absolute.startsWith(location.origin)) {
        refs.add(absolute);
      }
    } catch {
      // ignore
    }
  }

  const replacements = new Map<string, string>();
  for (const ref of refs) {
    if (!cache.has(ref)) cache.set(ref, await fetchAsDataUrl(ref));
    const dataUrl = cache.get(ref);
    if (dataUrl) replacements.set(ref, dataUrl);
  }
  if (replacements.size === 0) return css;

  return css.replace(urlPattern, (whole, _quote, ref: string) => {
    try {
      const absolute = new URL(ref.trim(), cssUrl).href;
      const dataUrl = replacements.get(absolute);
      return dataUrl ? `url("${dataUrl}")` : whole;
    } catch {
      return whole;
    }
  });
}

async function collectStyles(): Promise<string> {
  const chunks: string[] = [];
  const seenHref = new Set<string>();
  const cache = new Map<string, string | null>();

  for (const style of Array.from(document.querySelectorAll('style'))) {
    const text = style.textContent || '';
    if (text.trim()) chunks.push(text);
  }

  for (const link of Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))) {
    const href = link.getAttribute('href');
    if (!href) continue;
    let absolute: string;
    try {
      absolute = new URL(href, location.href).href;
    } catch {
      continue;
    }
    if (seenHref.has(absolute)) continue;
    seenHref.add(absolute);
    try {
      const response = await fetch(absolute);
      if (!response.ok) continue;
      let css = await response.text();
      // @font-face 只保留 woff2，避免重复内嵌 woff / ttf 导致体积膨胀。
      if (/katex/i.test(absolute)) {
        css = css.replace(
          /src:url\(([^)]+\.woff2)\) format\("woff2"\),url\([^;]+;/g,
          'src:url($1) format("woff2");',
        );
      }
      css = await inlineCssUrls(css, absolute, cache);
      chunks.push(css);
    } catch {
      // 某些外部样式（如在线字体）无法获取时直接跳过
    }
  }

  return chunks.join('\n');
}

function decodeLocalRelative(src: string, baseUrl: string): string | null {
  try {
    const url = new URL(src, baseUrl);
    const base = new URL(baseUrl);
    if (url.origin !== base.origin) return null;
    const basePath = base.pathname.endsWith('/') ? base.pathname : `${base.pathname}/`;
    if (!url.pathname.startsWith(basePath)) return null;
    return decodeURIComponent(url.pathname.slice(basePath.length));
  } catch {
    return null;
  }
}

export interface ExportHtmlOptions {
  previewElement: HTMLElement;
  docPath: string | null;
  baseUrl: string;
  title: string;
  theme: ThemeId;
}

export async function buildExportHtml(options: ExportHtmlOptions): Promise<string> {
  const { previewElement, docPath, baseUrl, title, theme } = options;
  const docDir = docPath ? dirname(docPath) : null;

  const clone = previewElement.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.vditor-copy').forEach((el) => el.remove());

  // 本地图片内联为 data URL；本地视频保持相对路径（导出到文档目录即可播放）。
  if (docDir) {
    const images = Array.from(clone.querySelectorAll('img'));
    for (const img of images) {
      const rawSrc = img.getAttribute('src') || '';
      if (!rawSrc || rawSrc.startsWith('data:')) continue;
      const relative = decodeLocalRelative(rawSrc, baseUrl);
      if (!relative) continue;
      const abs = joinPath(docDir, relative);
      if (!isPathInside(docDir, abs)) continue;
      const res = await window.desktop.assetToDataUrl(abs);
      if (res.dataUrl) img.setAttribute('src', res.dataUrl);
    }
  }

  const rewrite = (el: Element, attr: string) => {
    const value = el.getAttribute(attr);
    if (!value) return;
    const relative = decodeLocalRelative(value, baseUrl);
    if (relative !== null) {
      const encoded = relative
        .split('/')
        .map((segment) => encodeURIComponent(segment))
        .join('/');
      el.setAttribute(attr, `./${encoded}`);
    }
  };
  clone.querySelectorAll('video, source, audio').forEach((el) => {
    rewrite(el, 'src');
    rewrite(el, 'poster');
  });
  clone.querySelectorAll('a').forEach((el) => rewrite(el, 'href'));
  clone.querySelectorAll('img').forEach((el) => {
    if (!el.getAttribute('src') || !el.getAttribute('src')!.startsWith('data:')) rewrite(el, 'src');
  });

  const styles = await collectStyles();
  const body = clone.innerHTML;
  const safeTitle = escapeHtml(title || '未命名文档');

  return `<!doctype html>
<html lang="zh-CN" data-theme="${theme}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="generator" content="墨笺 MarkFlow" />
<title>${safeTitle}</title>
<style>
${styles}
</style>
<style>
html, body { height: auto !important; min-height: 100% !important; overflow: auto !important; background: var(--bg-editor) !important; }
body { display: block !important; margin: 0 !important; padding: 0 !important; }
.export-page { box-sizing: border-box; max-width: 920px; margin: 0 auto; padding: 60px 56px 100px; }
.export-page .preview-content { max-width: none !important; padding: 0 !important; margin: 0 !important; }
.export-page .vditor-copy { display: none !important; }
@media (max-width: 720px) { .export-page { padding: 32px 22px 64px; } }
@media print { .export-page { max-width: none; padding: 0; } }
</style>
</head>
<body class="export-body">
<main class="export-page markdown-surface">
<article class="preview-content vditor-reset">${body}</article>
</main>
</body>
</html>`;
}
