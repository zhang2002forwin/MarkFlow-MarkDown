import {
  ArrowRight,
  Clock,
  FilePlus2,
  FileText,
  FolderOpen,
  HardDrive,
  PenLine,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import type { RecentFile } from '../types';
import { formatRelativeTime } from '../lib/utils';
import { LOGO_URL } from '../lib/public';

export interface WelcomeProps {
  recent: RecentFile[];
  version: string;
  onNew: () => void;
  onOpenFile: () => void;
  onOpenFolder: () => void;
  onOpenRecent: (file: RecentFile) => void;
  onRemoveRecent: (path: string) => void;
  onOpenDemo: () => void;
}

export function Welcome({
  recent,
  version,
  onNew,
  onOpenFile,
  onOpenFolder,
  onOpenRecent,
  onRemoveRecent,
  onOpenDemo,
}: WelcomeProps) {
  const isMac = window.desktop?.platform === 'darwin';
  const mod = isMac ? '⌘' : 'Ctrl';

  return (
    <div className="welcome">
      <div className="welcome-inner">
        <img className="welcome-logo" src={LOGO_URL} alt="墨笺 MarkFlow" draggable={false} />
        <div className="welcome-brand-en">MarkFlow · Local Markdown Studio</div>
        <h1 className="welcome-title">墨笺</h1>
        <p className="welcome-tagline">
          安静、专注的本地 Markdown 写作空间。即时渲染、源代码与阅读预览自由切换，图片、视频和数学公式都能优雅呈现。
        </p>

        <div className="welcome-actions">
          <button type="button" className="welcome-card" onClick={onNew}>
            <span className="card-icon">
              <FilePlus2 size={18} />
            </span>
            <span className="card-title">
              新建文档
              <kbd>{mod} + N</kbd>
            </span>
            <span className="card-desc">从一张空白页开始，创建 Markdown 文档</span>
          </button>
          <button type="button" className="welcome-card" onClick={onOpenFile}>
            <span className="card-icon">
              <FileText size={18} />
            </span>
            <span className="card-title">
              打开文件
              <kbd>{mod} + O</kbd>
            </span>
            <span className="card-desc">打开电脑上的本地 .md 或 .txt 文件</span>
          </button>
          <button type="button" className="welcome-card" onClick={onOpenFolder}>
            <span className="card-icon">
              <FolderOpen size={18} />
            </span>
            <span className="card-title">
              打开文件夹
              <kbd>{mod} + ⇧ + O</kbd>
            </span>
            <span className="card-desc">以文件夹为工作区，在侧边栏管理文档</span>
          </button>
        </div>

        {recent.length > 0 ? (
          <div className="welcome-recent">
            <div className="welcome-recent-head">
              <span>最近打开</span>
              <span>{recent.length} 个文档</span>
            </div>
            {recent.map((file) => (
              <div
                key={file.path}
                className="recent-row"
                role="button"
                tabIndex={0}
                title={file.path}
                onClick={() => onOpenRecent(file)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') onOpenRecent(file);
                }}
              >
                <FileText size={16} className="recent-icon" />
                <span className="recent-main">
                  <span className="recent-name">{file.name}</span>
                  <span className="recent-path">{file.path}</span>
                </span>
                <span className="recent-time">
                  <Clock size={11} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                  {formatRelativeTime(file.time)}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  title="从最近列表中移除"
                  aria-label="从最近列表中移除"
                  style={{ width: 24, height: 24 }}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemoveRecent(file.path);
                  }}
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="welcome-features" style={{ marginTop: 4 }}>
            <span>
              <PenLine size={14} />
              即时渲染
            </span>
            <span>
              <Sparkles size={14} />
              数学公式与代码高亮
            </span>
            <span>
              <HardDrive size={14} />
              本地资源目录
            </span>
            <span>
              <Shield size={14} />
              完全离线使用
            </span>
          </div>
        )}

        <div className="welcome-foot">
          <span>所有文件仅保存在本机 · 不上传、不同步</span>
          <button type="button" className="welcome-demo" onClick={onOpenDemo}>
            打开示例文档
            <ArrowRight size={13} />
          </button>
        </div>
        <div className="welcome-foot" style={{ marginTop: 6 }}>
          <span>版本 {version || '1.0.0'}</span>
        </div>
      </div>
    </div>
  );
}
