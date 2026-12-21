import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  FilePlus2,
  FolderOpen,
  Image as ImageIcon,
  Info,
  Keyboard,
  Palette,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';
import { CDN_URL, DOC_BASE_URL, IS_DEV, LOGO_URL } from './lib/public';
import {
  SAMPLE_MARKDOWN,
  THEMES,
  addRecentFile,
  basename,
  countWords,
  dirname,
  formatRelativeTime,
  isPathInside,
  isTextExt,
  parseHeadings,
  readRecentFiles,
  readStoredNumber,
  readStoredTheme,
  removeRecentFile,
  replacePathPrefix,
  samePath,
  stripExt,
  timestampForFile,
  uid,
  writeRecentFiles,
} from './lib/utils';
import type {
  AppInfo,
  CursorInfo,
  DocTab,
  EditorMode,
  FileEntry,
  Heading,
  RecentFile,
  ThemeId,
} from './types';
import { IrController } from './editor/ir';
import { SourceController } from './editor/source';
import { renderMarkdownPreview } from './editor/preview';
import { buildExportHtml } from './lib/exportHtml';
import { Titlebar, type MenuEntry, type MenuGroup } from './components/Titlebar';
import { Sidebar } from './components/Sidebar';
import { Welcome } from './components/Welcome';
import { StatusBar } from './components/StatusBar';
import { FindBar, type FindResult } from './components/FindBar';
import {
  buildDeleteConfirm,
  newFileIcon,
  newFolderIcon,
  renameIcon,
  AboutDialog,
  ConfirmDialog,
  PromptDialog,
  ShortcutsDialog,
  type ConfirmState,
  type PromptState,
} from './components/Dialogs';
import {
  ImageModal,
  LinkModal,
  MathModal,
  TableModal,
  VideoModal,
  type PickedAssets,
} from './components/InsertModals';
import { ToastStack, type ToastItem } from './components/Toast';

/* -------------------------------------------------------------------------- */
/* 本地工具                                                                    */
/* -------------------------------------------------------------------------- */

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === '1';
  } catch {
    return fallback;
  }
}

function writeStoredBool(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // ignore
  }
}

