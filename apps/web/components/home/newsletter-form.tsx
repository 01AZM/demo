'use client';

import { useState, useCallback } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { trackLead } from '@/lib/meta-pixel';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function NewsletterForm() {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState('');

  const handleSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setErrorMessage(null);

      const trimmed = email.trim().toLowerCase();
      if (!trimmed || !EMAIL_RE.test(trimmed)) {
        setStatus('error');
        setErrorMessage('Please enter a valid email address.');
        return;
      }

      setStatus('loading');

      try {
        const res = await fetch('/api/newsletter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: trimmed, source: 'homepage_newsletter' }),
        });

        const data = (await res.json().catch(() => null)) as { success?: boolean; error?: string } | null;

        if (res.ok && data?.success) {
          setSubmittedEmail(trimmed);
          setStatus('success');
          setEmail('');
          try {
            trackLead({ email: trimmed }, 'homepage_newsletter');
          } catch {
            // Non-critical tracking error
          }
        } else {
          setStatus('error');
          setErrorMessage(data?.error ?? 'Unable to subscribe. Please try again.');
        }
      } catch {
        setStatus('error');
        setErrorMessage('Network error. Please check your connection and try again.');
      }
    },
    [email],
  );

  if (status === 'success') {
    return (
      <div className="flex flex-col items-center justify-center border border-ink/10 bg-paper px-6 py-6 text-center shadow-xs">
        <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-ink text-paper">
          <Check className="h-5 w-5 stroke-[2.5]" />
        </div>
        <p className="text-sm font-bold uppercase tracking-wider text-ink">
          You&apos;re on the list
        </p>
        <p className="mt-1 text-xs text-muted leading-relaxed">
          Welcome to the circle. We&apos;ve added{' '}
          <span className="font-semibold text-ink">{submittedEmail}</span> to our private dispatch.
        </p>
        <button
          type="button"
          onClick={() => {
            setStatus('idle');
            setSubmittedEmail('');
          }}
          className="mt-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted underline underline-offset-4 hover:text-ink transition-colors"
        >
          Subscribe another email
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="w-full space-y-3" noValidate>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
        <div className="relative flex-1">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (status === 'error') {
                setStatus('idle');
                setErrorMessage(null);
              }
            }}
            placeholder="Enter your email address"
            autoComplete="email"
            disabled={status === 'loading'}
            aria-label="Email address"
            className="w-full border border-ink/20 bg-paper px-4 py-3.5 text-sm text-ink placeholder:text-muted/60 focus:border-ink focus:outline-none disabled:opacity-50 transition-colors"
          />
        </div>
        <button
          type="submit"
          disabled={status === 'loading'}
          className="inline-flex items-center justify-center bg-ink px-8 py-3.5 text-xs font-semibold uppercase tracking-[0.25em] text-paper transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-60 shrink-0"
        >
          {status === 'loading' ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Subscribing
            </span>
          ) : (
            'Subscribe'
          )}
        </button>
      </div>

      {status === 'error' && errorMessage && (
        <p className="text-left text-xs font-medium text-red-600 sm:text-center">
          {errorMessage}
        </p>
      )}

      <p className="text-center text-[11px] leading-relaxed text-muted/70">
        By subscribing, you agree to our{' '}
        <a href="/privacy" className="underline underline-offset-2 hover:text-ink">
          Privacy Policy
        </a>
        . Unsubscribe anytime.
      </p>
    </form>
  );
}
