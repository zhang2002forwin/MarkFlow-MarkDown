import Vditor from 'vditor';
import type { ThemeId } from '../types';

const DEFAULT_MARKDOWN_OPTIONS = {
  autoSpace: false,
  callout: true,
  gfmAutoLink: true,
  codeBlockPreview: true,
  fixTermTypo: false,
  footnotes: true,
  imageCaption: false,
  linkPrefix: '',
  listStyle: false,
  mark: true,
  mathBlockPreview: true,
  paragraphBeginningSpace: false,
  sanitize: true,
  sub: true,
  sup: true,
  toc: false,
};

export interface IrCallbacks {
  onChange(markdown: string): void;
  onError?(message: string): void;
}

export class IrController {
  private container: HTMLElement | null = null;
  private instance: Vditor | null = null;
  private ready = false;
  private initPromise: Promise<Vditor> | null = null;
  private resolveInit: ((v: Vditor) => void) | null = null;
  private rejectInit: ((reason?: unknown) => void) | null = null;
  private initTimer: number | null = null;
  private notifyTimer: number | null = null;
  private pendingRenderTimer: number | null = null;
  private cdn = '';
  private baseUrl = '';
  private theme: ThemeId = 'github';
  private typewriterMode = false;
  private callbacks: IrCallbacks = { onChange: () => undefined };
  private destroyed = false;

  configure(options: { cdn: string; baseUrl: string; theme: ThemeId; callbacks: IrCallbacks }): void {
    this.cdn = options.cdn;
    this.baseUrl = options.baseUrl;
    this.theme = options.theme;
    this.callbacks = options.callbacks;
  }

  setBaseUrl(baseUrl: string): void {
    this.baseUrl = baseUrl;
  }

  setContainer(container: HTMLElement | null): void {
    if (this.container !== container) {
      this.container = container;
    }
  }

  get isReady(): boolean {
    return this.ready && Boolean(this.instance);
  }

  private get isDark(): boolean {
    return this.theme === 'night';
  }

  private get codeStyle(): string {
    return this.isDark ? 'github-dark' : 'github';
  }

  async ensure(): Promise<Vditor> {
    if (this.ready && this.instance) return this.instance;
    if (this.initPromise) return this.initPromise;
    const container = this.container;
    if (!container) throw new Error('编辑器容器尚未挂载');

    this.destroyed = false;
    this.initPromise = new Promise<Vditor>((resolve, reject) => {
      this.resolveInit = resolve;
      this.rejectInit = reject;

      const options = {
        cdn: this.cdn,
        value: '',
        mode: 'ir' as const,
        theme: this.isDark ? ('dark' as const) : ('classic' as const),
        lang: 'zh_CN' as const,
        icon: 'ant' as const,
        height: '100%',
        width: '100%',
        minHeight: 240,
        typewriterMode: this.typewriterMode,
        placeholder: '开始写作…',
        cache: { enable: false },
        counter: { enable: false },
        outline: { enable: false, position: 'left' as const },
        resize: { enable: false },
        toolbarConfig: { hide: false, pin: false },
        preview: {
          delay: 80,
          maxWidth: 860,
          theme: { current: '', path: '' },
          hljs: {
            enable: true,
            style: this.codeStyle,
            lineNumber: false,
          },
          math: {
            engine: 'KaTeX' as const,
            inlineDigit: true,
            macros: {},
          },
          markdown: {
            ...DEFAULT_MARKDOWN_OPTIONS,
            linkBase: this.baseUrl,
          },
          actions: [],
          render: { media: { enable: true } },
        },
        link: { isOpen: false },
        image: { isPreview: false },
        input: (value: string) => {
          if (!this.destroyed) this.callbacks.onChange(this.normalizeMarkdown(value));
        },
        after: () => {
          this.ready = true;
          if (this.initTimer) {
            window.clearTimeout(this.initTimer);
            this.initTimer = null;
          }
          if (this.instance) this.resolveInit?.(this.instance);
          // 初始化完成后应用一次主题，确保代码与数学渲染主题正确。
          try {
            this.instance?.setTheme(this.isDark ? 'dark' : 'classic', '', this.codeStyle);
          } catch {
            // ignore
          }
        },
      };

      try {
        this.instance = new Vditor(container, options);
        if (this.ready) this.resolveInit?.(this.instance);
      } catch (error) {
        this.initPromise = null;
        reject(error);
        return;
      }

      this.initTimer = window.setTimeout(() => {
        if (!this.ready) {
          this.initPromise = null;
          this.rejectInit?.(new Error('编辑器初始化超时，请检查本地资源是否完整'));
        }
      }, 15000);
    });

    return this.initPromise;
  }

