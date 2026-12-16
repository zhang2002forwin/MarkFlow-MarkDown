import { Eye, Focus, Gauge, Palette, Type, ZoomIn } from 'lucide-react';
import type { CursorInfo, DocTab, EditorMode, ThemeId } from '../types';
import { formatNumber, THEMES } from '../lib/utils';

export interface StatusBarProps {
  doc: DocTab | null;
  dirty: boolean;
  cursor: CursorInfo;
  words: { words: number; chars: number; minutes: number };
  mode: EditorMode;
  theme: ThemeId;
  zoom: number;
  focusMode: boolean;
  typewriterMode: boolean;
  folderName: string | null;
  onCycleTheme: () => void;
  onResetZoom: () => void;
}

const MODE_LABEL: Record<EditorMode, string> = {
  ir: '即时渲染',
  source: '源代码',
  preview: '预览',
};

export function StatusBar(props: StatusBarProps) {
  const {
    doc,
    dirty,
    cursor,
    words,
    mode,
    theme,
    zoom,
    focusMode,
    typewriterMode,
    folderName,
    onCycleTheme,
    onResetZoom,
  } = props;

  const themeName = THEMES.find((item) => item.id === theme)?.name ?? 'Github';

  return (
    <footer className="statusbar">
      <div className="status-left">
        {doc ? (
          <>
            <span className="status-item" title={doc.path || '尚未保存到本地磁盘'}>
              <span className={`status-dot${dirty ? ' dirty' : ''}`} />
              {doc.path ? (dirty ? '有未保存的更改' : '已保存到本地') : '尚未保存到本地'}
            </span>
            {folderName ? (
              <span className="status-item status-extra" title={`当前工作区：${folderName}`}>
                {folderName}
              </span>
            ) : null}
            <span className="status-sep" />
            <span className="status-item" title="字数按中文单字与英文单词统计">
              {formatNumber(words.words)} 字
            </span>
            <span className="status-item" title="预计阅读时长">
              {words.minutes > 0 ? `约 ${words.minutes} 分钟` : '—'}
            </span>
            <span className="status-item status-extra">{formatNumber(words.chars)} 字符</span>
          </>
        ) : (
          <span className="status-item">
            <span className="status-dot" />
            就绪 · 本地模式
          </span>
        )}
      </div>

      <div className="status-right">
        {doc && mode === 'source' ? (
          <span className="status-item">
            行 {cursor.line}，列 {cursor.col}
          </span>
        ) : null}
        {doc ? (
          <span className="status-item" title="当前视图模式">
            {mode === 'preview' ? <Eye size={12} /> : <Type size={12} />}
            {MODE_LABEL[mode]}
          </span>
        ) : null}
        {focusMode ? (
          <span className="status-item status-extra" title="专注模式已开启（F8）">
            <Focus size={12} />
            专注
          </span>
        ) : null}
        {typewriterMode ? (
          <span className="status-item status-extra" title="打字机模式已开启（F9）">
            <Gauge size={12} />
            打字机
          </span>
        ) : null}
        <button
          type="button"
          className="status-item clickable"
          title="点击切换主题"
          onClick={onCycleTheme}
          style={{ background: 'transparent' }}
        >
          <Palette size={12} />
          {themeName}
        </button>
        <button
          type="button"
          className="status-item clickable"
          title="点击重置缩放（Ctrl + 0）"
          onClick={onResetZoom}
          style={{ background: 'transparent' }}
        >
          <ZoomIn size={12} />
          {Math.round(zoom * 100)}%
        </button>
        <span className="status-brand">墨笺 MarkFlow</span>
      </div>
    </footer>
  );
}
