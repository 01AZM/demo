import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { auth, decodeJwt } from '@/lib/auth';
import { getAdminPool } from '@/lib/db';

export const dynamic = 'force-dynamic';

async function getCaller(req: Request): Promise<{ id: string; email: string; role: string } | null> {
  try {
    const session = await auth();
    if (session?.user?.role) {
      return {
        id: session.user.id || 'admin',
        email: session.user.email || '',
        role: session.user.role,
      };
    }
  } catch {}

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = decodeJwt(token);
    if (payload?.role && (payload?.sub || payload?.email)) {
      return {
        id: payload.sub || 'admin',
        email: payload.email || '',
        role: payload.role,
      };
    }
  }

  return null;
}

export async function GET(_req: Request) {
  const pool = getAdminPool();
  try {
    const res = await pool.query(`
      SELECT
        id, email, "firstName", "lastName", role, permissions,
        "isActive", "isVerified", "createdAt", "updatedAt"
      FROM "User"
      WHERE role IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPPORT_STAFF')
        AND "deletedAt" IS NULL
      ORDER BY "createdAt" DESC
    `);

    return NextResponse.json(res.rows);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database query failed';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const caller = await getCaller(req);
  if (!caller) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  if (caller.role !== 'SUPER_ADMIN' && caller.role !== 'ADMIN' && caller.role !== 'MANAGER') {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const email = (body.email || '').trim().toLowerCase();
    const firstName = (body.firstName || '').trim();
    const lastName = (body.lastName || '').trim();
    const password = String(body.password || '');
    const requestedRole = String(body.role || 'SUPPORT_STAFF');
    const permissions: string[] = Array.isArray(body.permissions) ? body.permissions : [];

    if (!email || !firstName || !password) {
      return NextResponse.json(
        { message: 'Email, first name, and password are required' },
        { status: 400 },
      );
    }

    if (password.length < 12) {
      return NextResponse.json(
        { message: 'Password must be at least 12 characters' },
        { status: 400 },
      );
    }

    const validRoles = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPPORT_STAFF'];
    if (!validRoles.includes(requestedRole)) {
      return NextResponse.json(
        { message: `Invalid role: ${requestedRole}` },
        { status: 400 },
      );
    }

    // Role hierarchy defense: only SUPER_ADMIN can grant SUPER_ADMIN
    const finalRole = requestedRole === 'SUPER_ADMIN' && caller.role !== 'SUPER_ADMIN'
      ? 'ADMIN'
      : requestedRole;

    const pool = getAdminPool();

    // Check collision with existing active user
    const check = await pool.query(
      'SELECT id, "deletedAt" FROM "User" WHERE email = $1 LIMIT 1',
      [email],
    );

    const hash = await bcrypt.hash(password, 12);
    const userId = 'usr_' + crypto.randomBytes(12).toString('hex');
    const adminId = caller.id || 'admin';

    if (check.rows.length > 0) {
      const existing = check.rows[0];
      if (existing.deletedAt === null) {
        return NextResponse.json(
          { message: 'An account with this email already exists' },
          { status: 409 },
        );
      }
      // Re-activate soft-deleted user
      const update = await pool.query(`
        UPDATE "User" SET
          "firstName" = $2,
          "lastName" = $3,
          "passwordHash" = $4,
          role = $5,
          permissions = $6,
          "isActive" = true,
          "isVerified" = true,
          "deletedAt" = NULL,
          "updatedAt" = NOW()
        WHERE id = $1
        RETURNING id, email, "firstName", "lastName", role, permissions, "isActive", "createdAt"
      `, [existing.id, firstName, lastName, hash, finalRole, permissions]);

      return NextResponse.json(update.rows[0], { status: 201 });
    }

    const insert = await pool.query(`
      INSERT INTO "User" (
        id, email, "firstName", "lastName", "passwordHash", role, permissions,
        "isVerified", "isActive", "claimedAt", "createdBy", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        true, true, NOW(), $8, NOW(), NOW()
      )
      RETURNING id, email, "firstName", "lastName", role, permissions, "isActive", "createdAt"
    `, [userId, email, firstName, lastName, hash, finalRole, permissions, adminId]);

    return NextResponse.json(insert.rows[0], { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to create staff';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const caller = await getCaller(req);
  if (!caller) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const id = String(body.id || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const rawPassword = typeof body.password === 'string' ? body.password.trim() : '';
    if (!id && !email) {
      return NextResponse.json({ message: 'Staff ID or email is required' }, { status: 400 });
    }

    const isAdminOrManager =
      caller.role === 'SUPER_ADMIN' || caller.role === 'ADMIN' || caller.role === 'MANAGER';
    const isSelfTarget =
      (caller.id && id && caller.id === id) ||
      (caller.email && email && caller.email.toLowerCase() === email);

    // CS Member (SUPPORT_STAFF) can only update their own password
    if (!isAdminOrManager) {
      const hasPrivilegedFields =
        body.role !== undefined ||
        body.permissions !== undefined ||
        body.isActive !== undefined;
      if (!isSelfTarget || hasPrivilegedFields || !rawPassword) {
        return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
      }
    }

    if (rawPassword && rawPassword.length < 6) {
      return NextResponse.json(
        { message: 'Password must be at least 6 characters' },
        { status: 400 },
      );
    }

    const pool = getAdminPool();
    const existing = await pool.query(
      `SELECT id, email, role, permissions, "isActive"
       FROM "User"
       WHERE ("deletedAt" IS NULL) AND (
         ($1 <> '' AND id = $1) OR
         ($2 <> '' AND LOWER(email) = LOWER($2))
       )
       LIMIT 1`,
      [id, email],
    );

    if (existing.rows.length === 0) {
      // Auto-provision preset staff member into User table if admin is updating them
      if (isAdminOrManager && email) {
        const defaultPass = rawPassword || 'Denimisia@2026';
        const hash = await bcrypt.hash(defaultPass, 12);
        const newUserId = 'usr_' + crypto.randomBytes(12).toString('hex');
        const firstName = String(body.firstName || email.split('@')[0] || 'Staff').trim();
        const lastName = String(body.lastName || '').trim();
        const role = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPPORT_STAFF'].includes(body.role)
          ? body.role
          : 'SUPPORT_STAFF';
        const permissions = Array.isArray(body.permissions) ? body.permissions : ['orders', 'returns'];
        const isActive = typeof body.isActive === 'boolean' ? body.isActive : true;

        const inserted = await pool.query(
          `INSERT INTO "User" (
             id, email, "firstName", "lastName", "passwordHash", role, permissions,
             "isVerified", "isActive", "claimedAt", "createdBy", "createdAt", "updatedAt"
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, NOW(), $9, NOW(), NOW())
           RETURNING id, email, "firstName", "lastName", role, permissions, "isActive"`,
          [newUserId, email, firstName, lastName, hash, role, permissions, isActive, caller.id || 'admin'],
        );
        return NextResponse.json(inserted.rows[0]);
      }
      return NextResponse.json({ message: 'Staff member not found in database' }, { status: 404 });
    }

    const targetUser = existing.rows[0];
    const targetUserId = targetUser.id;

    const updates: string[] = [];
    const values: any[] = [];
    let idx = 1;

    if (rawPassword) {
      const hash = await bcrypt.hash(rawPassword, 12);
      updates.push(`"passwordHash" = $${idx++}`);
      values.push(hash);
    }

    if (body.role !== undefined && isAdminOrManager) {
      const validRoles = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPPORT_STAFF'];
      if (validRoles.includes(body.role)) {
        if (body.role === 'SUPER_ADMIN' && caller.role !== 'SUPER_ADMIN') {
          return NextResponse.json({ message: 'Only Super Admin can assign Super Admin' }, { status: 403 });
        }
        updates.push(`role = $${idx++}`);
        values.push(body.role);
      }
    }

    if (Array.isArray(body.permissions)) {
      updates.push(`permissions = $${idx++}`);
      values.push(body.permissions);
    }

    if (typeof body.isActive === 'boolean') {
      updates.push(`"isActive" = $${idx++}`);
      values.push(body.isActive);
    }

    if (updates.length === 0) {
      return NextResponse.json({ message: 'No valid fields to update' }, { status: 400 });
    }

    updates.push(`"updatedAt" = NOW()`);
    values.push(targetUserId);

    const query = `
      UPDATE "User"
      SET ${updates.join(', ')}
      WHERE id = $${idx}
      RETURNING id, email, "firstName", "lastName", role, permissions, "isActive"
    `;

    const res = await pool.query(query, values);
    return NextResponse.json(res.rows[0]);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update staff';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const caller = await getCaller(req);
  if (!caller) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  if (caller.role !== 'SUPER_ADMIN' && caller.role !== 'ADMIN') {
    return NextResponse.json(
      { message: 'Only Main Admin or Super Admin can delete staff' },
      { status: 403 },
    );
  }

  try {
    const url = new URL(req.url);
    let targetId = (url.searchParams.get('id') || '').trim();
    let targetEmail = (url.searchParams.get('email') || '').trim().toLowerCase();

    if (!targetId && !targetEmail) {
      const body = await req.json().catch(() => ({}));
      targetId = String(body.id || '').trim();
      targetEmail = String(body.email || '').trim().toLowerCase();
    }

    if (!targetId && !targetEmail) {
      return NextResponse.json({ message: 'Staff ID or email is required' }, { status: 400 });
    }

    const pool = getAdminPool();
    const existing = await pool.query(
      `SELECT id, email, role FROM "User"
       WHERE ("deletedAt" IS NULL) AND (
         ($1 <> '' AND id = $1) OR
         ($2 <> '' AND LOWER(email) = LOWER($2))
       )
       LIMIT 1`,
      [targetId, targetEmail],
    );

    if (existing.rows.length === 0) {
      return NextResponse.json({ success: true, id: targetId });
    }

    const targetUser = existing.rows[0];
    const realTargetId = targetUser.id;

    if (realTargetId === caller.id || (caller.email && targetUser.email.toLowerCase() === caller.email.toLowerCase())) {
      return NextResponse.json(
        { message: 'Cannot delete your own account' },
        { status: 400 },
      );
    }

    if (targetUser.role === 'SUPER_ADMIN' && caller.role !== 'SUPER_ADMIN') {
      return NextResponse.json(
        { message: 'Only Super Admin can delete another Super Admin account' },
        { status: 403 },
      );
    }

    // Try hard delete first; if orders/foreign-keys restrict it, soft-delete with renamed email
    try {
      await pool.query('DELETE FROM "User" WHERE id = $1', [realTargetId]);
    } catch {
      const scrambledEmail = `deleted_${Date.now()}_${targetUser.email}`;
      await pool.query(`
        UPDATE "User" SET
          "deletedAt" = NOW(),
          "isActive" = false,
          email = $2,
          "updatedAt" = NOW()
        WHERE id = $1
      `, [realTargetId, scrambledEmail]);
    }

    return NextResponse.json({ success: true, id: realTargetId });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to delete staff';
    return NextResponse.json({ message }, { status: 500 });
  }
}
