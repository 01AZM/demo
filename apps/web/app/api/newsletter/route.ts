import { NextResponse } from 'next/server';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  let body: { email?: unknown; phone?: unknown; mobile?: unknown; name?: unknown; source?: unknown };
  try {
    body = (await request.json()) as { email?: unknown; phone?: unknown; mobile?: unknown; name?: unknown; source?: unknown };
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone =
    typeof body.phone === 'string'
      ? body.phone.trim()
      : typeof body.mobile === 'string'
        ? body.mobile.trim()
        : '';
  const source = typeof body.source === 'string' ? body.source.trim().slice(0, 64) : 'storefront';

  if (!email && !phone) {
    return NextResponse.json(
      { success: false, error: 'Please enter a valid mobile number or email.' },
      { status: 400 },
    );
  }

  if (email && (email.length > 180 || !EMAIL_RE.test(email))) {
    return NextResponse.json(
      { success: false, error: 'Please enter a valid email address.' },
      { status: 400 },
    );
  }

  console.info('[newsletter:subscribe]', { name, email, phone, source });

  const hookUrl = process.env.NEWSLETTER_WEBHOOK_URL?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const audienceId = process.env.RESEND_AUDIENCE_ID?.trim();

  if (resendKey && audienceId) {
    try {
      const res = await fetch(`https://api.resend.com/audiences/${audienceId}/contacts`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, unsubscribed: false }),
      });
      if (res.ok) {
        return NextResponse.json({ success: true, subscribedVia: 'resend' });
      }
    } catch {
      // Fall through cleanly
    }
  }

  if (hookUrl) {
    try {
      await fetch(hookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, source, subscribedAt: new Date().toISOString() }),
      });
    } catch {
      // Best-effort hook
    }
  }

  return NextResponse.json({ success: true });
}
