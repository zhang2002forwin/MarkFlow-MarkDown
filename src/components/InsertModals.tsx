import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import Vditor from 'vditor';
import {
  Code2,
  FileCode,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Sigma,
  Table2,
  Upload,
  Video,
} from 'lucide-react';
import { Modal } from './Modal';
import { escapeHtml, stripExt } from '../lib/utils';
import { normalizeRemoteUrl, resolveAssetUrl } from '../lib/public';

export interface PickedAssets {
  paths: string[];
  error?: string;
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* -------------------------------------------------------------------------- */
/* 插入图片                                                                    */
/* -------------------------------------------------------------------------- */

export interface ImageModalProps {
  baseUrl: string;
  onClose: () => void;
  onPickLocal: () => Promise<PickedAssets | null>;
  onInsert: (markdown: string) => void | Promise<void>;
}

export function ImageModal({ baseUrl, onClose, onPickLocal, onInsert }: ImageModalProps) {
  const [tab, setTab] = useState<'local' | 'remote'>('local');
  const [alt, setAlt] = useState('');
  const [url, setUrl] = useState('');
  const [localPaths, setLocalPaths] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const pickLocal = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await onPickLocal();
      if (result?.error === 'no-doc') {
        setError('请先保存文档，再插入本地图片。');
      } else if (result?.error) {
        setError(result.error);
      } else if (result?.paths?.length) {
        setLocalPaths(result.paths);
        if (!alt.trim()) setAlt(stripExt(result.paths[0].split('/').pop() || '图片'));
      }
    } catch (err) {
      setError(String((err as Error)?.message || err));
    } finally {
      setBusy(false);
    }
  };

  const insert = async () => {
    if (submitting) return;
    let markdown = '';
    const caption = alt.trim();
    if (tab === 'local') {
      if (localPaths.length === 0) {
        setError('请先选择一张或多张本地图片。');
        return;
      }
      markdown = localPaths
        .map((p) => `![${caption || stripExt(p.split('/').pop() || '')}](${p})`)
        .join('\n\n');
    } else {
      const normalized = normalizeRemoteUrl(url);
      if (!normalized) {
        setError('请输入图片地址。');
        return;
      }
      markdown = `![${caption}](${normalized})`;
    }
    setSubmitting(true);
    try {
      await onInsert(markdown);
      onClose();
    } catch (err) {
      setError(String((err as Error)?.message || err));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="插入图片"
      icon={<ImageIcon size={17} />}
      medium
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void insert()} disabled={submitting}>
            {submitting ? <Loader2 size={15} className="spin" /> : <ImageIcon size={15} />}
            插入图片
          </button>
        </>
      }
    >
      <div className="modal-tabs">
        <button type="button" className={`modal-tab${tab === 'local' ? ' active' : ''}`} onClick={() => setTab('local')}>
          <Upload size={14} />
          本地图片
        </button>
        <button type="button" className={`modal-tab${tab === 'remote' ? ' active' : ''}`} onClick={() => setTab('remote')}>
          <Link2 size={14} />
          网络图片
        </button>
      </div>

      {tab === 'local' ? (
        <>
          <button type="button" className="asset-drop" onClick={() => void pickLocal()} disabled={busy}>
            <span className="drop-icon">{busy ? <Loader2 size={20} className="spin" /> : <ImageIcon size={20} />}</span>
            <span className="drop-title">{busy ? '正在复制图片…' : localPaths.length ? '重新选择图片' : '点击选择本地图片'}</span>
            <span className="drop-sub">
              支持 PNG、JPG、GIF、WebP、SVG 等格式，可一次选择多张
              <br />
              图片会复制到文档目录的 assets 文件夹，并以相对路径引用
            </span>
          </button>
          {localPaths.length > 0 ? (
            <>
              <div className="asset-preview">
                <img src={resolveAssetUrl(baseUrl, localPaths[0])} alt="图片预览" />
              </div>
              <p className="modal-note">
                已选择 {localPaths.length} 张图片：
                {localPaths.map((p) => p.replace(/^\.\//, '')).join('、')}
              </p>
            </>
          ) : null}
        </>
      ) : (
        <div className="field">
          <label htmlFor="mojian-image-url">图片地址</label>
          <input
            id="mojian-image-url"
            className="input"
            value={url}
            placeholder="https://example.com/image.png"
            spellCheck={false}
            onChange={(event) => {
              setUrl(event.target.value);
              if (error) setError('');
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void insert();
            }}
          />
          {/^https?:\/\/\S+/i.test(url.trim()) ? (
            <div className="asset-preview">
              <img src={url.trim()} alt="网络图片预览" />
            </div>
          ) : null}
        </div>
      )}

      <div className="field" style={{ marginTop: 13 }}>
        <label htmlFor="mojian-image-alt">图片描述（可选）</label>
        <input
          id="mojian-image-alt"
          className="input"
          value={alt}
          placeholder="用于无障碍阅读与图片加载失败时显示"
          onChange={(event) => setAlt(event.target.value)}
        />
      </div>
      {error ? <div className="field-error">{error}</div> : null}
      <p className="modal-note">也可以直接把图片文件拖进编辑区，或粘贴剪贴板中的截图。</p>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 插入视频                                                                    */
/* -------------------------------------------------------------------------- */

export interface VideoModalProps {
  baseUrl: string;
  onClose: () => void;
  onPickLocal: () => Promise<PickedAssets | null>;
  onInsert: (markdown: string) => void | Promise<void>;
}

export function VideoModal({ baseUrl, onClose, onPickLocal, onInsert }: VideoModalProps) {
  const [tab, setTab] = useState<'local' | 'remote' | 'embed'>('local');
  const [url, setUrl] = useState('');
  const [embed, setEmbed] = useState('');
  const [localPaths, setLocalPaths] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const pickLocal = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await onPickLocal();
      if (result?.error === 'no-doc') {
        setError('请先保存文档，再插入本地视频。');
      } else if (result?.error) {
        setError(result.error);
      } else if (result?.paths?.length) {
        setLocalPaths(result.paths);
      }
    } catch (err) {
      setError(String((err as Error)?.message || err));
    } finally {
      setBusy(false);
    }
  };

  const insert = async () => {
    if (submitting) return;
    let markdown = '';
    if (tab === 'local') {
      if (localPaths.length === 0) {
        setError('请先选择一个或多个本地视频。');
        return;
      }
      markdown = localPaths
        .map((p) => `<video src="${escapeAttr(p)}" controls preload="metadata"></video>`)
        .join('\n\n');
    } else if (tab === 'remote') {
      const normalized = normalizeRemoteUrl(url);
      if (!normalized || !/^https?:\/\//i.test(normalized)) {
        setError('请输入以 http:// 或 https:// 开头的视频地址。');
        return;
      }
      markdown = `<video src="${escapeAttr(normalized)}" controls preload="metadata"></video>`;
    } else {
      const code = embed.trim();
      if (!code) {
        setError('请粘贴视频嵌入代码（HTML iframe）。');
        return;
      }
      markdown = code;
    }
    setSubmitting(true);
    try {
      await onInsert(markdown);
      onClose();
    } catch (err) {
      setError(String((err as Error)?.message || err));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="插入视频"
      icon={<Video size={17} />}
      medium
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void insert()} disabled={submitting}>
            {submitting ? <Loader2 size={15} className="spin" /> : <Video size={15} />}
            插入视频
          </button>
        </>
      }
    >
      <div className="modal-tabs">
        <button type="button" className={`modal-tab${tab === 'local' ? ' active' : ''}`} onClick={() => setTab('local')}>
          <Film size={14} />
          本地视频
        </button>
        <button type="button" className={`modal-tab${tab === 'remote' ? ' active' : ''}`} onClick={() => setTab('remote')}>
          <Link2 size={14} />
          网络地址
        </button>
        <button type="button" className={`modal-tab${tab === 'embed' ? ' active' : ''}`} onClick={() => setTab('embed')}>
          <FileCode size={14} />
          嵌入代码
        </button>
      </div>

      {tab === 'local' ? (
        <>
          <button type="button" className="asset-drop" onClick={() => void pickLocal()} disabled={busy}>
            <span className="drop-icon">{busy ? <Loader2 size={20} className="spin" /> : <Video size={20} />}</span>
            <span className="drop-title">{busy ? '正在复制视频…' : localPaths.length ? '重新选择视频' : '点击选择本地视频'}</span>
            <span className="drop-sub">
              支持 MP4、WebM、MOV、M4V、OGV 等格式
              <br />
              视频会复制到文档目录的 assets 文件夹，并以 HTML5 视频标签嵌入
            </span>
          </button>
          {localPaths.length > 0 ? (
            <>
              <div className="asset-preview">
                <video
                  src={resolveAssetUrl(baseUrl, localPaths[0])}
                  controls
                  muted
                  preload="metadata"
                  style={{ maxWidth: '100%', maxHeight: 220, borderRadius: 6, display: 'block', margin: '0 auto' }}
                />
              </div>
              <p className="modal-note">
                已选择 {localPaths.length} 个视频：{localPaths.map((p) => p.replace(/^\.\//, '')).join('、')}
              </p>
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'remote' ? (
        <div className="field">
          <label htmlFor="mojian-video-url">视频地址</label>
          <input
            id="mojian-video-url"
            className="input"
            value={url}
            placeholder="https://example.com/video.mp4"
            spellCheck={false}
            onChange={(event) => {
              setUrl(event.target.value);
              if (error) setError('');
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void insert();
            }}
          />
          <p className="modal-note">适用于可直接访问的 MP4 / WebM 等视频文件地址；在线视频平台请使用“嵌入代码”。</p>
        </div>
      ) : null}

      {tab === 'embed' ? (
        <div className="field">
          <label htmlFor="mojian-video-embed">嵌入代码</label>
          <textarea
            id="mojian-video-embed"
            className="textarea"
            value={embed}
            placeholder={'<iframe src="https://player.bilibili.com/player.html?bvid=..." allowfullscreen></iframe>'}
            spellCheck={false}
            onChange={(event) => {
              setEmbed(event.target.value);
              if (error) setError('');
            }}
          />
          <p className="modal-note">支持粘贴 iframe 等 HTML 片段；出于安全考虑，脚本与事件属性会被自动过滤。</p>
        </div>
      ) : null}

      {error ? <div className="field-error">{error}</div> : null}
      <p className="modal-note">视频在即时渲染与预览模式中都可以直接播放，导出 HTML 时本地视频会保留相对路径。</p>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 插入公式                                                                    */
/* -------------------------------------------------------------------------- */

export interface MathModalProps {
  cdn: string;
  initialMode?: 'inline' | 'block';
  onClose: () => void;
  onInsert: (markdown: string, block: boolean) => void | Promise<void>;
}

const MATH_SNIPPETS: { label: string; tex: string }[] = [
  { label: '分式', tex: '\\frac{a}{b}' },
  { label: '根号', tex: '\\sqrt{x}' },
  { label: '求和', tex: '\\sum_{i=1}^{n} i' },
  { label: '积分', tex: '\\int_{a}^{b} f(x) \\, dx' },
  { label: '极限', tex: '\\lim_{x \\to \\infty} f(x)' },
  { label: '矩阵', tex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}' },
  { label: '偏导', tex: '\\frac{\\partial f}{\\partial x}' },
  { label: '希腊字母', tex: '\\alpha, \\beta, \\gamma, \\theta' },
];

export function MathModal({ cdn, initialMode = 'inline', onClose, onInsert }: MathModalProps) {
  const [mode, setMode] = useState<'inline' | 'block'>(initialMode);
  const [tex, setTex] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const el = previewRef.current;
    if (!el) return undefined;
    const trimmed = tex.trim();
    if (!trimmed) {
      el.innerHTML = '<span class="math-placeholder">输入 LaTeX 公式后在此实时预览</span>';
      return undefined;
    }
    el.innerHTML =
      mode === 'inline'
        ? `<span class="language-math">${escapeHtml(trimmed)}</span>`
        : `<div class="language-math">${escapeHtml(trimmed)}</div>`;
    const timer = window.setTimeout(() => {
      try {
        Vditor.mathRender(el, {
          cdn,
          math: { engine: 'KaTeX', inlineDigit: true, macros: {} },
        });
      } catch {
        // 渲染错误会由 KaTeX 在预览区显示
      }
    }, 160);
    return () => window.clearTimeout(timer);
  }, [tex, mode, cdn]);

  const insertSnippet = (snippet: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setTex((prev) => (prev ? `${prev} ${snippet}` : snippet));
      return;
    }
    const start = textarea.selectionStart ?? tex.length;
    const end = textarea.selectionEnd ?? tex.length;
    const next = `${tex.slice(0, start)}${snippet}${tex.slice(end)}`;
    setTex(next);
    window.requestAnimationFrame(() => {
      textarea.focus();
      const caret = start + snippet.length;
      textarea.setSelectionRange(caret, caret);
    });
  };

  const insert = async () => {
    if (submitting) return;
    const trimmed = tex.trim();
    if (!trimmed) {
      setError('请输入 LaTeX 公式内容。');
      textareaRef.current?.focus();
      return;
    }
    setSubmitting(true);
    const markdown = mode === 'inline' ? `$${trimmed}$` : `$$\n${trimmed}\n$$`;
    try {
      await onInsert(markdown, mode === 'block');
      onClose();
    } catch (err) {
      setError(String((err as Error)?.message || err));
      setSubmitting(false);
    }
  };

  const onTexKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void insert();
    }
  };

  return (
    <Modal
      title="插入数学公式"
      icon={<Sigma size={17} />}
      medium
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void insert()} disabled={submitting}>
            {submitting ? <Loader2 size={15} className="spin" /> : <Sigma size={15} />}
            插入公式
          </button>
        </>
      }
    >
      <div className="math-toolbar">
        <div className="mode-pill">
          <button type="button" className={mode === 'inline' ? 'active' : ''} onClick={() => setMode('inline')}>
            <Code2 size={13} />
            行内公式
          </button>
          <button type="button" className={mode === 'block' ? 'active' : ''} onClick={() => setMode('block')}>
            <Sigma size={13} />
            块级公式
          </button>
        </div>
        <span className="spacer" />
        <span className="find-hint">Ctrl + Enter 快速插入</span>
      </div>

      <div className="field">
        <label htmlFor="mojian-math-tex">LaTeX 代码</label>
        <textarea
          id="mojian-math-tex"
          ref={textareaRef}
          className={`textarea${error ? ' error' : ''}`}
          value={tex}
          placeholder={mode === 'inline' ? '例如：E = mc^2' : '例如：\\int_{-\\infty}^{\\infty} e^{-x^2} \\, dx = \\sqrt{\\pi}'}
          spellCheck={false}
          style={{ minHeight: mode === 'block' ? 110 : 80 }}
          onChange={(event) => {
            setTex(event.target.value);
            if (error) setError('');
          }}
          onKeyDown={onTexKeyDown}
        />
        {error ? <div className="field-error">{error}</div> : null}
      </div>

      <div className="chip-row" style={{ marginBottom: 10 }}>
        {MATH_SNIPPETS.map((item) => (
          <button
            key={item.label}
            type="button"
            className="chip"
            title={item.tex}
            onClick={() => insertSnippet(item.tex)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="math-preview" ref={previewRef}>
        <span className="math-placeholder">输入 LaTeX 公式后在此实时预览</span>
      </div>
      <p className="modal-note">
        公式由 KaTeX 本地渲染。插入后会生成 {mode === 'inline' ? '$公式$' : '$$ 独占一行的块级公式 $$'}；若未选中文字，行内公式将插入到光标位置。
      </p>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 插入表格                                                                    */
/* -------------------------------------------------------------------------- */

export interface TableModalProps {
  onClose: () => void;
  onInsert: (markdown: string) => void | Promise<void>;
}

const MAX_GRID_ROWS = 8;
const MAX_GRID_COLS = 10;

function buildTable(rows: number, cols: number, align: 'left' | 'center' | 'right'): string {
  const header = Array.from({ length: cols }, (_, i) => `列 ${i + 1}`);
  const separator = Array.from({ length: cols }, () =>
    align === 'center' ? ':---:' : align === 'right' ? '---:' : ':---',
  );
  const bodyRow = Array.from({ length: cols }, () => '');
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...Array.from({ length: Math.max(0, rows - 1) }, () => `| ${bodyRow.join(' | ')} |`),
  ];
  return lines.join('\n');
}

export function TableModal({ onClose, onInsert }: TableModalProps) {
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const [hover, setHover] = useState<{ rows: number; cols: number } | null>(null);
  const [align, setAlign] = useState<'left' | 'center' | 'right'>('left');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const previewRows = hover?.rows ?? rows;
  const previewCols = hover?.cols ?? cols;
  const gridStyle = useMemo(
    () => ({ gridTemplateColumns: `repeat(${MAX_GRID_COLS}, 22px)` }),
    [],
  );

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (submitting) return;
    const safeRows = Math.min(30, Math.max(2, Number(rows) || 3));
    const safeCols = Math.min(16, Math.max(1, Number(cols) || 3));
    setSubmitting(true);
    try {
      await onInsert(buildTable(safeRows, safeCols, align));
      onClose();
    } catch (err) {
      setError(String((err as Error)?.message || err));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="插入表格"
      icon={<Table2 size={17} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" form="mojian-table-form" className="btn btn-primary" disabled={submitting}>
            {submitting ? <Loader2 size={15} className="spin" /> : <Table2 size={15} />}
            插入表格
          </button>
        </>
      }
    >
      <form id="mojian-table-form" onSubmit={(event) => void submit(event)}>
        <div className="table-insert-label">
          {previewCols} 列 × {previewRows} 行
        </div>
        <div
          className="table-insert-grid"
          style={gridStyle}
          onMouseLeave={() => setHover(null)}
        >
          {Array.from({ length: MAX_GRID_ROWS }).map((_, r) =>
            Array.from({ length: MAX_GRID_COLS }).map((__, c) => {
              const rr = r + 1;
              const cc = c + 1;
              const on = rr <= previewRows && cc <= previewCols;
              return (
                <button
                  key={`${rr}-${cc}`}
                  type="button"
                  className={`table-insert-cell${on ? ' on' : ''}`}
                  aria-label={`${cc} 列 ${rr} 行`}
                  onMouseEnter={() => setHover({ rows: rr, cols: cc })}
                  onClick={() => {
                    setRows(rr);
                    setCols(cc);
                    setHover(null);
                  }}
                />
              );
            }),
          )}
        </div>

        <div className="field-row" style={{ marginBottom: 13 }}>
          <div className="field" style={{ flex: 1, marginBottom: 0 }}>
            <label htmlFor="mojian-table-cols">列数</label>
            <input
              id="mojian-table-cols"
              className="input"
              type="number"
              min={1}
              max={16}
              value={cols}
              onChange={(event) => {
                setCols(Math.min(16, Math.max(1, Number(event.target.value) || 1)));
                setHover(null);
              }}
            />
          </div>
          <div className="field" style={{ flex: 1, marginBottom: 0 }}>
            <label htmlFor="mojian-table-rows">行数（含表头）</label>
            <input
              id="mojian-table-rows"
              className="input"
              type="number"
              min={2}
              max={30}
              value={rows}
              onChange={(event) => {
                setRows(Math.min(30, Math.max(2, Number(event.target.value) || 2)));
                setHover(null);
              }}
            />
          </div>
          <div className="field" style={{ flex: 1, marginBottom: 0 }}>
            <label htmlFor="mojian-table-align">对齐方式</label>
            <select
              id="mojian-table-align"
              className="select"
              value={align}
              onChange={(event) => setAlign(event.target.value as 'left' | 'center' | 'right')}
            >
              <option value="left">左对齐</option>
              <option value="center">居中</option>
              <option value="right">右对齐</option>
            </select>
          </div>
        </div>
      </form>
      {error ? <div className="field-error">{error}</div> : null}
      <p className="modal-note">在表格上方悬停并点击即可选择行列，也可以在下方直接输入行列数。插入后可直接在即时渲染模式下编辑单元格。</p>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 插入超链接                                                                  */
/* -------------------------------------------------------------------------- */

export interface LinkModalProps {
  initialText: string;
  onClose: () => void;
  onInsert: (markdown: string) => void | Promise<void>;
}

export function LinkModal({ initialText, onClose, onInsert }: LinkModalProps) {
  const [text, setText] = useState(initialText);
  const [url, setUrl] = useState('https://');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const urlRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const input = urlRef.current;
      if (!input) return;
      input.focus();
      input.select();
    }, 40);
    return () => window.clearTimeout(timer);
  }, []);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (submitting) return;
    const rawUrl = url.trim();
    if (!rawUrl || rawUrl === 'https://' || rawUrl === 'http://') {
      setError('请输入链接地址。');
      return;
    }
    const normalized = normalizeRemoteUrl(rawUrl);
    const label = text.trim() || normalized;
    setSubmitting(true);
    try {
      await onInsert(`[${label.replace(/]/g, '\\]')}](${normalized})`);
      onClose();
    } catch (err) {
      setError(String((err as Error)?.message || err));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="插入超链接"
      icon={<Link2 size={17} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" form="mojian-link-form" className="btn btn-primary" disabled={submitting}>
            {submitting ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />}
            插入链接
          </button>
        </>
      }
    >
      <form id="mojian-link-form" onSubmit={(event) => void submit(event)}>
        <div className="field">
          <label htmlFor="mojian-link-text">显示文字</label>
          <input
            id="mojian-link-text"
            className="input"
            value={text}
            placeholder="链接文字（留空则显示网址）"
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="mojian-link-url">链接地址</label>
          <input
            id="mojian-link-url"
            ref={urlRef}
            className={`input${error ? ' error' : ''}`}
            value={url}
            placeholder="https://example.com"
            spellCheck={false}
            onChange={(event) => {
              setUrl(event.target.value);
              if (error) setError('');
            }}
          />
          {error ? <div className="field-error">{error}</div> : null}
        </div>
      </form>
      <p className="modal-note">选中文字后使用快捷键 {window.desktop?.platform === 'darwin' ? '⌘' : 'Ctrl'} + K，可快速把选中文字变成本地或网络链接。</p>
    </Modal>
  );
}
