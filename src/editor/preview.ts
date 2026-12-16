import Vditor from 'vditor';
import type { ThemeId } from '../types';
import { slugify } from '../lib/utils';
import { DEFAULT_MARKDOWN_OPTIONS } from './ir';

export function assignHeadingIds(root: HTMLElement): void {
  const used = new Map<string, number>();
  root.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((heading) => {
    const text = (heading.textContent || '').trim();
    let id = slugify(text);
    const count = used.get(id) ?? 0;
    used.set(id, count + 1);
    if (count > 0) id = `${id}-${count}`;
    heading.id = id;
  });
}

export async function renderMarkdownPreview(
  element: HTMLElement,
  markdown: string,
  options: { cdn: string; baseUrl: string; theme: ThemeId },
): Promise<void> {
  const dark = options.theme === 'night';
  await Vditor.preview(element as HTMLDivElement, markdown || '', {
    cdn: options.cdn,
    mode: dark ? 'dark' : 'light',
    lang: 'zh_CN',
    icon: 'ant',
    anchor: 0,
    theme: { current: '', path: '' },
    hljs: {
      enable: true,
      style: dark ? 'github-dark' : 'github',
      lineNumber: false,
    },
    math: {
      engine: 'KaTeX',
      inlineDigit: true,
      macros: {},
    },
    markdown: {
      ...DEFAULT_MARKDOWN_OPTIONS,
      linkBase: options.baseUrl,
    },
    render: { media: { enable: true } },
  });

  assignHeadingIds(element);

  element.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    (input as HTMLInputElement).disabled = true;
  });

  element.querySelectorAll('video').forEach((video) => {
    video.setAttribute('controls', '');
    video.setAttribute('playsinline', '');
    video.classList.add('md-video');
    if (!video.getAttribute('preload')) video.setAttribute('preload', 'metadata');
  });

  element.querySelectorAll('iframe').forEach((frame) => {
    frame.setAttribute('allowfullscreen', '');
    frame.classList.add('md-iframe');
  });
}
