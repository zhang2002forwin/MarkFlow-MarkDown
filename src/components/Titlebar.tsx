import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import {
  Check,
  Code2,
  Copy,
  Eye,
  FileText,
  Minus,
  PanelLeft,
  PenLine,
  Plus,
  Search,
  Square,
  X,
} from 'lucide-react';
import type { DocTab, EditorMode } from '../types';
import { LOGO_URL } from '../lib/public';

export interface MenuActionItem {
  type?: 'item';
  label: string;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export interface MenuSeparator {
  type: 'separator';
}

export interface MenuCaption {
  type: 'caption';
  label: string;
}

export type MenuEntry = MenuActionItem | MenuSeparator | MenuCaption;

export interface MenuGroup {
  id: string;
  label: string;
  alignRight?: boolean;
  items: MenuEntry[];
}

export interface TitlebarProps {
  menus: MenuGroup[];
  tabs: DocTab[];
  activeId: string | null;
  isDirty: (tab: DocTab) => boolean;
  mode: EditorMode;
  hasDoc: boolean;
  sidebarOpen: boolean;
  findOpen: boolean;
  maximized: boolean;
  onActivateTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onTabContextMenu: (event: ReactMouseEvent, id: string) => void;
  onNewTab: () => void;
  onSelectMode: (mode: EditorMode) => void;
  onToggleSidebar: () => void;
  onToggleFind: () => void;
}

const MODE_ITEMS: { id: EditorMode; label: string; title: string; icon: ReactNode }[] = [
  { id: 'ir', label: '即时渲染', title: '即时渲染模式（Typora 风格）', icon: <PenLine size={13} /> },
  { id: 'source', label: '源代码', title: 'Markdown 源代码模式（Ctrl + /）', icon: <Code2 size={13} /> },
  { id: 'preview', label: '预览', title: '阅读预览模式', icon: <Eye size={13} /> },
];

export function Titlebar(props: TitlebarProps) {
  const {
    menus,
    tabs,
    activeId,
    isDirty,
    mode,
    hasDoc,
    sidebarOpen,
    findOpen,
    maximized,
    onActivateTab,
    onCloseTab,
    onTabContextMenu,
    onNewTab,
    onSelectMode,
    onToggleSidebar,
    onToggleFind,
  } = props;

  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const menubarRef = useRef<HTMLDivElement | null>(null);
  const tabsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (!menubarRef.current?.contains(event.target as Node)) setOpenMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    const active = tabsRef.current?.querySelector<HTMLElement>('.tab.active');
    active?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activeId, tabs.length]);

  return (
    <header className="titlebar">
      <div className="brand">
        <img className="brand-mark" src={LOGO_URL} alt="" draggable={false} />
        <span className="brand-name">墨笺</span>
      </div>

      <div className="menubar" ref={menubarRef}>
        {menus.map((menu) => (
          <div className="menu-root" key={menu.id}>
            <button
              type="button"
              className={`menu-trigger${openMenu === menu.id ? ' open' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setOpenMenu((prev) => (prev === menu.id ? null : menu.id))}
              onMouseEnter={() => {
                if (openMenu && openMenu !== menu.id) setOpenMenu(menu.id);
              }}
            >
              {menu.label}
            </button>
            {openMenu === menu.id ? (
              <div className={`menu-dropdown${menu.alignRight ? ' align-right' : ''}`} role="menu">
                {menu.items.map((entry, index) => {
                  if (entry.type === 'separator') {
                    return <div className="menu-sep" key={`sep-${index}`} />;
                  }
                  if (entry.type === 'caption') {
                    return (
                      <div className="menu-caption" key={`cap-${index}`}>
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
                        setOpenMenu(null);
                        entry.onClick();
                      }}
                    >
                      <span className="menu-check">{entry.checked ? <Check size={13} strokeWidth={2.6} /> : null}</span>
                      <span className="menu-label">{entry.label}</span>
                      {entry.shortcut ? <span className="menu-shortcut">{entry.shortcut}</span> : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ))}
      </div>

      {tabs.length > 0 ? (
        <div className="tabs-wrap">
          <div className="tabs" ref={tabsRef}>
            {tabs.map((tab) => {
              const active = tab.id === activeId;
              const dirty = isDirty(tab);
              return (
                <div
                  key={tab.id}
                  className={`tab${active ? ' active' : ''}`}
                  title={tab.path || `${tab.name}（尚未保存）`}
                  onClick={() => onActivateTab(tab.id)}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault();
                      onCloseTab(tab.id);
                    }
                  }}
                  onContextMenu={(event) => onTabContextMenu(event, tab.id)}
                >
                  <FileText size={13} className="tab-icon" />
                  <span className="tab-title">{tab.name}</span>
                  {dirty ? <span className="tab-dirty" title="有未保存的更改" /> : null}
                  <button
                    type="button"
                    className="tab-close"
                    title="关闭标签页"
                    aria-label={`关闭 ${tab.name}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      event.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
          </div>
          <button type="button" className="tab-new" title="新建文档（Ctrl + N）" aria-label="新建文档" onClick={onNewTab}>
            <Plus size={15} />
          </button>
        </div>
      ) : (
        <div className="titlebar-title">专注本地写作 · Markdown 编辑器</div>
      )}

      <div className="titlebar-right">
        <button
          type="button"
          className={`icon-btn${sidebarOpen ? ' active' : ''}`}
          title={sidebarOpen ? '隐藏侧边栏' : '显示侧边栏'}
          aria-label="切换侧边栏"
          onMouseDown={(event) => event.preventDefault()}
          onClick={onToggleSidebar}
        >
          <PanelLeft size={16} />
        </button>
        <button
          type="button"
          className={`icon-btn${findOpen ? ' active' : ''}`}
          title="查找与替换（Ctrl + F）"
          aria-label="查找与替换"
          disabled={!hasDoc}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onToggleFind}
        >
          <Search size={16} />
        </button>

        {hasDoc ? (
          <div className="mode-switch" role="tablist" aria-label="编辑模式">
            {MODE_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={mode === item.id}
                aria-label={item.label}
                className={`mode-btn${mode === item.id ? ' active' : ''}`}
                title={item.title}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onSelectMode(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="window-controls">
          <button
            type="button"
            className="window-btn"
            title="最小化"
            aria-label="最小化"
            onClick={() => window.desktop?.minimize()}
          >
            <Minus size={15} />
          </button>
          <button
            type="button"
            className="window-btn"
            title={maximized ? '还原' : '最大化'}
            aria-label={maximized ? '还原' : '最大化'}
            onClick={() => window.desktop?.toggleMaximize()}
          >
            {maximized ? <Copy size={13} style={{ transform: 'scaleX(-1)' } as CSSProperties} /> : <Square size={12} />}
          </button>
          <button
            type="button"
            className="window-btn close"
            title="关闭"
            aria-label="关闭窗口"
            onClick={() => window.desktop?.closeWindow()}
          >
            <X size={16} />
          </button>
        </div>
      </div>
    </header>
  );
}
