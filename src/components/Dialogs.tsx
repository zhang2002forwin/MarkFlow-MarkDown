import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FilePlus2,
  FolderPlus,
  Info,
  Keyboard,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Modal } from './Modal';
import type { AppInfo } from '../types';
import { LOGO_URL } from '../lib/public';

/* -------------------------------------------------------------------------- */
/* 确认对话框                                                                  */
/* -------------------------------------------------------------------------- */

export interface ConfirmState {
  title: string;
  desc?: string;
  tone?: 'info' | 'warning' | 'danger';
  confirmLabel?: string;
  discardLabel?: string;
  cancelLabel?: string;
  icon?: ReactNode;
  onConfirm: () => void | Promise<void>;
  onDiscard?: () => void | Promise<void>;
  onCancel: () => void | Promise<void>;
  /** 关闭弹窗后追加执行的清理（可选） */
  afterClose?: () => void;
}

export function ConfirmDialog({ state }: { state: ConfirmState }) {
  const tone = state.tone ?? 'warning';
  const icon =
    state.icon ??
    (tone === 'danger' ? <Trash2 size={18} /> : tone === 'warning' ? <AlertTriangle size={18} /> : <Info size={18} />);

  return (
    <Modal
      title="请确认"
      icon={<AlertCircle size={17} />}
      onClose={state.onCancel}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={() => void state.onCancel()}>
            {state.cancelLabel ?? '取消'}
          </button>
          {state.discardLabel ? (
            <button type="button" className="btn btn-secondary" onClick={() => void state.onDiscard?.()}>
              {state.discardLabel}
            </button>
          ) : null}
          <button
            type="button"
            className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => void state.onConfirm()}
          >
            {state.confirmLabel ?? '确定'}
          </button>
        </>
      }
    >
      <div className="confirm-body">
        <div className={`confirm-icon ${tone}`}>{icon}</div>
        <div className="confirm-text">
          <div className="confirm-title">{state.title}</div>
          {state.desc ? <div className="confirm-desc">{state.desc}</div> : null}
        </div>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 输入对话框（新建、重命名）                                                   */
/* -------------------------------------------------------------------------- */

export interface PromptState {
  title: string;
  icon?: ReactNode;
  label?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  hint?: string;
  selectStem?: boolean;
  validate?: (value: string) => string | null;
  /** 返回字符串表示错误信息，返回空值表示成功（由调用方负责关闭弹窗） */
  onSubmit: (value: string) => Promise<string | null | undefined | void> | string | null | undefined | void;
  onCancel: () => void;
}

export function PromptDialog({ state }: { state: PromptState }) {
  const [value, setValue] = useState(state.initialValue ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      const initial = state.initialValue ?? '';
      if (state.selectStem && initial) {
        const dot = initial.lastIndexOf('.');
        if (dot > 0) input.setSelectionRange(0, dot);
        else input.select();
      } else {
        input.select();
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [state.initialValue, state.selectStem]);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    const trimmed = value.trim();
    const localError = trimmed ? state.validate?.(trimmed) ?? null : '名称不能为空';
    if (localError) {
      setError(localError);
      return;
    }
    setBusy(true);
    try {
      const result = await state.onSubmit(trimmed);
      if (typeof result === 'string' && result) {
        setError(result);
      }
    } catch (err) {
      setError(String((err as Error)?.message || err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={state.title}
      icon={state.icon}
      onClose={state.onCancel}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={state.onCancel}>
            取消
          </button>
          <button type="submit" form="mojian-prompt-form" className="btn btn-primary" disabled={busy}>
            {state.confirmLabel ?? '确定'}
          </button>
        </>
      }
    >
      <form id="mojian-prompt-form" onSubmit={(event) => void submit(event)}>
        {state.label ? (
          <div className="field">
            <label htmlFor="mojian-prompt-input">{state.label}</label>
          </div>
        ) : null}
        <div className="field">
          <input
            id="mojian-prompt-input"
            ref={inputRef}
            className={`input${error ? ' error' : ''}`}
            value={value}
            placeholder={state.placeholder}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setValue(event.target.value);
              if (error) setError('');
            }}
          />
          {error ? <div className="field-error">{error}</div> : null}
          {state.hint ? <p className="modal-note">{state.hint}</p> : null}
        </div>
      </form>
    </Modal>
  );
}

