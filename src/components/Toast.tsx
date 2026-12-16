import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export interface ToastItem {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
}

export function ToastStack({ toasts }: { toasts: ToastItem[] }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div className={`toast${toast.kind === 'error' ? ' error' : toast.kind === 'success' ? ' success' : ''}`} key={toast.id}>
          {toast.kind === 'success' ? <CheckCircle2 size={15} /> : toast.kind === 'error' ? <AlertCircle size={15} /> : <Info size={15} />}
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