  /**
   * Vditor / Lute 对空文档会返回单个换行符 "\n"，
   * 这里统一归一为空字符串，避免刚打开的空文件被误判为「有未保存的更改」。
   */
  private normalizeMarkdown(value: string): string {
    return value.trim() === '' ? '' : value;
  }

  private canonCache = new Map<string, string>();

  /**
   * 将任意 Markdown 经由 Vditor 自己的 Lute 管线（Md → IR DOM → Md）转换为
   * 编辑器 getMarkdown() 所采用的规范形式。
   *
   * Lute 在往返序列化时会规范化部分语法（例如任务列表 `- [ ]` 的空格与 `[x]`→`[X]`、
   * 表格分隔线 `---`→`-`、补齐末尾换行、front matter 后的空行等），因此打开文件后
   * 即使用户没有做任何编辑，getMarkdown() 的结果也可能与磁盘原文不同。
   * 用规范形式与原文比较，才能准确判断文档是否真的被修改过。
   */
  canonicalizeMarkdown(markdown: string): string {
    const cached = this.canonCache.get(markdown);
    if (cached !== undefined) return cached;
    const v = this.instance;
    if (!v) return this.normalizeMarkdown(markdown);
    let result: string;
    try {
      const lute = (v as unknown as {
        vditor?: {
          lute?: {
            Md2VditorIRDOM?: (md: string) => string;
            VditorIRDOM2Md?: (dom: string) => string;
          };
        };
      }).vditor?.lute;
      if (typeof lute?.Md2VditorIRDOM === 'function' && typeof lute?.VditorIRDOM2Md === 'function') {
        result = this.normalizeMarkdown(lute.VditorIRDOM2Md(lute.Md2VditorIRDOM(markdown || '')));
      } else {
        result = this.normalizeMarkdown(markdown);
      }
    } catch {
      result = this.normalizeMarkdown(markdown);
    }
    if (this.canonCache.size >= 16) this.canonCache.clear();
    this.canonCache.set(markdown, result);
    return result;
  }

  getMarkdown(): string {
    if (!this.instance || !this.ready) return '';
    try {
      return this.normalizeMarkdown(this.instance.getValue());
    } catch {
      return '';
    }
  }

  async setMarkdown(markdown: string): Promise<void> {
    const v = await this.ensure();
    v.setValue(markdown || '', true);
  }

  private notifySoon(delay = 60): void {
    if (this.notifyTimer) window.clearTimeout(this.notifyTimer);
    this.notifyTimer = window.setTimeout(() => {
      this.notifyTimer = null;
      if (this.ready && this.instance && !this.destroyed) {
        this.callbacks.onChange(this.getMarkdown());
      }
    }, delay);
  }

  /**
   * Vditor 在 insertMD / 工具栏命令之后不会主动渲染「待渲染」预览节点
   * （.vditor-ir__preview[data-render="2"]，例如公式块、代码块预览），
   * 这里在操作完成后补一次渲染，避免新插入的公式长时间显示为原始文本。
   */
  private schedulePendingRender(delay = 120): void {
    if (this.pendingRenderTimer) window.clearTimeout(this.pendingRenderTimer);
    this.pendingRenderTimer = window.setTimeout(() => {
      this.pendingRenderTimer = null;
      this.renderPendingPreviews();
    }, delay);
  }

  private renderPendingPreviews(): void {
    const v = this.instance;
    if (!v || !this.ready || this.destroyed) return;
    const ir = this.getIrElement();
    if (!ir) return;
    const pending = Array.from(ir.querySelectorAll<HTMLElement>(".vditor-ir__preview[data-render='2']"));
    if (pending.length === 0) return;
    const hljs = { enable: true, style: this.codeStyle, lineNumber: false };
    for (const preview of pending) {
      try {
        const parentType = preview.parentElement?.getAttribute('data-type') || '';
        if (parentType === 'html-block') {
          preview.setAttribute('data-render', '1');
          continue;
        }
        if (preview.querySelector('.language-math')) {
          Vditor.mathRender(preview, {
            cdn: this.cdn,
            math: { engine: 'KaTeX', inlineDigit: true, macros: {} },
          });
        } else if (preview.querySelector('pre > code')) {
          Vditor.highlightRender(hljs, preview, this.cdn);
          Vditor.codeRender(preview, hljs);
        }
        preview.setAttribute('data-render', '1');
      } catch {
        // 单个节点渲染失败不影响其余内容
      }
    }
  }

