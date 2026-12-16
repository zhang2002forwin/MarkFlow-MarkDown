import { useCallback, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import {
  ChevronRight,
  FileImage,
  FilePlus2,
  FileText,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  ListTree,
  MoreHorizontal,
  RefreshCw,
  X,
} from 'lucide-react';
import type { FileEntry, Heading } from '../types';
import { samePath } from '../lib/utils';

export interface SidebarProps {
  folder: { path: string; name: string } | null;
  rootEntries: FileEntry[];
  childrenMap: Record<string, FileEntry[]>;
  expanded: Set<string>;
  loadingDirs: Set<string>;
  activePath: string | null;
  sidebarTab: 'files' | 'outline';
  headings: Heading[];
  activeHeading: number;
  width: number;
  hasDoc: boolean;
  onSelectTab: (tab: 'files' | 'outline') => void;
  onOpenFolder: () => void;
  onRefresh: () => void;
  onCloseFolder: () => void;
  onNewFile: (parentDir: string) => void;
  onNewFolder: (parentDir: string) => void;
  onToggleDir: (dirPath: string) => void;
  onOpenEntry: (entry: FileEntry) => void;
  onEntryContextMenu: (event: ReactMouseEvent, entry: FileEntry) => void;
  onFolderContextMenu: (event: ReactMouseEvent) => void;
  onOutlineClick: (heading: Heading) => void;
  onWidthChange: (width: number) => void;
}

export function Sidebar(props: SidebarProps) {
  const {
    folder,
    rootEntries,
    childrenMap,
    expanded,
    loadingDirs,
    activePath,
    sidebarTab,
    headings,
    activeHeading,
    width,
    hasDoc,
    onSelectTab,
    onOpenFolder,
    onRefresh,
    onCloseFolder,
    onNewFile,
    onNewFolder,
    onToggleDir,
    onOpenEntry,
    onEntryContextMenu,
    onFolderContextMenu,
    onOutlineClick,
    onWidthChange,
  } = props;

  const widthRef = useRef(width);
  widthRef.current = width;

  const startResize = useCallback(
    (event: ReactMouseEvent) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = widthRef.current;
      let latest = startWidth;
      const onMove = (moveEvent: MouseEvent) => {
        latest = Math.min(440, Math.max(196, startWidth + moveEvent.clientX - startX));
        onWidthChange(latest);
      };
      const onUp = () => {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        onWidthChange(latest);
      };
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [onWidthChange],
  );

  const renderEntries = (entries: FileEntry[], depth: number): JSX.Element[] =>
    entries.map((entry) => {
      const isDir = entry.isDir;
      const isExpanded = isDir && expanded.has(entry.path);
      const active = !isDir && samePath(activePath, entry.path);
      const paddingLeft = 8 + depth * 14;
      const Icon = isDir ? (isExpanded ? FolderOpen : Folder) : entry.kind === 'image' ? FileImage : entry.kind === 'video' ? Film : FileText;
      return (
        <div key={entry.path}>
          <div
            className={`tree-row${isDir ? ' is-dir' : ''}${active ? ' active' : ''}`}
            style={{ paddingLeft }}
            role="treeitem"
            aria-expanded={isDir ? isExpanded : undefined}
            tabIndex={0}
            title={entry.path}
            onClick={() => {
              if (isDir) onToggleDir(entry.path);
              else onOpenEntry(entry);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                if (isDir) onToggleDir(entry.path);
                else onOpenEntry(entry);
              }
            }}
            onContextMenu={(event) => onEntryContextMenu(event, entry)}
          >
            {isDir ? (
              <button
                type="button"
                className="tree-caret"
                title={isExpanded ? '折叠' : '展开'}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleDir(entry.path);
                }}
              >
                <ChevronRight
                  size={13}
                  style={{ transform: isExpanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.12s ease' }}
                />
              </button>
            ) : (
              <span className="tree-caret placeholder" />
            )}
            <Icon size={15} className="tree-icon" />
            <span className="tree-name">{entry.name}</span>
            <button
              type="button"
              className="tree-more"
              title="更多操作"
              aria-label="更多操作"
              onClick={(event) => {
                event.stopPropagation();
                onEntryContextMenu(event, entry);
              }}
            >
              <MoreHorizontal size={14} />
            </button>
          </div>
          {isDir && isExpanded ? (
            <div role="group">
              {loadingDirs.has(entry.path) && !childrenMap[entry.path] ? (
                <div className="tree-empty" style={{ padding: '10px 18px' }}>
                  正在读取…
                </div>
              ) : null}
              {childrenMap[entry.path] && childrenMap[entry.path].length > 0
                ? renderEntries(childrenMap[entry.path], depth + 1)
                : null}
            </div>
          ) : null}
        </div>
      );
    });

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="sidebar-tabs">
          <button
            type="button"
            className={`sidebar-tab${sidebarTab === 'files' ? ' active' : ''}`}
            title="文件"
            onClick={() => onSelectTab('files')}
          >
            <Folder size={14} />
            文件
          </button>
          <button
            type="button"
            className={`sidebar-tab${sidebarTab === 'outline' ? ' active' : ''}`}
            title="大纲"
            onClick={() => onSelectTab('outline')}
          >
            <ListTree size={14} />
            大纲
          </button>
        </div>
        <div className="sidebar-actions">
          {sidebarTab === 'files' && folder ? (
            <>
              <button
                type="button"
                className="icon-btn"
                title="新建文件"
                aria-label="新建文件"
                onClick={() => onNewFile(folder.path)}
              >
                <FilePlus2 size={15} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title="新建文件夹"
                aria-label="新建文件夹"
                onClick={() => onNewFolder(folder.path)}
              >
                <FolderPlus size={15} />
              </button>
              <button type="button" className="icon-btn" title="刷新文件列表" aria-label="刷新" onClick={onRefresh}>
                <RefreshCw size={14} />
              </button>
            </>
          ) : null}
        </div>
      </div>

      {sidebarTab === 'files' ? (
        <>
          {folder ? (
            <div
              className="sidebar-context"
              title={folder.path}
              onContextMenu={onFolderContextMenu}
            >
              <FolderOpen size={14} />
              <span className="folder-name">{folder.name}</span>
              <button
                type="button"
                className="icon-btn"
                title="关闭文件夹"
                aria-label="关闭文件夹"
                style={{ width: 22, height: 22 }}
                onClick={onCloseFolder}
              >
                <X size={13} />
              </button>
            </div>
          ) : null}
          <div className="sidebar-body" role="tree" aria-label="文件列表">
            {!folder ? (
              <div className="tree-empty">
                <div className="empty-icon">
                  <FolderOpen size={20} />
                </div>
                <div>尚未打开文件夹</div>
                <div style={{ marginTop: 4 }}>打开一个本地文件夹，在侧边栏浏览和管理其中的 Markdown 文档。</div>
                <button type="button" className="empty-btn" onClick={onOpenFolder}>
                  <FolderOpen size={14} />
                  打开文件夹
                </button>
              </div>
            ) : rootEntries.length === 0 ? (
              <div className="tree-empty">
                <div className="empty-icon">
                  <FileText size={20} />
                </div>
                <div>文件夹中暂无可展示的文档</div>
                <button type="button" className="empty-btn" onClick={() => onNewFile(folder.path)}>
                  <FilePlus2 size={14} />
                  新建 Markdown
                </button>
              </div>
            ) : (
              renderEntries(rootEntries, 0)
            )}
          </div>
        </>
      ) : (
        <div className="sidebar-body" role="navigation" aria-label="文档大纲">
          {!hasDoc || headings.length === 0 ? (
            <div className="outline-empty">
              <div className="empty-icon">
                <ListTree size={20} />
              </div>
              <div>{hasDoc ? '当前文档还没有标题' : '打开文档后，这里会显示标题大纲'}</div>
              {hasDoc ? <div style={{ marginTop: 4 }}>使用 # 或 Ctrl + Alt + 1…6 创建标题。</div> : null}
            </div>
          ) : (
            headings.map((heading) => (
              <button
                key={`${heading.index}-${heading.line}-${heading.text}`}
                type="button"
                className={`outline-row level-${heading.level}${activeHeading === heading.index ? ' active' : ''}`}
                style={{ paddingLeft: 8 + (heading.level - 1) * 14 }}
                title={heading.text}
                onClick={() => onOutlineClick(heading)}
              >
                <span className="outline-dot" />
                <span className="outline-text">{heading.text}</span>
              </button>
            ))
          )}
        </div>
      )}

      <div
        className="sidebar-resizer"
        role="separator"
        aria-orientation="vertical"
        title="拖动调整侧边栏宽度"
        onMouseDown={startResize}
      />
    </aside>
  );
}