export function newFileIcon() {
  return <FilePlus2 size={17} />;
}

export function newFolderIcon() {
  return <FolderPlus size={17} />;
}

export function renameIcon() {
  return <Pencil size={17} />;
}

/* -------------------------------------------------------------------------- */
/* 快捷键                                                                      */
/* -------------------------------------------------------------------------- */

export function ShortcutsDialog({ onClose, isMac }: { onClose: () => void; isMac: boolean }) {
  const mod = isMac ? '⌘' : 'Ctrl';
  const rows: [string, string][] = [
    ['新建文档', `${mod} + N`],
    ['打开文件', `${mod} + O`],
    ['打开文件夹', `${mod} + Shift + O`],
    ['保存', `${mod} + S`],
    ['另存为', `${mod} + Shift + S`],
    ['关闭当前标签页', `${mod} + W`],
    ['查找', `${mod} + F`],
    ['替换', `${mod} + H`],
    ['切换即时渲染 / 源代码', `${mod} + /`],
    ['标题 1 – 6', `${mod} + Alt + 1…6`],
    ['正文段落', `${mod} + Alt + 0`],
    ['加粗 / 斜体', `${mod} + B / ${mod} + I`],
    ['删除线', `${mod} + Shift + X`],
    ['行内代码', `${mod} + G`],
    ['代码块', `${mod} + U`],
    ['超链接', `${mod} + K`],
    ['撤销 / 重做', `${mod} + Z / ${mod} + Y`],
    ['专注模式', 'F8'],
    ['打字机模式', 'F9'],
    ['切换全屏', 'F11'],
    ['放大 / 缩小', `${mod} + = / ${mod} + -`],
    ['重置缩放', `${mod} + 0`],
  ];

  return (
    <Modal
      title="快捷键"
      icon={<Keyboard size={17} />}
      wide
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          <CheckCircle2 size={15} />
          知道了
        </button>
      }
    >
      <div className="shortcut-grid">
        {rows.map(([label, keys]) => (
          <div className="shortcut-row" key={label}>
            <span>{label}</span>
            <kbd>{keys}</kbd>
          </div>
        ))}
      </div>
      <p className="modal-note">
        提示：在即时渲染模式下，加粗、斜体、删除线、标题等快捷键由编辑内核直接处理；在源代码模式下同样可用。
      </p>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 关于                                                                        */
/* -------------------------------------------------------------------------- */

export function AboutDialog({ info, onClose }: { info: AppInfo | null; onClose: () => void }) {
  return (
    <Modal
      title="关于墨笺"
      icon={<Info size={17} />}
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          关闭
        </button>
      }
    >
      <div className="about-box">
        <img className="about-logo" src={LOGO_URL} alt="墨笺 MarkFlow" />
        <h3>墨笺 MarkFlow</h3>
        <div className="about-version">版本 {info?.version ?? '1.0.0'}</div>
        <p>
          一款专注本地写作的 Markdown 桌面编辑器。延续 Typora 的极简体验：即时渲染、源代码、预览三种视图自由切换，支持图片、视频、数学公式、表格、代码块与任务清单。
        </p>
        <p>所有文档都直接读写你电脑上的本地文件，不上传云端、不需要账号，也不依赖网络。</p>
        {info ? (
          <div className="about-meta">
            <span>Electron {info.electron}</span>
            <span>Chromium {info.chrome}</span>
            <span>Node {info.node}</span>
            <span>{info.isPackaged ? '正式版' : '开发版'}</span>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* 通用删除确认                                                                */
/* -------------------------------------------------------------------------- */

export function buildDeleteConfirm(
  name: string,
  isDir: boolean,
  run: () => void | Promise<void>,
  close: () => void,
): ConfirmState {
  return {
    title: `确定要将“${name}”移到回收站吗？`,
    desc: isDir
      ? '该文件夹及其中的所有内容都会被移到系统回收站。'
      : '文件会被移到系统回收站，之后可以从回收站还原。',
    tone: 'danger',
    confirmLabel: '移到回收站',
    icon: <Trash2 size={18} />,
    onConfirm: () => {
      close();
      return run();
    },
    onCancel: close,
  };
}
