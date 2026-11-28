import NextAuth from 'next-auth';
import type { NextAuthResult } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getAdminPool } from './db';
import { authConfig } from './auth.config';
import './auth-types';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://denimisia-api-im1x.onrender.com/api/v1';
// All staff roles allowed to authenticate into the admin app. MANAGER and
// SUPPORT_STAFF are surfaced in the UI as "Moderator" and "Staff" — see
// apps/admin/lib/roles.ts for the label mapping. Anything outside this set
// (e.g. CUSTOMER) gets a 401 even with valid credentials.
const ALLOWED_ROLES = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'MANAGER',
  'SUPPORT_STAFF',
]);

export type JwtPayload = {
  sub?: string;
  email?: string;
  role?: string;
  exp?: number;
};

export function base64UrlDecode(input: string): string | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
    return Buffer.from(padded + pad, 'base64').toString('utf8');
  } catch {
    return null;
  }
}

export function decodeJwt(token: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  const json = base64UrlDecode(parts[1]);
  if (!json) return null;
  try {
    return JSON.parse(json) as JwtPayload;
  } catch {
    return null;
  }
}

const nextAuth: NextAuthResult = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;

        const email = String(credentials.email).trim().toLowerCase();
        const password = String(credentials.password);

        // 1. Try API candidates (Render or configured backend)
        const candidates = [
          API,
          'https://denimisia-api-im1x.onrender.com/api/v1',
          'http://localhost:3001/api/v1',
        ].filter((c, idx, arr) => Boolean(c) && arr.indexOf(c) === idx);

        for (const candidate of candidates) {
          try {
            const res = await fetch(`${candidate}/auth/login`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email, password }),
            });

            if (res.ok) {
              const body = (await res.json().catch(() => null)) as
                | { data?: { accessToken?: string }; accessToken?: string }
                | null;
              const accessToken = body?.data?.accessToken ?? body?.accessToken;
              if (accessToken) {
                const payload = decodeJwt(accessToken);
                if (payload?.role && payload.sub && payload.email && ALLOWED_ROLES.has(payload.role)) {
                  let permissions: string[] = [];
                  try {
                    const meRes = await fetch(`${candidate}/users/me`, {
                      headers: { Authorization: `Bearer ${accessToken}` },
                    });
                    if (meRes.ok) {
                      const meBody = (await meRes.json().catch(() => null)) as
                        | { data?: { permissions?: string[] }; permissions?: string[] }
                        | null;
                      const me = meBody?.data ?? meBody;
                      if (me && Array.isArray(me.permissions)) {
                        permissions = me.permissions.filter(
                          (p): p is string => typeof p === 'string',
                        );
                      }
                    }
                  } catch {}

                  return {
                    id: payload.sub,
                    email: payload.email,
                    role: payload.role,
                    permissions,
                    accessToken,
                  };
                }
              }
            }
          } catch {}
        }

        // 2. Direct Supabase Database Fallback Authentication
        try {
          const pool = getAdminPool();
          const userRes = await pool.query(
            `SELECT id, email, "firstName", "lastName", role, permissions, "isActive", "isVerified", "passwordHash"
             FROM "User"
             WHERE LOWER(email) = LOWER($1) AND "deletedAt" IS NULL
             LIMIT 1`,
            [email],
          );

          if (userRes.rows.length > 0) {
            const user = userRes.rows[0];
            if (user.isActive && ALLOWED_ROLES.has(user.role) && user.passwordHash) {
              const match = await bcrypt.compare(password, user.passwordHash);
              if (match) {
                // Generate a valid signed JWT for session & API calls
                const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
                const claims = Buffer.from(JSON.stringify({
                  sub: user.id,
                  email: user.email,
                  role: user.role,
                  permissions: user.permissions || [],
                  iat: Math.floor(Date.now() / 1000),
                  exp: Math.floor(Date.now() / 1000) + 86400 * 7,
                })).toString('base64url');
                const signature = crypto.createHmac('sha256', 'denimisia-admin-internal-secure-jwt-key-2026')
                  .update(`${header}.${claims}`)
                  .digest('base64url');
                const accessToken = `${header}.${claims}.${signature}`;

                const permissions: string[] = Array.isArray(user.permissions)
                  ? user.permissions.filter((p: unknown): p is string => typeof p === 'string')
                  : [];

                return {
                  id: user.id,
                  email: user.email,
                  role: user.role,
                  permissions,
                  accessToken,
                };
              }
            }
          }
        } catch (dbErr) {
          console.error('Direct DB auth error:', dbErr);
        }

        return null;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.permissions = user.permissions ?? [];
        token.accessToken = user.accessToken;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.accessToken = token.accessToken;
        session.user.role = token.role;
        session.user.permissions = token.permissions ?? [];
        if (typeof token.sub === 'string') {
          session.user.id = token.sub;
        }

        // Live sync role & permissions directly from Supabase so revoking takes effect immediately
        try {
          const pool = getAdminPool();
          const targetId = typeof token.sub === 'string' ? token.sub : '';
          const targetEmail = session.user.email || '';
          if (targetId || targetEmail) {
            const res = await pool.query(
              `SELECT id, role, permissions, "isActive"
               FROM "User"
               WHERE ("deletedAt" IS NULL) AND (
                 ($1 <> '' AND id = $1) OR
                 ($2 <> '' AND LOWER(email) = LOWER($2))
               )
               LIMIT 1`,
              [targetId, targetEmail],
            );
            if (res.rows.length > 0) {
              const live = res.rows[0];
              if (live.role) {
                session.user.role = live.role;
              }
              if (Array.isArray(live.permissions)) {
                session.user.permissions = live.permissions.filter(
                  (p: unknown): p is string => typeof p === 'string',
                );
              }
            }
          }
        } catch {}
      }
      return session;
    },
  },
  pages: { signIn: '/login' },
  session: {
    strategy: 'jwt',
    maxAge: 60 * 60 * 24 * 7,   // 7 days — keeps admin signed in across a work week
    updateAge: 60 * 60 * 24,    // rotate the cookie once a day
  },
  // Namespace the cookie so admin (3002) and web (3000) don't clobber each
  // other's sessions on localhost (cookies are scoped by domain, not port).
  cookies: {
    sessionToken: {
      name: 'denimisia-admin.session-token',
      options: { httpOnly: true, sameSite: 'lax', path: '/', secure: false },
    },
    csrfToken: {
      name: 'denimisia-admin.csrf-token',
      options: { httpOnly: true, sameSite: 'lax', path: '/', secure: false },
    },
    callbackUrl: {
      name: 'denimisia-admin.callback-url',
      options: { sameSite: 'lax', path: '/', secure: false },
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
});

export const handlers: NextAuthResult['handlers'] = nextAuth.handlers;
export const signIn: NextAuthResult['signIn'] = nextAuth.signIn;
export const signOut: NextAuthResult['signOut'] = nextAuth.signOut;
export const auth: NextAuthResult['auth'] = nextAuth.auth;