function readStoredString<T extends string>(key: string, fallback: T, allowed: readonly T[]): T {
  try {
    const value = localStorage.getItem(key);
    return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function serializeContent(content: string, eol: '\n' | '\r\n'): string {
  return eol === '\r\n' ? content.replace(/\r?\n/g, '\r\n') : content.replace(/\r\n?/g, '\n');
}

function normalizeContent(raw: string): { content: string; eol: '\n' | '\r\n' } {
  const hasCRLF = raw.includes('\r\n');
  return { content: raw.replace(/\r\n?/g, '\n'), eol: hasCRLF ? '\r\n' : '\n' };
}

function nextUntitledName(tabs: DocTab[]): string {
  const names = new Set(tabs.map((tab) => tab.name));
  if (!names.has('未命名.md')) return '未命名.md';
  let n = 2;
  while (names.has(`未命名-${n}.md`)) n += 1;
  return `未命名-${n}.md`;
}

const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const VIDEO_RE = /\.(mp4|webm|ogv|mov|m4v)$/i;

interface FindState {
  query: string;
  caseSensitive: boolean;
  ranges: Range[];
  index: number;
  sourceTotal: number;
}

/* -------------------------------------------------------------------------- */
/* 应用主体                                                                    */
/* -------------------------------------------------------------------------- */

export function App() {
  /* ------------------------------ 基础状态 ------------------------------ */

  const [tabs, setTabs] = useState<DocTab[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mode, setMode] = useState<EditorMode>('ir');
  const [theme, setTheme] = useState<ThemeId>(() => readStoredTheme());

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => readStoredBool('mojian.sidebarOpen', false));
  const [sidebarTab, setSidebarTab] = useState<'files' | 'outline'>(() =>
    readStoredString('mojian.sidebarTab', 'files', ['files', 'outline'] as const),
  );
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    Math.min(440, Math.max(196, readStoredNumber('mojian.sidebarWidth', 268))),
  );

  const [folder, setFolder] = useState<{ path: string; name: string } | null>(null);
  const [rootEntries, setRootEntries] = useState<FileEntry[]>([]);
  const [childrenMap, setChildrenMap] = useState<Record<string, FileEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(new Set());
  const [recentFiles, setRecentFiles] = useState<RecentFile[]>(() => readRecentFiles());

  const [editorMounted, setEditorMounted] = useState(false);
  const [cursor, setCursor] = useState<CursorInfo>({ line: 1, col: 1 });
  const [activeHeading, setActiveHeading] = useState(-1);

  const [findOpen, setFindOpen] = useState(false);
  const [findInitialQuery, setFindInitialQuery] = useState('');
  const [findFocus, setFindFocus] = useState<{ seq: number; target: 'find' | 'replace' }>({ seq: 0, target: 'find' });

  const [focusMode, setFocusMode] = useState<boolean>(() => readStoredBool('mojian.focusMode', false));
  const [typewriterMode, setTypewriterMode] = useState<boolean>(() => readStoredBool('mojian.typewriter', false));
  const [zoom, setZoom] = useState<number>(() =>
    Math.min(2, Math.max(0.6, readStoredNumber('mojian.zoom', 1))),
  );

  const [maximized, setMaximized] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [prompt, setPrompt] = useState<PromptState | null>(null);

  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [videoModalOpen, setVideoModalOpen] = useState(false);
  const [mathModal, setMathModal] = useState<{ initialMode: 'inline' | 'block' } | null>(null);
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [linkModal, setLinkModal] = useState<{ initialText: string } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: MenuEntry[] } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  /* ------------------------------ 控制器与引用 ------------------------------ */

  const ir = useMemo(() => new IrController(), []);
  const source = useMemo(() => new SourceController(), []);

  const activeDoc = tabs.find((tab) => tab.id === activeId) ?? null;
  const activePath = activeDoc?.path ?? null;
  const dirty = activeDoc ? activeDoc.content !== activeDoc.savedContent : false;
  const headings = useMemo(() => parseHeadings(activeDoc?.content ?? ''), [activeDoc?.content]);
  const words = useMemo(() => countWords(activeDoc?.content ?? ''), [activeDoc?.content]);

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const folderRef = useRef(folder);
  folderRef.current = folder;
  const activeDocRef = useRef(activeDoc);
  activeDocRef.current = activeDoc;
  const expandedRef = useRef(expandedDirs);
  expandedRef.current = expandedDirs;
  const childrenRef = useRef(childrenMap);
  childrenRef.current = childrenMap;
  const focusModeRef = useRef(focusMode);
  focusModeRef.current = focusMode;
  const typewriterModeRef = useRef(typewriterMode);
  typewriterModeRef.current = typewriterMode;
  const sidebarOpenRef = useRef(sidebarOpen);
  sidebarOpenRef.current = sidebarOpen;
  const modalOpenRef = useRef(false);

  const irHostRef = useRef<HTMLDivElement | null>(null);
  const sourceHostRef = useRef<HTMLDivElement | null>(null);
  const previewElRef = useRef<HTMLElement | null>(null);
  const previewSeqRef = useRef(0);
  const transitionSeqRef = useRef(0);
  const prevTransitionRef = useRef<{ id: string | null; mode: EditorMode }>({ id: null, mode: 'ir' });
  const toastSeqRef = useRef(0);
  const exportingRef = useRef(false);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const dragDepthRef = useRef(0);
  const findStateRef = useRef<FindState>({
    query: '',
    caseSensitive: false,
    ranges: [],
    index: -1,
    sourceTotal: 0,
  });

  const isMac = window.desktop?.platform === 'darwin';
  const mod = isMac ? '⌘' : 'Ctrl';
  const alt = isMac ? '⌥' : 'Alt';
  const shift = isMac ? '⇧' : 'Shift';

  const modalOpen = Boolean(
    confirm ||
      prompt ||
      imageModalOpen ||
      videoModalOpen ||
      mathModal ||
      tableModalOpen ||
      linkModal ||
      shortcutsOpen ||
      aboutOpen,
  );
  modalOpenRef.current = modalOpen;

  /* ------------------------------ 提示与同步 ------------------------------ */

  const toast = useCallback((message: string, kind: ToastItem['kind'] = 'info') => {
    toastSeqRef.current += 1;
    const id = toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, kind === 'error' ? 4200 : 2600);
  }, []);

  const syncDocDir = useCallback(async (dir: string) => {
    try {
      await window.desktop?.setDocDir(dir);
    } catch {
      // ignore
    }
    if (IS_DEV) {
      try {
        await fetch('/__docdir', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dir }),
        });
      } catch {
        // ignore
      }
    }
  }, []);

  const registerRecent = useCallback((path: string, name: string) => {
    setRecentFiles((prev) => addRecentFile(prev, path, name));
  }, []);

  /* ------------------------------ 内容读取与预览 ------------------------------ */

  /** 优先从当前活动的编辑器控制器读取最新内容，避免防抖导致的状态滞后。 */
  const readLiveTab = useCallback((): DocTab | null => {
    const id = activeIdRef.current;
    if (!id) return null;
    const stored = tabsRef.current.find((tab) => tab.id === id);
    if (!stored) return null;
    const m = modeRef.current;
    let live: string | null = null;
    if (m === 'ir' && ir.isReady) {
      try {
        live = ir.getMarkdown();
      } catch {
        live = null;
      }
      // 即时渲染的往返序列化会规范化部分 Markdown 语法，
      // 若与保存内容的规范形式一致，说明用户并未编辑，仍以磁盘原文为准。
      if (live !== null && live === ir.canonicalizeMarkdown(stored.savedContent)) {
        live = stored.savedContent;
      }
    } else if (m === 'source' && source.isMounted) {
      live = source.getValue();
    }
    return live !== null && live !== stored.content ? { ...stored, content: live } : stored;
  }, [ir, source]);

  const flushActiveContent = useCallback((): DocTab | null => {
    const live = readLiveTab();
    if (!live) return null;
    const stored = tabsRef.current.find((tab) => tab.id === live.id);
    if (stored && stored.content !== live.content) {
      const content = live.content;
      setTabs((prev) => prev.map((tab) => (tab.id === live.id ? { ...tab, content } : tab)));
    }
    return live;
  }, [readLiveTab]);

  const renderPreviewContent = useCallback(
    async (markdown: string): Promise<boolean> => {
      const el = previewElRef.current;
      if (!el) return false;
      previewSeqRef.current += 1;
      const seq = previewSeqRef.current;
      try {
        await renderMarkdownPreview(el, markdown, {
          cdn: CDN_URL,
          baseUrl: DOC_BASE_URL,
          theme: themeRef.current,
        });
        return seq === previewSeqRef.current;
      } catch (err) {
        if (seq === previewSeqRef.current) {
          toast(`预览渲染失败：${String((err as Error)?.message || err)}`, 'error');
        }
        return false;
      }
    },
    [toast],
  );

  /* ------------------------------ 编辑器挂载与初始化 ------------------------------ */

  const setIrHost = useCallback(
    (node: HTMLDivElement | null) => {
      if (node) {
        irHostRef.current = node;
        ir.setContainer(node);
        setEditorMounted(true);
      } else {
        irHostRef.current = null;
        ir.destroy();
        ir.setContainer(null);
        setEditorMounted(false);
      }
    },
    [ir],
  );

  const setSourceHost = useCallback(
    (node: HTMLDivElement | null) => {
      if (node) {
        sourceHostRef.current = node;
        source.mount(node);
      } else {
        sourceHostRef.current = null;
        source.destroy();
      }
    },
    [source],
  );

  // 控制器回调只配置一次，通过 ref 读取最新状态
  useEffect(() => {
    ir.setTypewriterMode(typewriterModeRef.current);
    ir.configure({
      cdn: CDN_URL,
      baseUrl: DOC_BASE_URL,
      theme: themeRef.current,
      callbacks: {
        onChange: (value) => {
          const id = activeIdRef.current;
          if (!id || modeRef.current !== 'ir') return;
          const stored = tabsRef.current.find((tab) => tab.id === id);
          // 编辑后若内容与保存内容在编辑器规范化后等价（例如撤销回原文），则视为未修改
          const content =
            stored && value === ir.canonicalizeMarkdown(stored.savedContent) ? stored.savedContent : value;
          setTabs((prev) =>
            prev.map((tab) => (tab.id === id && tab.content !== content ? { ...tab, content } : tab)),
          );
        },
        onError: (message) => toast(`编辑器提示：${message}`, 'error'),
      },
    });
    source.configure(
      {
        onChange: (value) => {
          const id = activeIdRef.current;
          if (!id || modeRef.current !== 'source') return;
          setTabs((prev) => prev.map((tab) => (tab.id === id && tab.content !== value ? { ...tab, content: value } : tab)));
        },
        onCursor: (info) => {
          if (modeRef.current === 'source') setCursor(info);
        },
      },
      themeRef.current,
    );
  }, [ir, source, toast]);

  // 切换标签页或视图时装载内容
  useEffect(() => {
    const doc = activeDocRef.current;
    const prev = prevTransitionRef.current;

    if (!doc || !editorMounted) {
      prevTransitionRef.current = { id: doc?.id ?? null, mode };
      return;
    }

    transitionSeqRef.current += 1;
    const seq = transitionSeqRef.current;
    let targetContent = doc.content;

    if (prev.id && prev.id === doc.id && prev.mode !== mode && prev.mode !== 'preview') {
      // 同一文档在可编辑视图间切换：以控制器中的实时内容为准
      if (prev.mode === 'ir' && ir.isReady) {
        targetContent = ir.getMarkdown();
        // 未编辑时保留磁盘原文，避免编辑器往返序列化改写文档格式
        if (targetContent === ir.canonicalizeMarkdown(doc.savedContent)) targetContent = doc.savedContent;
      } else if (prev.mode === 'source' && source.isMounted) {
        targetContent = source.getValue();
      }
      if (targetContent !== doc.content) {
        const docId = doc.id;
        setTabs((prevTabs) =>
          prevTabs.map((tab) => (tab.id === docId ? { ...tab, content: targetContent } : tab)),
        );
      }
    } else if (prev.id && prev.id !== doc.id && prev.mode !== 'preview') {
      // 离开上一标签页：写回其未同步的内容
      const prevId = prev.id;
      const prevTab = tabsRef.current.find((tab) => tab.id === prevId);
      let live: string | null = null;
      if (prev.mode === 'ir' && ir.isReady) {
        live = ir.getMarkdown();
        if (prevTab && live === ir.canonicalizeMarkdown(prevTab.savedContent)) live = prevTab.savedContent;
      } else if (prev.mode === 'source' && source.isMounted) {
        live = source.getValue();
      }
      if (live !== null) {
        setTabs((prevTabs) =>
          prevTabs.map((tab) => (tab.id === prevId && tab.content !== live ? { ...tab, content: live } : tab)),
        );
      }
    }

    prevTransitionRef.current = { id: doc.id, mode };

    if (mode === 'ir') {
      ir.setMarkdown(targetContent)
        .then(() => {
          if (transitionSeqRef.current !== seq) return;
          ir.focus();
          if (focusModeRef.current) ir.updateFocusBlock();
        })
        .catch((err) => {
          if (transitionSeqRef.current !== seq) return;
          toast(`编辑器初始化失败：${String((err as Error)?.message || err)}`, 'error');
        });
    } else if (mode === 'source') {
      source.setValue(targetContent);
      window.requestAnimationFrame(() => {
        if (transitionSeqRef.current === seq) source.focus();
      });
    } else {
      void renderPreviewContent(targetContent);
    }
  }, [activeId, mode, editorMounted, ir, source, renderPreviewContent, toast]);

  // 同步当前文档目录（用于加载 ./assets 相对资源）
  useEffect(() => {
    void syncDocDir(activePath ? dirname(activePath) : '');
  }, [activePath, syncDocDir]);

  // 主题切换
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('mojian.theme', theme);
    } catch {
      // ignore
    }
    ir.setTheme(theme);
    source.setTheme(theme);
    if (activeIdRef.current && modeRef.current === 'preview') {
      const live = readLiveTab();
      if (live) void renderPreviewContent(live.content);
    }
  }, [theme, ir, source, readLiveTab, renderPreviewContent]);

  // 缩放
  useEffect(() => {
    window.desktop?.setZoom(zoom);
    try {
      localStorage.setItem('mojian.zoom', String(zoom));
    } catch {
      // ignore
    }
  }, [zoom]);

  // 持久化界面偏好
  useEffect(() => writeStoredBool('mojian.sidebarOpen', sidebarOpen), [sidebarOpen]);
  useEffect(() => {
    try {
      localStorage.setItem('mojian.sidebarTab', sidebarTab);
    } catch {
      // ignore
    }
  }, [sidebarTab]);
  useEffect(() => {
    try {
      localStorage.setItem('mojian.sidebarWidth', String(sidebarWidth));
    } catch {
      // ignore
    }
  }, [sidebarWidth]);
  useEffect(() => writeStoredBool('mojian.focusMode', focusMode), [focusMode]);
  useEffect(() => writeStoredBool('mojian.typewriter', typewriterMode), [typewriterMode]);

  // 窗口标题
  useEffect(() => {
    document.title = activeDoc ? `${dirty ? '● ' : ''}${activeDoc.name} — 墨笺 MarkFlow` : '墨笺 · MarkFlow';
  }, [activeDoc, dirty]);

  // 源码模式：光标位置对应的大纲高亮
  useEffect(() => {
    if (mode !== 'source' || !activeId) return;
    let idx = -1;
    for (let i = 0; i < headings.length; i += 1) {
      if (headings[i].line <= cursor.line) idx = i;
      else break;
    }
    setActiveHeading(idx);
  }, [cursor.line, headings, mode, activeId]);

  // 即时渲染模式：光标所在块高亮 + 大纲高亮
  useEffect(() => {
    if (mode !== 'ir' || !activeId) return undefined;
    let raf = 0;
    const onSelectionChange = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const host = irHostRef.current;
        const irEl = host?.querySelector<HTMLElement>('.vditor-ir');
        if (!irEl) return;
        const sel = window.getSelection();
        const anchor = sel?.anchorNode ?? null;
        if (!anchor || !irEl.contains(anchor)) return;
        if (focusModeRef.current) ir.updateFocusBlock();
        const idx = ir.getHeadingIndexAtSelection();
        if (idx >= 0) setActiveHeading(idx);
      });
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [mode, activeId, ir]);

  /* ------------------------------ 文件夹与文件树 ------------------------------ */

  const refreshFolder = useCallback(
    async (rootOverride?: string) => {
      const rootPath = rootOverride || folderRef.current?.path;
      if (!rootPath) return;
      const res = await window.desktop.readDir(rootPath);
      if (res.error) {
        toast(`读取文件夹失败：${res.error}`, 'error');
        return;
      }
      setRootEntries(res.entries ?? []);
      const dirs = Array.from(expandedRef.current).filter((dir) => isPathInside(rootPath, dir));
      const updates: Record<string, FileEntry[]> = {};
      for (const dir of dirs) {
        const childRes = await window.desktop.readDir(dir);
        if (!childRes.error) updates[dir] = childRes.entries ?? [];
      }
      setChildrenMap((prev) => ({ ...prev, ...updates }));
    },
    [toast],
  );

  const openFolderByPath = useCallback(
    async (folderPath: string, silent = false) => {
      const res = await window.desktop.readDir(folderPath);
      if (res.error || !res.entries) {
        if (!silent) toast(`无法打开文件夹：${res.error || '未知错误'}`, 'error');
        try {
          localStorage.removeItem('mojian.lastFolder');
        } catch {
          // ignore
        }
        return false;
      }
      const name = basename(folderPath);
      setFolder({ path: folderPath, name });
      setRootEntries(res.entries);
      setChildrenMap({});
      setExpandedDirs(new Set());
      setSidebarOpen(true);
      setSidebarTab('files');
      try {
        localStorage.setItem('mojian.lastFolder', folderPath);
      } catch {
        // ignore
      }
      return true;
    },
    [toast],
  );

  const handleOpenFolder = useCallback(async () => {
    const res = await window.desktop.openFolderDialog();
    if (res.canceled || !res.path) return;
    await openFolderByPath(res.path);
  }, [openFolderByPath]);

  const closeFolder = useCallback(() => {
    setFolder(null);
    setRootEntries([]);
    setChildrenMap({});
    setExpandedDirs(new Set());
    setLoadingDirs(new Set());
    try {
      localStorage.removeItem('mojian.lastFolder');
    } catch {
      // ignore
    }
  }, []);

  const toggleDir = useCallback(
    async (dirPath: string) => {
      if (expandedRef.current.has(dirPath)) {
        setExpandedDirs((prev) => {
          const next = new Set(prev);
          next.delete(dirPath);
          return next;
        });
        return;
      }
      setExpandedDirs((prev) => new Set(prev).add(dirPath));
      if (childrenRef.current[dirPath]) return;
      setLoadingDirs((prev) => new Set(prev).add(dirPath));
      const res = await window.desktop.readDir(dirPath);
      setLoadingDirs((prev) => {
        const next = new Set(prev);
        next.delete(dirPath);
        return next;
      });
      if (res.error) {
        toast(`读取文件夹失败：${res.error}`, 'error');
        return;
      }
      setChildrenMap((prev) => ({ ...prev, [dirPath]: res.entries ?? [] }));
    },
    [toast],
  );

  /* ------------------------------ 文件操作 ------------------------------ */

  const finalizeCloseTab = useCallback(
    (id: string) => {
      const current = tabsRef.current;
      const index = current.findIndex((tab) => tab.id === id);
      const remaining = current.filter((tab) => tab.id !== id);
      setTabs(remaining);
      if (activeIdRef.current === id) {
        const next = remaining[Math.min(index, remaining.length - 1)] ?? null;
        setActiveId(next ? next.id : null);
        setFindOpen(false);
        findStateRef.current = { query: '', caseSensitive: false, ranges: [], index: -1, sourceTotal: 0 };
        source.setSearchQuery('', false, '');
        try {
          (CSS as unknown as { highlights?: Map<string, unknown> }).highlights?.delete('find-all');
          (CSS as unknown as { highlights?: Map<string, unknown> }).highlights?.delete('find-current');
        } catch {
          // ignore
        }
      }
    },
    [source],
  );

  const saveTab = useCallback(
    async (tabId: string, forceSaveAs = false): Promise<string | null> => {
      const stored = tabsRef.current.find((tab) => tab.id === tabId);
      if (!stored) return null;
      const live = tabId === activeIdRef.current ? readLiveTab() ?? stored : stored;
      const content = live.content;
      if (stored.content !== content) {
        setTabs((prev) => prev.map((tab) => (tab.id === tabId ? { ...tab, content } : tab)));
      }
      const serialized = serializeContent(content, stored.eol);

      if (stored.path && !forceSaveAs) {
        const res = await window.desktop.writeFile(stored.path, serialized);
        if (res.error) {
          toast(`保存失败：${res.error}`, 'error');
          return null;
        }
        setTabs((prev) => prev.map((tab) => (tab.id === tabId ? { ...tab, savedContent: content } : tab)));
        registerRecent(stored.path, stored.name);
        toast(`已保存：${stored.name}`, 'success');
        return stored.path;
      }

      const defaultDir = stored.path ? dirname(stored.path) : folderRef.current?.path;
      const res = await window.desktop.saveAs({
        defaultDir,
        defaultName: stored.name,
        title: forceSaveAs ? '另存为' : '保存 Markdown 文件',
        content: serialized,
        extension: '.md',
      });
      if (res.canceled) return null;
      if (res.error || !res.path || !res.name) {
        toast(`保存失败：${res.error || '未知错误'}`, 'error');
        return null;
      }
      const newPath = res.path;
      const newName = res.name;
      const oldPath = stored.path;
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === tabId ? { ...tab, path: newPath, name: newName, content, savedContent: content } : tab,
        ),
      );
      registerRecent(newPath, newName);
      toast(`已保存：${newPath}`, 'success');
      if (tabId === activeIdRef.current) await syncDocDir(dirname(newPath));
      const currentFolder = folderRef.current;
      if (currentFolder && (isPathInside(currentFolder.path, newPath) || (oldPath && isPathInside(currentFolder.path, oldPath)))) {
        void refreshFolder();
      }
      return newPath;
    },
    [readLiveTab, registerRecent, refreshFolder, syncDocDir, toast],
  );

  const closeTab = useCallback(
    (id: string) => {
      const stored = tabsRef.current.find((tab) => tab.id === id);
      if (!stored) return;
      const live = id === activeIdRef.current ? readLiveTab() ?? stored : stored;
      if (live.content !== stored.content) {
        const content = live.content;
        setTabs((prev) => prev.map((tab) => (tab.id === id ? { ...tab, content } : tab)));
      }
      if (live.content === stored.savedContent) {
        finalizeCloseTab(id);
        return;
      }
      setConfirm({
        title: `是否保存对“${live.name}”的更改？`,
        desc: '如果不保存，你的更改将会丢失。',
        tone: 'warning',
        confirmLabel: '保存',
        discardLabel: '不保存',
        cancelLabel: '取消',
        onConfirm: async () => {
          setConfirm(null);
          const savedPath = await saveTab(id);
          if (savedPath) finalizeCloseTab(id);
        },
        onDiscard: () => {
          setConfirm(null);
          finalizeCloseTab(id);
        },
        onCancel: () => setConfirm(null),
      });
    },
    [finalizeCloseTab, readLiveTab, saveTab],
  );

  const resetFindSilently = useCallback(() => {
    setFindOpen(false);
    findStateRef.current = { query: '', caseSensitive: false, ranges: [], index: -1, sourceTotal: 0 };
    source.setSearchQuery('', false, '');
    try {
      const highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
      highlights?.delete('find-all');
      highlights?.delete('find-current');
    } catch {
      // ignore
    }
  }, [source]);

  const activateTab = useCallback(
    (id: string) => {
      if (id === activeIdRef.current) return;
      flushActiveContent();
      resetFindSilently();
      setActiveId(id);
    },
    [flushActiveContent, resetFindSilently],
  );

  const addOpenedTab = useCallback(
    (filePath: string, name: string, rawContent: string): DocTab => {
      const { content, eol } = normalizeContent(rawContent);
      const tab: DocTab = {
        id: uid('doc'),
        path: filePath,
        name: name || basename(filePath),
        content,
        savedContent: content,
        eol,
      };
      setTabs((prev) => [...prev, tab]);
      registerRecent(filePath, tab.name);
      return tab;
    },
    [registerRecent],
  );

  const openFileByPath = useCallback(
    async (filePath: string, knownName?: string): Promise<string | null> => {
      const existing = tabsRef.current.find((tab) => samePath(tab.path, filePath));
      if (existing) {
        activateTab(existing.id);
        return existing.id;
      }
      const res = await window.desktop.readFile(filePath);
      if (res.error || res.content === undefined) {
        toast(`无法打开文件：${res.error || '未知错误'}`, 'error');
        return null;
      }
      flushActiveContent();
      resetFindSilently();
      const tab = addOpenedTab(filePath, knownName || basename(filePath), res.content);
      setActiveId(tab.id);
      void syncDocDir(dirname(filePath));
      return tab.id;
    },
    [activateTab, addOpenedTab, flushActiveContent, resetFindSilently, syncDocDir, toast],
  );

  const handleOpenFileDialog = useCallback(async () => {
    const res = await window.desktop.openFileDialog();
    if (res.canceled || !res.files || res.files.length === 0) return;
    flushActiveContent();
    resetFindSilently();
    let lastTabId: string | null = null;
    for (const file of res.files) {
      if (file.error || file.content === undefined) {
        toast(`无法打开“${file.name}”：${file.error || '未知错误'}`, 'error');
        continue;
      }
      const existing = tabsRef.current.find((tab) => samePath(tab.path, file.path));
      if (existing) {
        lastTabId = existing.id;
        continue;
      }
      const tab = addOpenedTab(file.path, file.name, file.content);
      lastTabId = tab.id;
    }
    if (lastTabId) {
      setActiveId(lastTabId);
      const opened = tabsRef.current.find((tab) => tab.id === lastTabId);
      if (opened?.path) void syncDocDir(dirname(opened.path));
    }
  }, [addOpenedTab, flushActiveContent, resetFindSilently, syncDocDir, toast]);

  const handleOpenRecent = useCallback(
    async (file: RecentFile) => {
      const existing = tabsRef.current.find((tab) => samePath(tab.path, file.path));
      if (existing) {
        activateTab(existing.id);
        return;
      }
      const res = await window.desktop.readFile(file.path);
      if (res.error || res.content === undefined) {
        setRecentFiles((prev) => removeRecentFile(prev, file.path));
        toast(`文件可能已被移动或删除：${file.name}`, 'error');
        return;
      }
      flushActiveContent();
      resetFindSilently();
      const tab = addOpenedTab(file.path, file.name, res.content);
      setActiveId(tab.id);
      void syncDocDir(dirname(file.path));
    },
    [activateTab, addOpenedTab, flushActiveContent, resetFindSilently, syncDocDir, toast],
  );

  const newTab = useCallback(
    (initialContent = '', preferredName?: string) => {
      flushActiveContent();
      resetFindSilently();
      const tab: DocTab = {
        id: uid('doc'),
        path: null,
        name: preferredName || nextUntitledName(tabsRef.current),
        content: initialContent,
        savedContent: initialContent,
        eol: '\n',
      };
      setTabs((prev) => [...prev, tab]);
      setActiveId(tab.id);
      if (modeRef.current === 'preview') setMode('ir');
    },
    [flushActiveContent, resetFindSilently],
  );

  const openDemo = useCallback(() => {
    const existing = tabsRef.current.find((tab) => tab.name === '欢迎使用墨笺.md' && !tab.path);
    if (existing) {
      activateTab(existing.id);
      if (modeRef.current === 'preview') setMode('ir');
      return;
    }
    newTab(SAMPLE_MARKDOWN, '欢迎使用墨笺.md');
    setMode('ir');
  }, [activateTab, newTab]);

  const closeOtherTabs = useCallback(
    (keepId: string) => {
      const others = tabsRef.current.filter((tab) => tab.id !== keepId);
      if (others.length === 0) return;
      const doClose = () => {
        setTabs((prev) => prev.filter((tab) => tab.id === keepId));
        if (activeIdRef.current !== keepId) {
          setActiveId(keepId);
          resetFindSilently();
        }
        if (folderRef.current) {
          // 不刷新目录，纯粹关闭标签页
        }
      };
      const dirtyCount = others.filter((tab) => {
        const live = tab.id === activeIdRef.current ? readLiveTab() ?? tab : tab;
        return live.content !== tab.savedContent;
      }).length;
      if (dirtyCount === 0) {
        doClose();
        return;
      }
      setConfirm({
        title: '关闭其他标签页？',
        desc: `其中 ${dirtyCount} 个文档有未保存的更改，关闭后这些更改将会丢失。`,
        tone: 'warning',
        confirmLabel: '关闭其他',
        onConfirm: () => {
          setConfirm(null);
          doClose();
        },
        onCancel: () => setConfirm(null),
      });
    },
    [readLiveTab, resetFindSilently],
  );

  const closeAllTabs = useCallback(() => {
    const current = tabsRef.current;
    if (current.length === 0) return;
    const doClose = () => {
      setTabs([]);
      setActiveId(null);
      resetFindSilently();
    };
    const dirtyCount = current.filter((tab) => {
      const live = tab.id === activeIdRef.current ? readLiveTab() ?? tab : tab;
      return live.content !== tab.savedContent;
    }).length;
    if (dirtyCount === 0) {
      doClose();
      return;
    }
    setConfirm({
      title: '关闭全部标签页？',
      desc: `其中 ${dirtyCount} 个文档有未保存的更改，关闭后这些更改将会丢失。`,
      tone: 'warning',
      confirmLabel: '全部关闭',
      onConfirm: () => {
        setConfirm(null);
        doClose();
      },
      onCancel: () => setConfirm(null),
    });
  }, [readLiveTab, resetFindSilently]);

  const handleRequestClose = useCallback(() => {
    const queue = tabsRef.current
      .filter((tab) => {
        const live = tab.id === activeIdRef.current ? readLiveTab() ?? tab : tab;
        return live.content !== tab.savedContent;
      })
      .map((tab) => tab.id);
    if (queue.length === 0) {
      void window.desktop.forceCloseWindow();
      return;
    }
    let index = 0;
    const askNext = () => {
      if (index >= queue.length) {
        void window.desktop.forceCloseWindow();
        return;
      }
      const id = queue[index];
      const tab = tabsRef.current.find((item) => item.id === id);
      if (!tab) {
        index += 1;
        askNext();
        return;
      }
      setConfirm({
        title: `是否保存对“${tab.name}”的更改？`,
        desc: '关闭窗口前，请决定如何处理未保存的更改。',
        tone: 'warning',
        confirmLabel: '保存',
        discardLabel: '不保存',
        cancelLabel: '取消',
        onConfirm: async () => {
          setConfirm(null);
          const savedPath = await saveTab(id);
          if (savedPath) {
            index += 1;
            askNext();
          }
        },
        onDiscard: () => {
          setConfirm(null);
          index += 1;
          askNext();
        },
        onCancel: () => setConfirm(null),
      });
    };
    askNext();
  }, [readLiveTab, saveTab]);

  /* ------------------------------ 文件树提示操作 ------------------------------ */

  const promptNewFile = useCallback(
    (parentDir: string) => {
      setPrompt({
        title: '新建 Markdown 文件',
        icon: newFileIcon(),
        label: '文件名',
        initialValue: '未命名.md',
        selectStem: true,
        confirmLabel: '创建',
        hint: '若省略扩展名，将自动补全 .md；文件会创建在当前文件夹中。',
        onSubmit: async (value) => {
          const res = await window.desktop.createFile(parentDir, value);
          if (res.error || !res.path) return res.error || '创建失败';
          setPrompt(null);
          await refreshFolder();
          await openFileByPath(res.path, res.name || basename(res.path));
          return null;
        },
        onCancel: () => setPrompt(null),
      });
    },
    [openFileByPath, refreshFolder],
  );

  const promptNewFolder = useCallback(
    (parentDir: string) => {
      setPrompt({
        title: '新建文件夹',
        icon: newFolderIcon(),
        label: '文件夹名称',
        initialValue: '新建文件夹',
        confirmLabel: '创建',
        onSubmit: async (value) => {
          const res = await window.desktop.createFolder(parentDir, value);
          if (res.error || !res.path) return res.error || '创建失败';
          setPrompt(null);
          await refreshFolder();
          return null;
        },
        onCancel: () => setPrompt(null),
      });
    },
    [refreshFolder],
  );

  const handleRenamed = useCallback(
    async (entry: FileEntry, newPath: string, newName: string) => {
      const oldPath = entry.path;
      setTabs((prev) =>
        prev.map((tab) => {
          if (!tab.path || !isPathInside(oldPath, tab.path)) return tab;
          const nextPath = replacePathPrefix(tab.path, oldPath, newPath);
          return { ...tab, path: nextPath, name: samePath(tab.path, nextPath) ? tab.name : basename(nextPath) };
        }),
      );

      const currentFolder = folderRef.current;
      let nextRoot: string | undefined;
      if (currentFolder && isPathInside(oldPath, currentFolder.path)) {
        nextRoot = replacePathPrefix(currentFolder.path, oldPath, newPath);
        setFolder({ path: nextRoot, name: basename(nextRoot) });
        try {
          localStorage.setItem('mojian.lastFolder', nextRoot);
        } catch {
          // ignore
        }
      }

      if (entry.isDir) {
        setExpandedDirs((prev) => new Set(Array.from(prev).filter((dir) => !isPathInside(oldPath, dir))));
        setChildrenMap((prev) => {
          const next = { ...prev };
          Object.keys(next).forEach((key) => {
            if (isPathInside(oldPath, key)) delete next[key];
          });
          return next;
        });
      }

      setRecentFiles((prev) => {
        let changed = false;
        const next = prev.map((item) => {
          if (!isPathInside(oldPath, item.path)) return item;
          changed = true;
          const nextItemPath = replacePathPrefix(item.path, oldPath, newPath);
          return { ...item, path: nextItemPath, name: samePath(item.path, nextItemPath) ? item.name : basename(nextItemPath) };
        });
        if (changed) writeRecentFiles(next);
        return next;
      });

      await refreshFolder(nextRoot);
      const activeTab = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
      if (activeTab?.path && isPathInside(oldPath, activeTab.path)) {
        void syncDocDir(dirname(replacePathPrefix(activeTab.path, oldPath, newPath)));
      }
      toast(`已重命名为 ${newName}`, 'success');
    },
    [refreshFolder, syncDocDir, toast],
  );

  const promptRename = useCallback(
    (entry: FileEntry) => {
      setPrompt({
        title: entry.isDir ? '重命名文件夹' : '重命名文件',
        icon: renameIcon(),
        label: '新名称',
        initialValue: entry.name,
        selectStem: !entry.isDir,
        confirmLabel: '重命名',
        hint: entry.isDir ? undefined : '可以只修改名称，扩展名保持不变。',
        onSubmit: async (value) => {
          const res = await window.desktop.renamePath(entry.path, value);
          if (res.error || !res.path) return res.error || '重命名失败';
          setPrompt(null);
          await handleRenamed(entry, res.path, res.name || basename(res.path));
          return null;
        },
        onCancel: () => setPrompt(null),
      });
    },
    [handleRenamed],
  );

  const promptDelete = useCallback(
    (entry: FileEntry) => {
      setConfirm(
        buildDeleteConfirm(
          entry.name,
          entry.isDir,
          async () => {
            const res = await window.desktop.deletePath(entry.path);
            if (res.error) {
              toast(`删除失败：${res.error}`, 'error');
              return;
            }
            const remaining = tabsRef.current.filter(
              (tab) => !(tab.path && isPathInside(entry.path, tab.path)),
            );
            if (remaining.length !== tabsRef.current.length) {
              const activeRemoved = !remaining.some((tab) => tab.id === activeIdRef.current);
              setTabs(remaining);
              if (activeRemoved) {
                setActiveId(remaining[remaining.length - 1]?.id ?? null);
                resetFindSilently();
              }
            }
            const currentFolder = folderRef.current;
            if (currentFolder && isPathInside(entry.path, currentFolder.path)) {
              closeFolder();
            } else {
              setExpandedDirs((prev) => new Set(Array.from(prev).filter((dir) => !isPathInside(entry.path, dir))));
              setChildrenMap((prev) => {
                const next = { ...prev };
                Object.keys(next).forEach((key) => {
                  if (isPathInside(entry.path, key)) delete next[key];
                });
                return next;
              });
              await refreshFolder();
            }
            toast('已移到回收站', 'success');
          },
          () => setConfirm(null),
        ),
      );
    },
    [closeFolder, refreshFolder, resetFindSilently, toast],
  );

  const handleOpenEntry = useCallback(
    (entry: FileEntry) => {
      if (entry.isDir) {
        void toggleDir(entry.path);
      } else if (entry.kind === 'text') {
        void openFileByPath(entry.path, entry.name);
      } else {
        void window.desktop.openPath(entry.path).then((res) => {
          if (res.error) toast(`无法打开文件：${res.error}`, 'error');
        });
      }
    },
    [openFileByPath, toast, toggleDir],
  );

  const openEntryContextMenu = useCallback(
    (event: ReactMouseEvent, entry: FileEntry) => {
      event.preventDefault();
      event.stopPropagation();
      const items: MenuEntry[] = [];
      if (entry.isDir) {
        items.push(
          { label: '新建文件', onClick: () => promptNewFile(entry.path) },
          { label: '新建文件夹', onClick: () => promptNewFolder(entry.path) },
          { type: 'separator' },
        );
      } else {
        items.push({
          label: entry.kind === 'text' ? '打开' : '用系统程序打开',
          onClick: () => handleOpenEntry(entry),
        });
      }
      items.push(
        { label: '重命名', onClick: () => promptRename(entry) },
        { label: '删除', onClick: () => promptDelete(entry) },
        { type: 'separator' },
        { label: '在文件夹中显示', onClick: () => void window.desktop.revealPath(entry.path) },
      );
      const x = 'clientX' in event && event.clientX ? event.clientX : (event.currentTarget as HTMLElement).getBoundingClientRect().left;
      const y = 'clientY' in event && event.clientY ? event.clientY : (event.currentTarget as HTMLElement).getBoundingClientRect().bottom;
      setContextMenu({ x, y, items });
    },
    [handleOpenEntry, promptDelete, promptNewFile, promptNewFolder, promptRename],
  );

  const openFolderContextMenu = useCallback(
    (event: ReactMouseEvent) => {
      event.preventDefault();
      const currentFolder = folderRef.current;
      if (!currentFolder) return;
      setContextMenu({
        x: event.clientX,
        y: event.clientY,
        items: [
          { label: '新建文件', onClick: () => promptNewFile(currentFolder.path) },
          { label: '新建文件夹', onClick: () => promptNewFolder(currentFolder.path) },
          { type: 'separator' },
          { label: '刷新文件列表', onClick: () => void refreshFolder() },
          { label: '在资源管理器中显示', onClick: () => void window.desktop.revealPath(currentFolder.path) },
          { type: 'separator' },
          { label: '关闭文件夹', onClick: closeFolder },
        ],
      });
    },
    [closeFolder, promptNewFile, promptNewFolder, refreshFolder],
  );

  /* ------------------------------ 插入与格式 ------------------------------ */

  const insertBlockMarkdown = useCallback(
    async (markdown: string) => {
      if (!activeIdRef.current) return;
      if (modeRef.current === 'ir') {
        await ir.insertBlock(markdown);
      } else if (modeRef.current === 'source') {
        source.insertBlock(markdown, true);
      } else {
        toast('预览模式下无法编辑，请先切换到即时渲染或源代码模式', 'info');
      }
    },
    [ir, source, toast],
  );

  const insertInlineMarkdown = useCallback(
    async (markdown: string) => {
      if (!activeIdRef.current) return;
      if (modeRef.current === 'ir') {
        await ir.insertInline(markdown);
      } else if (modeRef.current === 'source') {
        source.insertText(markdown);
      } else {
        toast('预览模式下无法编辑，请先切换到即时渲染或源代码模式', 'info');
      }
    },
    [ir, source, toast],
  );

  const ensureDocDir = useCallback(async (): Promise<{ dir: string; tabId: string } | null> => {
    const tab = readLiveTab();
    if (!tab) {
      toast('请先新建或打开一个文档', 'info');
      return null;
    }
    if (tab.path) {
      const dir = dirname(tab.path);
      await syncDocDir(dir);
      return { dir, tabId: tab.id };
    }
    const savedPath = await saveTab(tab.id, false);
    if (!savedPath) return null;
    const dir = dirname(savedPath);
    await syncDocDir(dir);
    return { dir, tabId: tab.id };
  }, [readLiveTab, saveTab, syncDocDir, toast]);

  const pickLocalAssets = useCallback(
    async (kind: 'image' | 'video'): Promise<PickedAssets | null> => {
      const ctx = await ensureDocDir();
      if (!ctx) return null;
      const res = await window.desktop.pickAssets(kind, ctx.dir);
      if (res.canceled) return null;
      if (res.error || !res.paths) return { paths: [], error: res.error || '选择资源失败' };
      if (folderRef.current) void refreshFolder();
      return { paths: res.paths };
    },
    [ensureDocDir, refreshFolder],
  );

  const openLinkModal = useCallback(() => {
    if (!activeIdRef.current || modeRef.current === 'preview') return;
    let selected = '';
    try {
      selected =
        modeRef.current === 'ir' ? ir.getSelectionText() : modeRef.current === 'source' ? source.getSelectionText() : '';
    } catch {
      selected = '';
    }
    setLinkModal({ initialText: selected.replace(/\s+/g, ' ').trim().slice(0, 200) });
  }, [ir, source]);

  const setHeadingAction = useCallback(
    async (level: number) => {
      if (!activeIdRef.current || modeRef.current === 'preview') return;
      if (modeRef.current === 'ir') await ir.setHeading(level);
      else source.setHeading(level);
    },
    [ir, source],
  );

  const handleFormat = useCallback(
    async (action: string, level = 0) => {
      if (!activeIdRef.current) return;
      if (modeRef.current === 'preview') {
        toast('预览模式下无法修改内容，请先切换到即时渲染或源代码模式', 'info');
        return;
      }
      if (action === 'link') {
        openLinkModal();
        return;
      }
      if (action === 'heading') {
        await setHeadingAction(level);
        return;
      }
      if (modeRef.current === 'ir') {
        const toolbarMap: Record<string, string> = {
          bold: 'bold',
          italic: 'italic',
          strike: 'strike',
          'inline-code': 'inline-code',
          quote: 'quote',
          'unordered-list': 'list',
          'ordered-list': 'ordered-list',
          task: 'check',
          'code-block': 'code',
          'horizontal-rule': 'line',
        };
        const toolbar = toolbarMap[action];
        if (toolbar) await ir.runToolbar(toolbar);
        return;
      }
      // 源代码模式
      switch (action) {
        case 'bold':
          source.wrapInline('**', '**', '加粗文本');
          break;
        case 'italic':
          source.wrapInline('*', '*', '斜体文本');
          break;
        case 'strike':
          source.wrapInline('~~', '~~', '删除文本');
          break;
        case 'inline-code':
          source.wrapInline('`', '`', 'code');
          break;
        case 'quote':
          source.toggleLinePrefix('quote');
          break;
        case 'unordered-list':
          source.toggleLinePrefix('unordered');
          break;
        case 'ordered-list':
          source.toggleLinePrefix('ordered');
          break;
        case 'task':
          source.toggleLinePrefix('task');
          break;
        case 'code-block':
          source.wrapCodeBlock('');
          break;
        case 'horizontal-rule':
          source.insertHorizontalRule();
          break;
        default:
          break;
      }
    },
    [ir, openLinkModal, setHeadingAction, source, toast],
  );

  const handleUndo = useCallback(() => {
    if (!activeIdRef.current || modeRef.current === 'preview') return;
    if (modeRef.current === 'ir') void ir.undo();
    else source.undo();
  }, [ir, source]);

  const handleRedo = useCallback(() => {
    if (!activeIdRef.current || modeRef.current === 'preview') return;
    if (modeRef.current === 'ir') void ir.redo();
    else source.redo();
  }, [ir, source]);

  const handleEditAction = useCallback(
    async (action: 'cut' | 'copy' | 'paste' | 'selectAll') => {
      if (modeRef.current === 'preview' && (action === 'cut' || action === 'paste')) {
        toast('预览模式下无法修改内容', 'info');
        return;
      }
      try {
        await window.desktop.editAction(action);
      } catch {
        // ignore
      }
    },
    [toast],
  );

  /* ------------------------------ 拖拽与粘贴 ------------------------------ */

  const handlePastedImages = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const ctx = await ensureDocDir();
      if (!ctx) return;
      const paths: string[] = [];
      for (const file of files) {
        try {
          const buffer = await file.arrayBuffer();
          const hasExt = /\.[a-z0-9]+$/i.test(file.name || '');
          const fileName = hasExt ? file.name : `pasted-image-${timestampForFile()}.png`;
          const res = await window.desktop.saveBufferAsset(ctx.dir, fileName, buffer);
          if (res.error || !res.path) {
            toast(`粘贴图片失败：${res.error || '未知错误'}`, 'error');
          } else {
            paths.push(res.path);
          }
        } catch (err) {
          toast(`粘贴图片失败：${String((err as Error)?.message || err)}`, 'error');
        }
      }
      if (paths.length > 0) {
        const markdown = paths
          .map((p, index) => `![粘贴的图片${paths.length > 1 ? ` ${index + 1}` : ''}](${p})`)
          .join('\n\n');
        await insertBlockMarkdown(markdown);
        toast(`已插入 ${paths.length} 张图片`, 'success');
        if (folderRef.current) void refreshFolder();
      }
    },
    [ensureDocDir, insertBlockMarkdown, refreshFolder, toast],
  );

  const handleDropFiles = useCallback(
    async (files: File[]) => {
      const paths = files.map((file) => window.desktop.getPathForFile(file)).filter(Boolean);
      if (paths.length === 0) return;
      const textPaths = paths.filter((p) => isTextExt(basename(p)));
      const imagePaths = paths.filter((p) => IMAGE_RE.test(p));
      const videoPaths = paths.filter((p) => VIDEO_RE.test(p));

      for (const p of textPaths) {
        await openFileByPath(p);
      }
      if (imagePaths.length === 0 && videoPaths.length === 0) {
        if (textPaths.length === 0) toast('仅支持拖入 Markdown / 文本文件、图片或视频', 'info');
        return;
      }
      if (!activeIdRef.current) {
        toast('请先新建或打开一个文档，再拖入图片或视频', 'info');
        return;
      }
      if (modeRef.current === 'preview') {
        toast('预览模式下无法插入，请切换到即时渲染或源代码模式', 'info');
        return;
      }
      const ctx = await ensureDocDir();
      if (!ctx) return;

      if (imagePaths.length > 0) {
        const res = await window.desktop.copyAssets(imagePaths, ctx.dir);
        if (res.error) {
          toast(`复制图片失败：${res.error}`, 'error');
        } else if (res.paths && res.paths.length > 0) {
          const markdown = res.paths
            .map((p, index) => `![${stripExt(basename(imagePaths[index] || p)) || '图片'}](${p})`)
            .join('\n\n');
          await insertBlockMarkdown(markdown);
          toast(`已插入 ${res.paths.length} 张图片`, 'success');
        }
      }
      if (videoPaths.length > 0) {
        const res = await window.desktop.copyAssets(videoPaths, ctx.dir);
        if (res.error) {
          toast(`复制视频失败：${res.error}`, 'error');
        } else if (res.paths && res.paths.length > 0) {
          const markdown = res.paths
            .map((p) => `<video src="${p.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" controls preload="metadata"></video>`)
            .join('\n\n');
          await insertBlockMarkdown(markdown);
          toast(`已插入 ${res.paths.length} 个视频`, 'success');
        }
      }
      if (folderRef.current) void refreshFolder();
    },
    [ensureDocDir, insertBlockMarkdown, openFileByPath, refreshFolder, toast],
  );

  // 全局粘贴图片（截图等）
  useEffect(() => {
    if (modalOpen) return undefined;
    const onPaste = (event: ClipboardEvent) => {
      if (!activeIdRef.current || modeRef.current === 'preview') return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const items = Array.from(event.clipboardData?.items ?? []);
      const imageFiles = items
        .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((file): file is File => Boolean(file));
      if (imageFiles.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      void handlePastedImages(imageFiles);
    };
    window.addEventListener('paste', onPaste, true);
    return () => window.removeEventListener('paste', onPaste, true);
  }, [handlePastedImages, modalOpen]);

  /* ------------------------------ 查找与替换 ------------------------------ */

  const clearDomHighlights = useCallback(() => {
    try {
      const highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
      highlights?.delete('find-all');
      highlights?.delete('find-current');
    } catch {
      // ignore
    }
  }, []);

  const applyDomHighlights = useCallback((ranges: Range[], index: number) => {
    try {
      const highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
      const HighlightCtor = (
        window as unknown as {
          Highlight?: new () => { add(range: Range): void };
        }
      ).Highlight;
      if (!highlights || !HighlightCtor) return;
      const all = new HighlightCtor();
      ranges.forEach((range) => all.add(range));
      highlights.set('find-all', all);
      const current = new HighlightCtor();
      if (index >= 0 && ranges[index]) current.add(ranges[index]);
      highlights.set('find-current', current);
    } catch {
      // 浏览器不支持自定义高亮时仅依赖滚动定位
    }
  }, []);

  const collectRanges = useCallback((root: HTMLElement, query: string, caseSensitive: boolean): Range[] => {
    const ranges: Range[] = [];
    const needle = caseSensitive ? query : query.toLowerCase();
    if (!needle) return ranges;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest('.vditor-copy, .katex-mathml, annotation, script, style, .vditor-tip')) {
          return NodeFilter.FILTER_REJECT;
        }
        const text = node.nodeValue || '';
        if (!text.trim()) return NodeFilter.FILTER_REJECT;
        if (parent.offsetParent === null) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node = walker.nextNode();
    while (node) {
      const text = node.nodeValue || '';
      const haystack = caseSensitive ? text : text.toLowerCase();
      let from = 0;
      while (from <= haystack.length) {
        const idx = haystack.indexOf(needle, from);
        if (idx < 0) break;
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + needle.length);
        ranges.push(range);
        from = idx + Math.max(1, needle.length);
      }
      node = walker.nextNode();
    }
    return ranges;
  }, []);

  const scrollRangeIntoView = useCallback((range: Range) => {
    const parent = range.startContainer.parentElement;
    const container = parent?.closest<HTMLElement>('.vditor-ir > .vditor-reset, .preview-scroll');
    if (!container) return;
    try {
      const rect = range.getBoundingClientRect();
      const box = container.getBoundingClientRect();
      const inView = rect.top >= box.top + 70 && rect.bottom <= box.bottom - 70;
      if (!inView) {
        container.scrollTo({
          top: container.scrollTop + (rect.top - box.top) - container.clientHeight * 0.42,
          behavior: 'smooth',
        });
      }
    } catch {
      parent?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, []);

  const closeFind = useCallback(() => {
    setFindOpen(false);
    findStateRef.current = { query: '', caseSensitive: false, ranges: [], index: -1, sourceTotal: 0 };
    source.setSearchQuery('', false, '');
    clearDomHighlights();
    window.requestAnimationFrame(() => {
      if (modeRef.current === 'ir') ir.focus();
      else if (modeRef.current === 'source') source.focus();
    });
  }, [clearDomHighlights, ir, source]);

  const openFind = useCallback(
    (target: 'find' | 'replace') => {
      if (!activeIdRef.current) return;
      if (!findOpen) {
        let selected = '';
        try {
          selected =
            modeRef.current === 'ir'
              ? ir.getSelectionText()
              : modeRef.current === 'source'
                ? source.getSelectionText()
                : '';
        } catch {
          selected = '';
        }
        const seed = selected && !selected.includes('\n') && selected.length <= 120 ? selected : '';
        setFindInitialQuery(seed);
        setFindFocus((prev) => ({ seq: prev.seq + 1, target }));
        setFindOpen(true);
      } else {
        setFindFocus((prev) => ({ seq: prev.seq + 1, target }));
      }
    },
    [findOpen, ir, source],
  );

  const handleFindSearch = useCallback(
    (query: string, caseSensitive: boolean): FindResult => {
      const state = findStateRef.current;
      state.query = query;
      state.caseSensitive = caseSensitive;
      state.index = -1;
      state.ranges = [];
      if (!query) {
        state.sourceTotal = 0;
        source.setSearchQuery('', false, '');
        clearDomHighlights();
        return { index: -1, total: 0 };
      }
      if (modeRef.current === 'source') {
        source.setSearchQuery(query, caseSensitive, '');
        const total = source.countMatches(query, caseSensitive);
        state.sourceTotal = total;
        clearDomHighlights();
        return { index: -1, total };
      }
      const root =
        modeRef.current === 'ir'
          ? irHostRef.current?.querySelector<HTMLElement>('.vditor-ir') ?? null
          : previewElRef.current;
      const ranges = root ? collectRanges(root, query, caseSensitive) : [];
      state.ranges = ranges;
      state.sourceTotal = ranges.length;
      applyDomHighlights(ranges, -1);
      return { index: -1, total: ranges.length };
    },
    [applyDomHighlights, clearDomHighlights, collectRanges, source],
  );

  const handleFindNext = useCallback(
    (query: string, caseSensitive: boolean): FindResult => {
      const state = findStateRef.current;
      if (modeRef.current === 'source') {
        const total = state.sourceTotal || source.countMatches(query, caseSensitive);
        if (total === 0) return { index: -1, total: 0 };
        source.setSearchQuery(query, caseSensitive, '');
        source.findNext(true);
        state.index = state.index < 0 ? 0 : (state.index + 1) % total;
        return { index: state.index, total };
      }
      if (state.ranges.length === 0) {
        const fresh = handleFindSearch(query, caseSensitive);
        if (fresh.total === 0) return fresh;
        return handleFindNext(query, caseSensitive);
      }
      state.index = state.index < 0 ? 0 : (state.index + 1) % state.ranges.length;
      applyDomHighlights(state.ranges, state.index);
      scrollRangeIntoView(state.ranges[state.index]);
      return { index: state.index, total: state.ranges.length };
    },
    [applyDomHighlights, handleFindSearch, scrollRangeIntoView, source],
  );

  const handleFindPrev = useCallback(
    (query: string, caseSensitive: boolean): FindResult => {
      const state = findStateRef.current;
      if (modeRef.current === 'source') {
        const total = state.sourceTotal || source.countMatches(query, caseSensitive);
        if (total === 0) return { index: -1, total: 0 };
        source.setSearchQuery(query, caseSensitive, '');
        source.findPrevious(true);
        state.index = state.index <= 0 ? total - 1 : state.index - 1;
        return { index: state.index, total };
      }
      if (state.ranges.length === 0) {
        const fresh = handleFindSearch(query, caseSensitive);
        if (fresh.total === 0) return fresh;
        return handleFindPrev(query, caseSensitive);
      }
      state.index = state.index <= 0 ? state.ranges.length - 1 : state.index - 1;
      applyDomHighlights(state.ranges, state.index);
      scrollRangeIntoView(state.ranges[state.index]);
      return { index: state.index, total: state.ranges.length };
    },
    [applyDomHighlights, handleFindSearch, scrollRangeIntoView, source],
  );

  const handleReplaceNext = useCallback(
    (query: string, caseSensitive: boolean, replacement: string): FindResult => {
      if (modeRef.current !== 'source') return { index: -1, total: 0 };
      const state = findStateRef.current;
      source.setSearchQuery(query, caseSensitive, replacement);
      const replaced = source.replaceNext(true);
      source.setSearchQuery(query, caseSensitive, replacement);
      const total = source.countMatches(query, caseSensitive);
      if (total === 0) {
        state.index = -1;
      } else if (!replaced) {
        state.index = state.index < 0 ? 0 : state.index % total;
      } else {
        state.index = state.index < 0 ? 0 : state.index % total;
      }
      state.sourceTotal = total;
      return { index: state.index, total };
    },
    [source],
  );

  const handleReplaceAll = useCallback(
    (query: string, caseSensitive: boolean, replacement: string): FindResult => {
      if (modeRef.current !== 'source') return { index: -1, total: 0 };
      const count = source.replaceAllLiteral(query, replacement, caseSensitive);
      source.setSearchQuery(query, caseSensitive, replacement);
      const total = source.countMatches(query, caseSensitive);
      findStateRef.current.sourceTotal = total;
      findStateRef.current.index = total > 0 ? 0 : -1;
      if (count > 0) toast(`已替换 ${count} 处`, 'success');
      else toast('没有找到可替换的内容', 'info');
      return { index: findStateRef.current.index, total };
    },
    [source, toast],
  );

  /* ------------------------------ 视图、主题、偏好 ------------------------------ */

  const switchMode = useCallback(
    (next: EditorMode) => {
      if (!activeIdRef.current || next === modeRef.current) return;
      flushActiveContent();
      resetFindSilently();
      if (next === 'preview') setActiveHeading(-1);
      setMode(next);
    },
    [flushActiveContent, resetFindSilently],
  );

  const toggleSourceMode = useCallback(() => {
    switchMode(modeRef.current === 'source' ? 'ir' : 'source');
  }, [switchMode]);

  const toggleSidebar = useCallback(() => setSidebarOpen((prev) => !prev), []);

  const toggleFind = useCallback(() => {
    if (!activeIdRef.current) return;
    if (findOpen) closeFind();
    else openFind('find');
  }, [closeFind, findOpen, openFind]);

  const toggleFocusMode = useCallback(() => {
    setFocusMode((prev) => !prev);
    window.requestAnimationFrame(() => {
      if (modeRef.current === 'ir') ir.updateFocusBlock();
    });
  }, [ir]);

  const toggleTypewriter = useCallback(async () => {
    const next = !typewriterModeRef.current;
    typewriterModeRef.current = next;
    setTypewriterMode(next);
    ir.setTypewriterMode(next);
    if (modeRef.current === 'ir' && activeIdRef.current) {
      const live = readLiveTab();
      if (!live) return;
      const scrollEl = irHostRef.current?.querySelector<HTMLElement>('.vditor-ir > .vditor-reset');
      const top = scrollEl?.scrollTop ?? 0;
      try {
        await ir.recreate(live.content, themeRef.current);
        if (typewriterModeRef.current !== next) return;
        ir.focus();
        const nextScroll = irHostRef.current?.querySelector<HTMLElement>('.vditor-ir > .vditor-reset');
        if (nextScroll) nextScroll.scrollTop = top;
      } catch (err) {
        toast(`切换打字机模式失败：${String((err as Error)?.message || err)}`, 'error');
      }
    }
  }, [ir, readLiveTab, toast]);

  const changeZoom = useCallback((delta: number) => {
    setZoom((prev) => Math.round(Math.min(2, Math.max(0.6, prev + delta)) * 10) / 10);
  }, []);

  const resetZoom = useCallback(() => setZoom(1), []);

  const cycleTheme = useCallback(() => {
    const index = THEMES.findIndex((item) => item.id === themeRef.current);
    setTheme(THEMES[(index + 1) % THEMES.length].id);
  }, []);

  const handleOutlineClick = useCallback(
    (heading: Heading) => {
      const m = modeRef.current;
      if (m === 'source') {
        source.goToLine(heading.line);
      } else if (m === 'ir') {
        ir.scrollToHeading(heading.index);
      } else {
        const el = previewElRef.current?.querySelectorAll('h1, h2, h3, h4, h5, h6')[heading.index];
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      setActiveHeading(heading.index);
    },
    [ir, source],
  );

  /* ------------------------------ 导出 ------------------------------ */

  const waitForPreviewReady = useCallback(async (el: HTMLElement) => {
    const images = Array.from(el.querySelectorAll('img'));
    await Promise.all(
      images.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) {
              resolve();
              return;
            }
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              resolve();
            };
            img.addEventListener('load', finish, { once: true });
            img.addEventListener('error', finish, { once: true });
            window.setTimeout(finish, 2500);
          }),
      ),
    );
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
    });
  }, []);

  const exportPdf = useCallback(async () => {
    if (exportingRef.current) return;
    const live = flushActiveContent();
    if (!live) return;
    exportingRef.current = true;
    try {
      const el = previewElRef.current;
      if (!el) {
        toast('预览尚未准备好，请稍后重试', 'error');
        return;
      }
      const ok = await renderPreviewContent(live.content);
      if (!ok) return;
      await waitForPreviewReady(el);
      const res = await window.desktop.exportPdf({
        defaultDir: live.path ? dirname(live.path) : folderRef.current?.path,
        defaultName: `${stripExt(live.name)}.pdf`,
      });
      if (res.canceled) return;
      if (res.error || !res.path) {
        toast(`导出 PDF 失败：${res.error || '未知错误'}`, 'error');
        return;
      }
      toast(`已导出 PDF：${res.path}`, 'success');
    } finally {
      exportingRef.current = false;
    }
  }, [flushActiveContent, renderPreviewContent, toast, waitForPreviewReady]);

  const exportHtml = useCallback(async () => {
    if (exportingRef.current) return;
    const live = flushActiveContent();
    if (!live) return;
    exportingRef.current = true;
    try {
      const el = previewElRef.current;
      if (!el) {
        toast('预览尚未准备好，请稍后重试', 'error');
        return;
      }
      toast('正在生成独立的 HTML 文件…', 'info');
      const ok = await renderPreviewContent(live.content);
      if (!ok) return;
      await waitForPreviewReady(el);
      const html = await buildExportHtml({
        previewElement: el,
        docPath: live.path,
        baseUrl: DOC_BASE_URL,
        title: stripExt(live.name),
        theme: themeRef.current,
      });
      const res = await window.desktop.exportHtml({
        defaultDir: live.path ? dirname(live.path) : folderRef.current?.path,
        defaultName: `${stripExt(live.name)}.html`,
        html,
      });
      if (res.canceled) return;
      if (res.error || !res.path) {
        toast(`导出 HTML 失败：${res.error || '未知错误'}`, 'error');
        return;
      }
      toast(`已导出 HTML：${res.path}`, 'success');
    } catch (err) {
      toast(`导出 HTML 失败：${String((err as Error)?.message || err)}`, 'error');
    } finally {
      exportingRef.current = false;
    }
  }, [flushActiveContent, renderPreviewContent, toast, waitForPreviewReady]);

  const revealActiveInFolder = useCallback(() => {
    const doc = activeDocRef.current;
    if (doc?.path) void window.desktop.revealPath(doc.path);
  }, []);

  /* ------------------------------ 启动：系统事件与恢复 ------------------------------ */

  const openPathRef = useRef(openFileByPath);
  openPathRef.current = openFileByPath;
  const openFolderRef = useRef(openFolderByPath);
  openFolderRef.current = openFolderByPath;
  const requestCloseRef = useRef(handleRequestClose);
  requestCloseRef.current = handleRequestClose;

  useEffect(() => {
    const desktop = window.desktop;
    if (!desktop) return undefined;
    let disposed = false;
    void desktop.getInfo().then((info) => !disposed && setAppInfo(info)).catch(() => undefined);
    void desktop.isMaximized().then((value) => !disposed && setMaximized(value)).catch(() => undefined);
    const offMax = desktop.onMaximizedChange(setMaximized);
    const offOpen = desktop.onOpenPath((filePath) => {
      void openPathRef.current(filePath);
    });
    const offClose = desktop.onRequestClose(() => {
      void requestCloseRef.current();
    });
    void desktop
      .getLaunchFile()
      .then((filePath) => {
        if (filePath && !disposed) void openPathRef.current(filePath);
      })
      .catch(() => undefined);
    try {
      const lastFolder = localStorage.getItem('mojian.lastFolder');
      if (lastFolder) void openFolderRef.current(lastFolder, true);
    } catch {
      // ignore
    }
    return () => {
      disposed = true;
      offMax();
      offOpen();
      offClose();
    };
  }, []);

  // 右键菜单关闭逻辑
  useEffect(() => {
    if (!contextMenu) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (!contextMenuRef.current?.contains(event.target as Node)) setContextMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setContextMenu(null);
    };
    const onBlur = () => setContextMenu(null);
    document.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onBlur);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onBlur);
    };
  }, [contextMenu]);

  // 全局快捷键
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

      if (event.key === 'Escape') {
        if (contextMenu) {
          event.preventDefault();
          setContextMenu(null);
        }
        return;
      }
      if (modalOpenRef.current) return;

      if (event.key === 'F1') {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (event.key === 'F8') {
        event.preventDefault();
        toggleFocusMode();
        return;
      }
      if (event.key === 'F9') {
        event.preventDefault();
        void toggleTypewriter();
        return;
      }
      if (event.key === 'F11') {
        event.preventDefault();
        window.desktop?.toggleFullScreen();
        return;
      }

      const modKey = isMac ? event.metaKey : event.ctrlKey;
      if (!modKey) return;
      const key = event.key.toLowerCase();
      const code = event.code;

      if (key === 'n' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        newTab();
        return;
      }
      if (key === 'o' && !event.altKey) {
        event.preventDefault();
        if (event.shiftKey) void handleOpenFolder();
        else void handleOpenFileDialog();
        return;
      }
      if (key === 's' && !event.altKey) {
        if (!activeIdRef.current) return;
        event.preventDefault();
        void saveTab(activeIdRef.current, event.shiftKey);
        return;
      }
      if (key === 'w' && !event.shiftKey && !event.altKey) {
        if (!activeIdRef.current) return;
        event.preventDefault();
        closeTab(activeIdRef.current);
        return;
      }
      if (key === 'f' && !event.shiftKey && !event.altKey) {
        if (!activeIdRef.current) return;
        event.preventDefault();
        openFind('find');
        return;
      }
      if (key === 'h' && !event.shiftKey && !event.altKey) {
        if (!activeIdRef.current) return;
        event.preventDefault();
        openFind('replace');
        return;
      }
      if ((key === '/' || code === 'Slash') && !event.shiftKey && !event.altKey) {
        if (!activeIdRef.current) return;
        event.preventDefault();
        toggleSourceMode();
        return;
      }
      if (key === '=' || key === '+' || code === 'NumpadAdd') {
        event.preventDefault();
        changeZoom(0.1);
        return;
      }
      if (key === '-' || key === '_' || code === 'NumpadSubtract') {
        event.preventDefault();
        changeZoom(-0.1);
        return;
      }
      if ((key === '0' || code === 'Digit0' || code === 'Numpad0') && !event.altKey) {
        event.preventDefault();
        resetZoom();
        return;
      }

      // 标题级别：Ctrl/Cmd + Alt + 0..6
      if (event.altKey && !event.shiftKey && /^(Digit|Numpad)[0-6]$/.test(code)) {
        const level = parseInt(code.replace(/^(Digit|Numpad)/, ''), 10);
        const m = modeRef.current;
        if (!activeIdRef.current || m === 'preview' || typing) return;
        const inIR = m === 'ir' && Boolean(target?.closest?.('.vditor-ir'));
        if (inIR && level >= 1) return; // 交给 Vditor 原生快捷键
        event.preventDefault();
        void setHeadingAction(level);
        return;
      }
      if (event.altKey) return;

      if (key === 'k' && !event.shiftKey && !typing) {
        if (!activeIdRef.current || modeRef.current === 'preview') return;
        event.preventDefault();
        openLinkModal();
        return;
      }
      if (key === 'x' && event.shiftKey) {
        const m = modeRef.current;
        if (!activeIdRef.current || m === 'preview' || typing) return;
        const inIR = m === 'ir' && Boolean(target?.closest?.('.vditor-ir'));
        if (inIR) return; // Vditor 原生支持 ⇧⌘X
        event.preventDefault();
        void handleFormat('strike');
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  /* ------------------------------ 拖拽事件 ------------------------------ */

  const hasFiles = (event: ReactDragEvent) => Array.from(event.dataTransfer.types || []).includes('Files');

  const onDragEnter = (event: ReactDragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragOver(true);
  };
  const onDragOver = (event: ReactDragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (event: ReactDragEvent) => {
    if (!hasFiles(event)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  };
  const onDrop = (event: ReactDragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragOver(false);
    void handleDropFiles(Array.from(event.dataTransfer.files));
  };

  /* ------------------------------ 菜单定义 ------------------------------ */

  const editable = Boolean(activeDoc) && mode !== 'preview';

  const openImageModal = () => {
    if (!activeIdRef.current) return;
    if (modeRef.current === 'preview') {
      toast('预览模式下无法插入，请切换到即时渲染或源代码模式', 'info');
      return;
    }
    setImageModalOpen(true);
  };
  const openVideoModal = () => {
    if (!activeIdRef.current) return;
    if (modeRef.current === 'preview') {
      toast('预览模式下无法插入，请切换到即时渲染或源代码模式', 'info');
      return;
    }
    setVideoModalOpen(true);
  };
  const openMathModal = (initialMode: 'inline' | 'block') => {
    if (!activeIdRef.current) return;
    if (modeRef.current === 'preview') {
      toast('预览模式下无法插入，请切换到即时渲染或源代码模式', 'info');
      return;
    }
    setMathModal({ initialMode });
  };
  const openTableModal = () => {
    if (!activeIdRef.current) return;
    if (modeRef.current === 'preview') {
      toast('预览模式下无法插入，请切换到即时渲染或源代码模式', 'info');
      return;
    }
    setTableModalOpen(true);
  };

  const menus: MenuGroup[] = [
    {
      id: 'file',
      label: '文件',
      items: [
        { label: '新建文档', shortcut: `${mod}+N`, onClick: () => newTab() },
        { label: '打开文件…', shortcut: `${mod}+O`, onClick: () => void handleOpenFileDialog() },
        { label: '打开文件夹…', shortcut: `${mod}+${shift}+O`, onClick: () => void handleOpenFolder() },
        { type: 'separator' },
        { label: '保存', shortcut: `${mod}+S`, disabled: !activeDoc, onClick: () => void saveTab(activeIdRef.current ?? '', false) },
        { label: '另存为…', shortcut: `${mod}+${shift}+S`, disabled: !activeDoc, onClick: () => void saveTab(activeIdRef.current ?? '', true) },
        { type: 'separator' },
        { label: '导出为 PDF…', disabled: !activeDoc, onClick: () => void exportPdf() },
        { label: '导出为 HTML…', disabled: !activeDoc, onClick: () => void exportHtml() },
        { type: 'separator' },
        { label: '在文件夹中显示', disabled: !activeDoc?.path, onClick: revealActiveInFolder },
        { type: 'separator' },
        { label: '关闭标签页', shortcut: `${mod}+W`, disabled: !activeDoc, onClick: () => activeIdRef.current && closeTab(activeIdRef.current) },
        { label: '退出墨笺', onClick: () => window.desktop?.closeWindow() },
      ],
    },
    {
      id: 'edit',
      label: '编辑',
      items: [
        { label: '撤销', shortcut: `${mod}+Z`, disabled: !editable, onClick: handleUndo },
        { label: '重做', shortcut: `${mod}+Y`, disabled: !editable, onClick: handleRedo },
        { type: 'separator' },
        { label: '剪切', shortcut: `${mod}+X`, disabled: !editable, onClick: () => void handleEditAction('cut') },
        { label: '复制', shortcut: `${mod}+C`, disabled: !activeDoc, onClick: () => void handleEditAction('copy') },
        { label: '粘贴', shortcut: `${mod}+V`, disabled: !editable, onClick: () => void handleEditAction('paste') },
        { label: '全选', shortcut: `${mod}+A`, disabled: !activeDoc, onClick: () => void handleEditAction('selectAll') },
        { type: 'separator' },
        { label: '查找', shortcut: `${mod}+F`, disabled: !activeDoc, onClick: () => openFind('find') },
        { label: '查找并替换', shortcut: `${mod}+H`, disabled: !activeDoc, onClick: () => openFind('replace') },
        { type: 'separator' },
        { label: '插入图片…', disabled: !editable, onClick: openImageModal },
        { label: '插入视频…', disabled: !editable, onClick: openVideoModal },
        { label: '插入公式…', disabled: !editable, onClick: () => openMathModal('inline') },
      ],
    },
    {
      id: 'format',
      label: '格式',
      items: [
        { type: 'caption', label: '段落与标题' },
        { label: '正文', shortcut: `${mod}+${alt}+0`, disabled: !editable, onClick: () => void handleFormat('heading', 0) },
        { label: '标题 1', shortcut: `${mod}+${alt}+1`, disabled: !editable, onClick: () => void handleFormat('heading', 1) },
        { label: '标题 2', shortcut: `${mod}+${alt}+2`, disabled: !editable, onClick: () => void handleFormat('heading', 2) },
        { label: '标题 3', shortcut: `${mod}+${alt}+3`, disabled: !editable, onClick: () => void handleFormat('heading', 3) },
        { label: '标题 4', shortcut: `${mod}+${alt}+4`, disabled: !editable, onClick: () => void handleFormat('heading', 4) },
        { label: '标题 5', shortcut: `${mod}+${alt}+5`, disabled: !editable, onClick: () => void handleFormat('heading', 5) },
        { label: '标题 6', shortcut: `${mod}+${alt}+6`, disabled: !editable, onClick: () => void handleFormat('heading', 6) },
        { type: 'separator' },
        { label: '加粗', shortcut: `${mod}+B`, disabled: !editable, onClick: () => void handleFormat('bold') },
        { label: '斜体', shortcut: `${mod}+I`, disabled: !editable, onClick: () => void handleFormat('italic') },
        { label: '删除线', shortcut: `${mod}+${shift}+X`, disabled: !editable, onClick: () => void handleFormat('strike') },
        { label: '行内代码', shortcut: `${mod}+G`, disabled: !editable, onClick: () => void handleFormat('inline-code') },
        { type: 'separator' },
        { label: '引用', disabled: !editable, onClick: () => void handleFormat('quote') },
        { label: '无序列表', disabled: !editable, onClick: () => void handleFormat('unordered-list') },
        { label: '有序列表', disabled: !editable, onClick: () => void handleFormat('ordered-list') },
        { label: '任务清单', disabled: !editable, onClick: () => void handleFormat('task') },
        { type: 'separator' },
        { label: '代码块', shortcut: `${mod}+U`, disabled: !editable, onClick: () => void handleFormat('code-block') },
        { label: '表格…', disabled: !editable, onClick: openTableModal },
        { label: '水平分割线', disabled: !editable, onClick: () => void handleFormat('horizontal-rule') },
        { type: 'separator' },
        { label: '图片…', disabled: !editable, onClick: openImageModal },
        { label: '视频…', disabled: !editable, onClick: openVideoModal },
        { label: '行内公式…', disabled: !editable, onClick: () => openMathModal('inline') },
        { label: '块级公式…', disabled: !editable, onClick: () => openMathModal('block') },
        { label: '超链接…', shortcut: `${mod}+K`, disabled: !editable, onClick: openLinkModal },
      ],
    },
    {
      id: 'view',
      label: '视图',
      items: [
        { label: '即时渲染', disabled: !activeDoc, checked: mode === 'ir', onClick: () => switchMode('ir') },
        { label: '源代码', shortcut: `${mod}+/`, disabled: !activeDoc, checked: mode === 'source', onClick: () => switchMode('source') },
        { label: '预览', disabled: !activeDoc, checked: mode === 'preview', onClick: () => switchMode('preview') },
        { type: 'separator' },
        { label: '侧边栏', checked: sidebarOpen, onClick: toggleSidebar },
        {
          label: '文件列表',
          checked: sidebarOpen && sidebarTab === 'files',
          onClick: () => {
            setSidebarTab('files');
            setSidebarOpen(true);
          },
        },
        {
          label: '大纲',
          checked: sidebarOpen && sidebarTab === 'outline',
          onClick: () => {
            setSidebarTab('outline');
            setSidebarOpen(true);
          },
        },
        { label: '查找与替换', shortcut: `${mod}+F`, disabled: !activeDoc, onClick: () => openFind('find') },
        { type: 'separator' },
        { label: '专注模式', shortcut: 'F8', checked: focusMode, onClick: toggleFocusMode },
        { label: '打字机模式', shortcut: 'F9', checked: typewriterMode, onClick: () => void toggleTypewriter() },
        { type: 'separator' },
        { label: '放大', shortcut: `${mod}+=`, onClick: () => changeZoom(0.1) },
        { label: '缩小', shortcut: `${mod}+-`, onClick: () => changeZoom(-0.1) },
        { label: '重置缩放', shortcut: `${mod}+0`, onClick: resetZoom },
        { label: '切换全屏', shortcut: 'F11', onClick: () => window.desktop?.toggleFullScreen() },
      ],
    },
    {
      id: 'theme',
      label: '主题',
      alignRight: true,
      items: [
        { type: 'caption', label: '外观主题' },
        ...THEMES.map((item) => ({
          label: item.id === 'night' ? `${item.name}（暗色）` : item.name,
          checked: theme === item.id,
          onClick: () => setTheme(item.id),
        })),
      ],
    },
    {
      id: 'help',
      label: '帮助',
      alignRight: true,
      items: [
        { label: '快捷键参考', shortcut: 'F1', onClick: () => setShortcutsOpen(true) },
        { label: '关于墨笺', onClick: () => setAboutOpen(true) },
      ],
    },
  ];

  /* ------------------------------ 渲染辅助 ------------------------------ */

  const shellStyle = { '--sidebar-width': `${sidebarWidth}px` } as unknown as CSSProperties;

  const activeTabForBar = activeDoc;
  const contextMenuStyle: CSSProperties | undefined = contextMenu
    ? {
        left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 232)),
        top: Math.max(
          8,
          Math.min(
            contextMenu.y,
            window.innerHeight -
              (contextMenu.items.reduce(
                (height, item) => height + (item.type === 'separator' ? 11 : item.type === 'caption' ? 24 : 30),
                12,
              ) +
                8),
          ),
        ),
      }
    : undefined;

  const tabContextMenu = (event: ReactMouseEvent, id: string) => {
    event.preventDefault();
    event.stopPropagation();
    const tab = tabsRef.current.find((item) => item.id === id);
    if (!tab) return;
    const items: MenuEntry[] = [
      { label: '关闭', onClick: () => closeTab(id) },
      { label: '关闭其他标签页', onClick: () => closeOtherTabs(id) },
      { label: '关闭全部标签页', onClick: () => closeAllTabs() },
      { type: 'separator' },
      {
        label: '在文件夹中显示',
        disabled: !tab.path,
        onClick: () => {
          if (tab.path) void window.desktop.revealPath(tab.path);
        },
      },
    ];
    setContextMenu({ x: event.clientX, y: event.clientY, items });
  };

  /* ------------------------------ 视图 ------------------------------ */

  return (
    <div
      className="app-shell"
      style={shellStyle}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <Titlebar
        menus={menus}
        tabs={tabs}
        activeId={activeId}
        isDirty={(tab) => tab.content !== tab.savedContent}
        mode={mode}
        hasDoc={Boolean(activeDoc)}
        sidebarOpen={sidebarOpen}
        findOpen={findOpen}
        maximized={maximized}
        onActivateTab={activateTab}
        onCloseTab={closeTab}
        onTabContextMenu={tabContextMenu}
        onNewTab={() => newTab()}
        onSelectMode={switchMode}
        onToggleSidebar={toggleSidebar}
        onToggleFind={toggleFind}
      />

      <div className="app-body">
        {sidebarOpen ? (
          <Sidebar
            folder={folder}
            rootEntries={rootEntries}
            childrenMap={childrenMap}
            expanded={expandedDirs}
            loadingDirs={loadingDirs}
            activePath={activePath}
            sidebarTab={sidebarTab}
            headings={headings}
            activeHeading={activeHeading}
            width={sidebarWidth}
            hasDoc={Boolean(activeDoc)}
            onSelectTab={setSidebarTab}
            onOpenFolder={() => void handleOpenFolder()}
            onRefresh={() => void refreshFolder()}
            onCloseFolder={closeFolder}
            onNewFile={promptNewFile}
            onNewFolder={promptNewFolder}
            onToggleDir={(dir) => void toggleDir(dir)}
            onOpenEntry={handleOpenEntry}
            onEntryContextMenu={openEntryContextMenu}
            onFolderContextMenu={openFolderContextMenu}
            onOutlineClick={handleOutlineClick}
            onWidthChange={setSidebarWidth}
          />
        ) : null}

        <main className={`workspace${focusMode ? ' focus-mode' : ''}${typewriterMode ? ' typewriter-mode' : ''}`}>
          {activeDoc ? (
            <div className="editor-area">
              <div className={`editor-surface ir-surface markdown-surface${mode === 'ir' ? ' visible' : ''}`}>
                <div ref={setIrHost} className="ir-body" />
              </div>

              <div className={`editor-surface source-surface${mode === 'source' ? ' visible' : ''}`}>
                <div ref={setSourceHost} className="source-mount" />
              </div>

              <div
                className={`editor-surface preview-surface markdown-surface preview-scroll${
                  mode === 'preview' ? ' visible' : ''
                }`}
              >
                <article ref={previewElRef} className="preview-content vditor-reset" />
              </div>

              {findOpen ? (
                <FindBar
                  key={`${activeDoc.id}-${mode}`}
                  initialQuery={findInitialQuery}
                  focusSeq={findFocus.seq}
                  focusTarget={findFocus.target}
                  replaceHint={
                    mode === 'source'
                      ? undefined
                      : mode === 'ir'
                        ? '切换到源代码模式可替换'
                        : '预览模式仅支持查找'
                  }
                  onClose={closeFind}
                  onSearch={handleFindSearch}
                  onNext={handleFindNext}
                  onPrev={handleFindPrev}
                  onReplaceNext={handleReplaceNext}
                  onReplaceAll={handleReplaceAll}
                />
              ) : null}

              {dragOver ? (
                <div className="drop-overlay">
                  <ImageIcon size={30} />
                  松开鼠标，插入图片或视频
                  <span>支持同时拖入多个文件 · Markdown 文本将作为文档打开</span>
                </div>
              ) : null}
            </div>
          ) : (
            <Welcome
              recent={recentFiles}
              version={appInfo?.version ?? '1.0.0'}
              onNew={() => newTab()}
              onOpenFile={() => void handleOpenFileDialog()}
              onOpenFolder={() => void handleOpenFolder()}
              onOpenRecent={(file) => void handleOpenRecent(file)}
              onRemoveRecent={(path) => setRecentFiles((prev) => removeRecentFile(prev, path))}
              onOpenDemo={openDemo}
            />
          )}
        </main>
      </div>

      <StatusBar
        doc={activeTabForBar}
        dirty={dirty}
        cursor={cursor}
        words={words}
        mode={mode}
        theme={theme}
        zoom={zoom}
        focusMode={focusMode}
        typewriterMode={typewriterMode}
        folderName={folder?.name ?? null}
        onCycleTheme={cycleTheme}
        onResetZoom={resetZoom}
      />

      {contextMenu ? (
        <div className="context-menu" ref={contextMenuRef} style={contextMenuStyle} role="menu">
          {contextMenu.items.map((entry, index) => {
            if (entry.type === 'separator') return <div className="menu-sep" key={`ctx-sep-${index}`} />;
            if (entry.type === 'caption') {
              return (
                <div className="menu-caption" key={`ctx-cap-${index}`}>
                  {entry.label}
                </div>
              );
            }
            return (
              <button
                key={`${entry.label}-${index}`}
                type="button"
                className="menu-item"
                role="menuitem"
                disabled={entry.disabled}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setContextMenu(null);
                  entry.onClick();
                }}
              >
                <span className="menu-check" />
                <span className="menu-label">{entry.label}</span>
                {entry.shortcut ? <span className="menu-shortcut">{entry.shortcut}</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}

      <ToastStack toasts={toasts} />

      {confirm ? <ConfirmDialog key={`${confirm.title}-${confirm.confirmLabel}`} state={confirm} /> : null}
      {prompt ? <PromptDialog key={prompt.title} state={prompt} /> : null}

      {imageModalOpen ? (
        <ImageModal
          baseUrl={DOC_BASE_URL}
          onClose={() => setImageModalOpen(false)}
          onPickLocal={() => pickLocalAssets('image')}
          onInsert={insertBlockMarkdown}
        />
      ) : null}

      {videoModalOpen ? (
        <VideoModal
          baseUrl={DOC_BASE_URL}
          onClose={() => setVideoModalOpen(false)}
          onPickLocal={() => pickLocalAssets('video')}
          onInsert={insertBlockMarkdown}
        />
      ) : null}

      {mathModal ? (
        <MathModal
          cdn={CDN_URL}
          initialMode={mathModal.initialMode}
          onClose={() => setMathModal(null)}
          onInsert={(markdown, block) => (block ? insertBlockMarkdown(markdown) : insertInlineMarkdown(markdown))}
        />
      ) : null}

      {tableModalOpen ? (
        <TableModal onClose={() => setTableModalOpen(false)} onInsert={insertBlockMarkdown} />
      ) : null}

      {linkModal ? (
        <LinkModal
          initialText={linkModal.initialText}
          onClose={() => setLinkModal(null)}
          onInsert={insertInlineMarkdown}
        />
      ) : null}

      {shortcutsOpen ? <ShortcutsDialog isMac={isMac} onClose={() => setShortcutsOpen(false)} /> : null}
      {aboutOpen ? <AboutDialog info={appInfo} onClose={() => setAboutOpen(false)} /> : null}
    </div>
  );
}
