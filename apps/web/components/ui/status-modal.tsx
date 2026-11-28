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
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-xs transition-opacity duration-300"
        onClick={onClose}
        aria-hidden
      />

      {/* Modal Card */}
      <div
        className="relative z-10 w-full max-w-sm overflow-hidden border border-border bg-paper p-8 text-center shadow-2xl transition-all duration-300 animate-in fade-in zoom-in-95"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        {/* Status Icon */}
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full">
          {isSuccess && (
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
              <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
          )}
          {isError && (
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/15 text-red-600">
              <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </div>
          )}
          {!isSuccess && !isError && (
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-blue-500/15 text-blue-600">
              <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
          )}
        </div>

        {/* Title */}
        <h3 className="text-base font-bold uppercase tracking-[0.2em] text-ink">
          {title}
        </h3>

        {/* Message */}
        <p className="mt-2.5 text-xs font-light leading-relaxed text-[var(--color-secondary)]">
          {message}
        </p>

        {/* Action Button */}
        <div className="mt-7">
          <button
            type="button"
            onClick={() => {
              if (onAction) {
                onAction();
              } else {
                onClose();
              }
            }}
            className={`w-full py-3.5 text-xs font-semibold uppercase tracking-[0.25em] transition-opacity duration-300 hover:opacity-85 ${
              isSuccess
                ? 'bg-ink text-paper'
                : isError
                ? 'bg-red-600 text-white'
                : 'bg-ink text-paper'
            }`}
          >
            {actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