  private getIrElement(): HTMLElement | null {
    return (this.instance?.vditor?.ir?.element as HTMLElement | undefined) ?? null;
  }

  /** 将焦点与 Vditor 保存的选区恢复到编辑器，避免菜单或弹窗导致选区丢失。 */
  restoreFocusAndSelection(): void {
    const v = this.instance;
    if (!v || !this.ready) return;
    const ir = this.getIrElement();
    if (!ir) return;
    const active = document.activeElement;
    if (active === ir) return;
    const saved = (v.vditor as unknown as { ir: { range?: Range } }).ir.range;
    ir.focus({ preventScroll: true });
    if (saved && ir.contains(saved.startContainer)) {
      try {
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(saved.cloneRange());
      } catch {
        // ignore
      }
    }
  }

  private deleteSelectionIfAny(): void {
    const ir = this.getIrElement();
    if (!ir) return;
    const sel = window.getSelection();
    let range: Range | null = null;
    if (sel && sel.rangeCount > 0) {
      const candidate = sel.getRangeAt(0);
      if (ir.contains(candidate.startContainer)) range = candidate;
    }
    if (!range) {
      const saved = (this.instance?.vditor as unknown as { ir: { range?: Range } } | undefined)?.ir.range;
      if (saved && ir.contains(saved.startContainer)) range = saved;
    }
    if (!range || range.collapsed) return;
    try {
      const r = document.createRange();
      r.setStart(range.startContainer, range.startOffset);
      r.setEnd(range.endContainer, range.endOffset);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(r);
      ir.focus({ preventScroll: true });
      document.execCommand('delete');
    } catch {
      // ignore
    }
  }

  /** 在光标处插入行内 Markdown（若存在选区则替换选区）。 */
  async insertInline(markdown: string): Promise<void> {
    const v = await this.ensure();
    if (document.activeElement !== this.getIrElement()) {
      this.restoreFocusAndSelection();
    }
    this.deleteSelectionIfAny();
    v.insertValue(markdown, true);
    this.notifySoon(50);
    this.schedulePendingRender();
  }

  /** 在当前块后插入块级 Markdown。 */
  async insertBlock(markdown: string): Promise<void> {
    const v = await this.ensure();
    if (document.activeElement !== this.getIrElement()) {
      this.restoreFocusAndSelection();
    }
    v.insertMD(markdown);
    this.notifySoon(80);
    this.schedulePendingRender();
  }

  getSelectionText(): string {
    try {
      return this.instance?.getSelection() ?? '';
    } catch {
      return '';
    }
  }

  /** 触发 Vditor 内置工具栏命令（加粗、斜体、引用、列表、代码块等）。 */
  async runToolbar(name: string): Promise<boolean> {
    const v = await this.ensure();
    this.restoreFocusAndSelection();
    const elements = (v.vditor as unknown as { toolbar?: { elements?: Record<string, HTMLElement> } }).toolbar
      ?.elements;
    const item = elements?.[name];
    if (!item) return false;
    const button = (item.querySelector('[data-type]') as HTMLElement | null) || (item.firstElementChild as HTMLElement | null);
    if (!button) return false;
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    this.notifySoon(80);
    this.schedulePendingRender(160);
    return true;
  }

