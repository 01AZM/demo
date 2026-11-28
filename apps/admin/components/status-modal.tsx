'use client';

import { useEffect, useRef } from 'react';

export interface StatusModalProps {
  readonly open: boolean;
  readonly type: 'success' | 'error' | 'info';
  readonly title: string;
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly onClose: () => void;
  readonly autoCloseMs?: number;
}

export function StatusModal({
  open,
  type,
  title,
  message,
  actionLabel = type === 'success' ? 'Continue' : 'Close',
  onAction,
  onClose,
  autoCloseMs,
}: StatusModalProps) {
  const onCloseRef = useRef(onClose);
  const onActionRef = useRef(onAction);

  useEffect(() => {
    onCloseRef.current = onClose;
    onActionRef.current = onAction;
  }, [onClose, onAction]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        if (onActionRef.current) {
          onActionRef.current();
        } else {
          onCloseRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';

    let timer: NodeJS.Timeout | undefined;
    if (autoCloseMs && autoCloseMs > 0) {
      timer = setTimeout(() => {
        if (onActionRef.current) {
          onActionRef.current();
        } else {
          onCloseRef.current();
        }
      }, autoCloseMs);
    }

    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      if (timer) clearTimeout(timer);
    };
  }, [open, autoCloseMs]);

  if (!open) return null;

  const isSuccess = type === 'success';
  const isError = type === 'error';

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-ink/50 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden
      />

      {/* Modal card */}
      <div
        className="atelier-shadow relative w-full max-w-md overflow-hidden rounded-sm bg-surface-container-lowest border border-outline-variant/20 animate-in fade-in zoom-in-95 duration-200"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="p-6 text-center">
          {/* Status Icon */}
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full">
            {isSuccess && (
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
                <span className="material-symbols-outlined text-3xl font-bold">check_circle</span>
              </div>
            )}
            {isError && (
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/15 text-red-600">
                <span className="material-symbols-outlined text-3xl font-bold">error</span>
              </div>
            )}
            {!isSuccess && !isError && (
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-blue-500/15 text-blue-600">
                <span className="material-symbols-outlined text-3xl font-bold">info</span>
              </div>
            )}
          </div>

          {/* Title */}
          <h3
            className={`font-headline text-lg font-bold uppercase tracking-[0.15em] ${
              isSuccess ? 'text-emerald-700' : isError ? 'text-red-700' : 'text-on-surface'
            }`}
          >
            {title}
          </h3>

          {/* Message */}
          <p className="mt-2.5 font-body text-xs leading-relaxed text-secondary sm:text-sm">
            {message}
          </p>

          {/* Action button */}
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              onClick={() => {
                if (onAction) {
                  onAction();
                } else {
                  onClose();
                }
              }}
              className={`atelier-shadow-sm w-full py-3 text-xs font-bold uppercase tracking-[0.2em] text-white transition-all duration-300 hover:scale-[1.01] ${
                isSuccess
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : isError
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-inverse-surface text-inverse-on-surface hover:opacity-90'
              }`}
            >
              {actionLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
