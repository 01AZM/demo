import { NextResponse } from 'next/server';
import { auth, decodeJwt } from '@/lib/auth';
import { getAdminPool } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    let callerId = '';
    let callerEmail = '';
    let callerRole = '';

    try {
      const session = await auth();
      if (session?.user) {
        callerId = session.user.id || '';
        callerEmail = session.user.email || '';
        callerRole = session.user.role || '';
      }
    } catch {}

    if (!callerEmail && !callerId) {
      const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        const payload = decodeJwt(token);
        if (payload) {
          callerId = payload.sub || '';
          callerEmail = payload.email || '';
          callerRole = payload.role || '';
        }
      }
    }

    if (!callerEmail && !callerId) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const pool = getAdminPool();
    const res = await pool.query(
      `SELECT id, email, role, permissions, "isActive"
       FROM "User"
       WHERE ("deletedAt" IS NULL) AND (
         ($1 <> '' AND id = $1) OR
         ($2 <> '' AND LOWER(email) = LOWER($2))
       )
       LIMIT 1`,
      [callerId, callerEmail],
    );

    if (res.rows.length === 0) {
      return NextResponse.json({
        role: callerRole,
        permissions: [],
        isActive: true,
      });
    }

    const user = res.rows[0];
    return NextResponse.json({
      id: user.id,
      email: user.email,
      role: user.role,
      permissions: Array.isArray(user.permissions) ? user.permissions : [],
      isActive: Boolean(user.isActive),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal Server Error';
    return NextResponse.json({ message }, { status: 500 });
  }
}