  /** 设置标题级别，0 表示恢复为正文段落。 */
  async setHeading(level: number): Promise<void> {
    const v = await this.ensure();
    this.restoreFocusAndSelection();
    const ir = this.getIrElement();
    if (!ir) return;

    if (level >= 1 && level <= 6) {
      const isMac = window.desktop?.platform === 'darwin';
      const event = new KeyboardEvent('keydown', {
        key: String(level),
        code: `Digit${level}`,
        ctrlKey: !isMac,
        metaKey: isMac,
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      ir.dispatchEvent(event);
      this.notifySoon(90);
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    let node: Node | null = sel.getRangeAt(0).startContainer;
    let block: HTMLElement | null = null;
    while (node && node !== ir) {
      if (node instanceof HTMLElement && node.hasAttribute('data-block')) {
        block = node;
        break;
      }
      node = node.parentNode;
    }
    if (!block) return;
    const marker = block.querySelector(':scope > .vditor-ir__marker--heading') as HTMLElement | null;
    if (!marker || !marker.textContent?.trim()) return;
    try {
      const r = document.createRange();
      r.selectNodeContents(marker);
      sel.removeAllRanges();
      sel.addRange(r);
      ir.focus({ preventScroll: true });
      document.execCommand('delete');
    } catch {
      // ignore
    }
    this.notifySoon(90);
  }

  async undo(): Promise<void> {
    const v = await this.ensure();
    this.restoreFocusAndSelection();
    try {
      v.vditor.undo?.undo(v.vditor);
      this.notifySoon(80);
    } catch {
      // ignore
    }
  }

  async redo(): Promise<void> {
    const v = await this.ensure();
    this.restoreFocusAndSelection();
    try {
      v.vditor.undo?.redo(v.vditor);
      this.notifySoon(80);
    } catch {
      // ignore
    }
  }

  focus(): void {
    try {
      const ir = this.getIrElement();
      if (ir) ir.focus({ preventScroll: true });
    } catch {
      // ignore
    }
  }

  /** 获取即时渲染区域内的标题节点，顺序与 Markdown 大纲一致。 */
  getHeadingElements(): HTMLElement[] {
    const ir = this.getIrElement();
    if (!ir) return [];
    return Array.from(
      ir.querySelectorAll<HTMLElement>(
        'h1[data-block], h2[data-block], h3[data-block], h4[data-block], h5[data-block], h6[data-block]',
      ),
    );
  }

  scrollToHeading(index: number): void {
    const heading = this.getHeadingElements()[index];
    if (heading) heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** 返回光标所在顶层块之前最近的标题下标，用于大纲高亮。 */
  getHeadingIndexAtSelection(): number {
    const ir = this.getIrElement();
    if (!ir) return -1;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return -1;
    let node: Node | null = sel.getRangeAt(0).startContainer;
    while (node && node.parentElement !== ir) node = node.parentElement;
    if (!node) return -1;
    const current = node as HTMLElement;
    const headings = this.getHeadingElements();
    let index = -1;
    for (let i = 0; i < headings.length; i += 1) {
      const heading = headings[i];
      if (heading === current || current.contains(heading)) return i;
      const position = heading.compareDocumentPosition(current);
      if (position & Node.DOCUMENT_POSITION_FOLLOWING) index = i;
    }
    return index;
  }

  /** 将当前顶层块标记为 focus-current（专注模式）。 */
  updateFocusBlock(): void {
    const ir = this.getIrElement();
    if (!ir) return;
    ir.querySelectorAll(':scope > .focus-current').forEach((el) => el.classList.remove('focus-current'));
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    let node: Node | null = sel.getRangeAt(0).startContainer;
    while (node && node.parentElement !== ir) node = node.parentElement;
    if (node instanceof HTMLElement) node.classList.add('focus-current');
  }

  setTheme(theme: ThemeId): void {
    this.theme = theme;
    if (!this.instance || !this.ready) return;
    try {
      this.instance.setTheme(this.isDark ? 'dark' : 'classic', '', this.codeStyle);
    } catch {
      // ignore
    }
  }

  setTypewriterMode(on: boolean): void {
    this.typewriterMode = on;
  }

  /** 销毁并重建编辑器（用于切换需要初始化参数的偏好，例如打字机模式）。 */
  async recreate(markdown: string, theme: ThemeId): Promise<void> {
    const container = this.container;
    if (!container) return;
    if (this.instance) {
      try {
        this.instance.destroy();
      } catch {
        // ignore
      }
    }
    container.innerHTML = '';
    container.className = container.className
      .split(/\s+/)
      .filter((c) => !['vditor', 'vditor--dark', 'vditor--outline', 'vditor--preview'].includes(c))
      .join(' ');
    this.instance = null;
    this.ready = false;
    this.initPromise = null;
    this.resolveInit = null;
    this.rejectInit = null;
    this.theme = theme;
    await this.ensure();
    await this.setMarkdown(markdown);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.notifyTimer) window.clearTimeout(this.notifyTimer);
    if (this.pendingRenderTimer) window.clearTimeout(this.pendingRenderTimer);
    this.pendingRenderTimer = null;
    if (this.initTimer) window.clearTimeout(this.initTimer);
    if (this.instance) {
      try {
        this.instance.destroy();
      } catch {
        // ignore
      }
    }
    this.instance = null;
    this.ready = false;
    this.initPromise = null;
  }
}

export { DEFAULT_MARKDOWN_OPTIONS };
