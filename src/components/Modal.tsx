import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

export interface ModalProps {
  title: ReactNode;
  icon?: ReactNode;
  wide?: boolean;
  medium?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** 当内部输入法组合输入时，Esc 不关闭弹窗 */
  closeOnEsc?: boolean;
}

export function Modal({ title, icon, wide, medium, onClose, children, footer, closeOnEsc = true }: ModalProps) {
  useEffect(() => {
    if (!closeOnEsc) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [closeOnEsc, onClose]);

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`modal${wide ? ' wide' : medium ? ' medium' : ''}`}
        role="dialog"
        aria-modal="true"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title">
            {icon}
            <span>{title}</span>
          </div>
          <button type="button" className="modal-close" onClick={onClose} title="关闭" aria-label="关闭">
            <X size={17} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}
