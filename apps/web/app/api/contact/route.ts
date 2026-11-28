import { NextResponse } from 'next/server';

interface ContactPayload {
  name?: unknown;
  email?: unknown;
  subject?: unknown;
  message?: unknown;
  website?: unknown;
}

const ALLOWED_SUBJECTS = new Set([
  'order',
  'product',
  'return',
  'wholesale',
  'other',
]);

function isNonEmptyString(value: unknown, min = 1, max = Infinity): value is string {
  return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;
}

function isValidEmail(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length > 180) return false;
  // Simple RFC 5322 lite — good enough for form input.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export async function POST(request: Request) {
  let body: ContactPayload;
  try {
    body = (await request.json()) as ContactPayload;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON body' },
      { status: 400 },
    );
  }

  // Honeypot — bots fill every field. Accept silently so they don't retry.
  if (typeof body.website === 'string' && body.website.length > 0) {
    return NextResponse.json({ success: true });
  }

  if (!isNonEmptyString(body.name, 1, 120)) {
    return NextResponse.json(
      { success: false, error: 'Please enter your name.' },
      { status: 400 },
    );
  }
  if (!isValidEmail(body.email)) {
    return NextResponse.json(
      { success: false, error: 'Please enter a valid email address.' },
      { status: 400 },
    );
  }
  if (typeof body.subject !== 'string' || !ALLOWED_SUBJECTS.has(body.subject)) {
    return NextResponse.json(
      { success: false, error: 'Please choose a subject.' },
      { status: 400 },
    );
  }
  if (!isNonEmptyString(body.message, 10, 4000)) {
    return NextResponse.json(
      { success: false, error: 'Message must be between 10 and 4000 characters.' },
      { status: 400 },
    );
  }

  const cleanName = (body.name as string).trim();
  const cleanEmail = (body.email as string).trim();
  const cleanMessage = (body.message as string).trim();

  console.info('[contact:submission]', {
    name: cleanName,
    email: cleanEmail,
    subject: body.subject,
    length: cleanMessage.length,
  });

  const webhookUrl = process.env.CONTACT_WEBHOOK_URL?.trim();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const supportEmail = process.env.CONTACT_TO_EMAIL?.trim() || 'support@denimisia.com';

  if (resendKey) {
    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.CONTACT_FROM_EMAIL?.trim() || 'Denimisia <noreply@denimisia.com>',
          to: [supportEmail],
          reply_to: cleanEmail,
          subject: `[Contact: ${body.subject}] ${cleanName}`,
          text: `Name: ${cleanName}\nEmail: ${cleanEmail}\nSubject: ${body.subject}\n\n${cleanMessage}`,
        }),
      });
      if (!resendRes.ok) {
        return NextResponse.json(
          { success: false, error: 'Failed to deliver your message. Please try again.' },
          { status: 502 },
        );
      }
      return NextResponse.json({ success: true, deliveredVia: 'resend' });
    } catch {
      return NextResponse.json(
        { success: false, error: 'Unable to reach our mail service right now.' },
        { status: 502 },
      );
    }
  }

  if (webhookUrl) {
    try {
      const hookRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'denimisia-contact',
          name: cleanName,
          email: cleanEmail,
          subject: body.subject,
          message: cleanMessage,
          submittedAt: new Date().toISOString(),
        }),
      });
      if (!hookRes.ok) {
        return NextResponse.json(
          { success: false, error: 'Failed to forward your message. Please try again.' },
          { status: 502 },
        );
      }
      return NextResponse.json({ success: true, deliveredVia: 'webhook' });
    } catch {
      return NextResponse.json(
        { success: false, error: 'Unable to forward your message right now.' },
        { status: 502 },
      );
    }
  }

  return NextResponse.json({ success: true, deliveredVia: 'logged' });
}
