import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';

import { useFocusTrap } from '../lib/useFocusTrap';

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

/**
 * Promise-based confirmation dialog. Replaces window.confirm with an
 * accessible, keyboard-trapped dialog that states the consequence.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<(ConfirmOptions & { resolve: (value: boolean) => void }) | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const confirm = useCallback<ConfirmFn>(
    (options) => new Promise<boolean>((resolve) => setRequest({ ...options, resolve })),
    []
  );

  const settle = useCallback(
    (value: boolean) => {
      setRequest((current) => {
        current?.resolve(value);
        return null;
      });
    },
    []
  );

  useFocusTrap(dialogRef, request !== null, () => settle(false));

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center px-4 py-8"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          aria-describedby="confirm-description"
        >
          <div
            className="absolute inset-0 cursor-default bg-surface-space/80"
            aria-hidden="true"
            onClick={() => settle(false)}
          />
          <div ref={dialogRef} className="card relative w-full max-w-md p-5" tabIndex={-1}>
            <div className="flex items-start gap-3">
              <span
                className={
                  request.tone === 'danger'
                    ? 'mt-0.5 rounded-lg border border-critical/30 bg-critical/10 p-2 text-critical'
                    : 'mt-0.5 rounded-lg border border-brand-400/30 bg-brand-400/10 p-2 text-brand-300'
                }
              >
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 id="confirm-title" className="text-base font-semibold text-ink">
                  {request.title}
                </h2>
                <p id="confirm-description" className="mt-1 text-sm text-ink-muted">
                  {request.description}
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" className="btn text-xs" onClick={() => settle(false)}>
                {request.cancelLabel ?? 'Cancel'}
              </button>
              <button
                type="button"
                className={request.tone === 'danger' ? 'btn btn-danger text-xs' : 'btn btn-primary text-xs'}
                onClick={() => settle(true)}
              >
                {request.confirmLabel ?? 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const context = useContext(ConfirmContext);
  if (!context) throw new Error('useConfirm must be used within a ConfirmProvider');
  return context;
}
