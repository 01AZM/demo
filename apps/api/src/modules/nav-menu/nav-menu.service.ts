import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import {
  CreateNavMenuItemDto,
  ReorderNavMenuItemDto,
  UpdateNavMenuItemDto,
} from './nav-menu.dto';
import {
  NavMenuItemResponse,
  NavMenuListResponse,
  NavMenuReorderResponse,
  NavMenuTreeResponse,
} from './nav-menu.types';
import { toNavMenuItemResponse } from './nav-menu.types';

const REORDER_MAX_RETRIES = 3;
// Extra safety margin added on top of (max(position) + scopeSize)
// so the temporary range can never collide with anything, even
// after another concurrent writer changes positions outside this
// scope. The offset itself is computed at transaction start.
const REORDER_TEMP_SAFETY_MARGIN = 10_000;
const UNIQUE_VIOLATION = 'P2002';

interface ReorderScopeResolved {
  parentId: string | null;
}

interface AuthedActor {
  id: string;
}

@Injectable()
export class NavMenuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  // -------------------------------------------------------------- public read

  /**
   * Public storefront tree. Option A:
   *   Only rows where `isActive = true AND deletedAt IS NULL` AND
   *   whose parent is in that same active set are reachable.
   *   Children of an inactive or soft-deleted parent remain stored
   *   and become visible again when the parent is restored /
   *   reactivated.
   */
  async getActiveTree(): Promise<NavMenuTreeResponse> {
    const activeRows = await this.prisma.navMenuItem.findMany({
      where: { isActive: true, deletedAt: null },
      orderBy: [{ parentId: 'asc' }, { position: 'asc' }, { id: 'asc' }],
    });

    const activeIds = new Set(activeRows.map((r) => r.id));
    const reachable = activeRows.filter(
      (r) => r.parentId === null || activeIds.has(r.parentId),
    );
    return { items: reachable.map(toNavMenuItemResponse) };
  }

  // -------------------------------------------------------------- admin list

  async listForAdmin(opts: {
    includeDeleted?: boolean;
  }): Promise<NavMenuListResponse> {
    const rows = await this.prisma.navMenuItem.findMany({
      where: opts.includeDeleted ? {} : { deletedAt: null },
      orderBy: [
        { parentId: 'asc' },
        { position: 'asc' },
        { id: 'asc' },
      ],
    });
    return { items: rows.map(toNavMenuItemResponse) };
  }

  // ------------------------------------------------------------------ create

  async create(
    dto: CreateNavMenuItemDto,
    actor: AuthedActor,
  ): Promise<NavMenuItemResponse> {
    const label = dto.label.trim();
    const parentId = dto.parentId ?? null;
    const href = dto.href;

    if (parentId !== null) {
      await this.assertParentIsTopLevel(parentId);
    }
    await this.assertLabelAvailable(label, parentId);

    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const max = await tx.navMenuItem.aggregate({
          where: { parentId, deletedAt: null },
          _max: { position: true },
        });
        const nextPos = (max._max.position ?? -1) + 1;
        return tx.navMenuItem.create({
          data: {
            parentId,
            label,
            href,
            isActive: dto.isActive ?? true,
            position: nextPos,
          },
        });
      });
    } catch (e) {
      if (this.isPrismaCode(e, UNIQUE_VIOLATION)) {
        throw new ConflictException('duplicate active label in scope');
      }
      throw e;
    }

    void this.audit.log(actor.id, 'nav-menu.create', 'NavMenuItem', created.id, {
      parentId,
      label,
      href,
      isActive: dto.isActive ?? true,
    });

    return toNavMenuItemResponse(created);
  }

  // ------------------------------------------------------------------ update

  async update(
    id: string,
    dto: UpdateNavMenuItemDto,
    actor: AuthedActor,
  ): Promise<NavMenuItemResponse> {
    const current = await this.prisma.navMenuItem.findUnique({ where: { id } });
    if (!current) throw new NotFoundException(`NavMenuItem ${id} not found`);

    // Two-level invariant: a top-level row with children cannot be
    // re-parented. Doing so would create a third hierarchy level.
    if (dto.parentId !== undefined && dto.parentId !== current.parentId) {
      const childCount = await this.prisma.navMenuItem.count({
        where: { parentId: id, deletedAt: null },
      });
      if (childCount > 0) {
        throw new ConflictException(
          'cannot re-parent an item that currently has children; move or delete children first',
        );
      }
    }

    const data: Prisma.NavMenuItemUpdateInput = {};
    if (dto.label !== undefined) data.label = dto.label.trim();
    if (dto.href !== undefined) data.href = dto.href;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.parentId !== undefined) {
      data.parent =
        dto.parentId === null
          ? { disconnect: true }
          : { connect: { id: dto.parentId } };
    }

    if (Object.keys(data).length === 0) {
      throw new ConflictException('no fields to update');
    }

    if (dto.parentId !== null && dto.parentId !== undefined) {
      if (dto.parentId === id) {
        throw new ConflictException('item cannot parent itself');
      }
      await this.assertParentIsTopLevel(dto.parentId);
    }

    const nextLabel =
      dto.label !== undefined ? dto.label.trim() : current.label;
    const nextParentId =
      dto.parentId !== undefined ? dto.parentId : current.parentId;
    if (dto.label !== undefined || dto.parentId !== undefined) {
      await this.assertLabelAvailable(nextLabel, nextParentId, {
        excludeId: id,
      });
    }

    let updated;
    try {
      updated = await this.prisma.navMenuItem.update({ where: { id }, data });
    } catch (e) {
      if (this.isPrismaCode(e, UNIQUE_VIOLATION)) {
        throw new ConflictException('duplicate active label in scope');
      }
      throw e;
    }

    void this.audit.log(actor.id, 'nav-menu.update', 'NavMenuItem', id, {
      changes: Object.keys(data),
    });

    return toNavMenuItemResponse(updated);
  }

  // -------------------------------------------------------------- soft delete

  async softDelete(id: string, actor: AuthedActor): Promise<void> {
    const current = await this.prisma.navMenuItem.findUnique({ where: { id } });
    if (!current) throw new NotFoundException(`NavMenuItem ${id} not found`);
    if (current.deletedAt !== null) {
      throw new ConflictException('item is already soft-deleted');
    }
    // Option A: do not cascade. Children remain stored with
    // deletedAt = NULL and become unreachable via getActiveTree.
    await this.prisma.navMenuItem.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    void this.audit.log(
      actor.id,
      'nav-menu.soft-delete',
      'NavMenuItem',
      id,
      undefined,
    );
  }

  // ----------------------------------------------------------------- restore

  async restore(
    id: string,
    actor: AuthedActor,
  ): Promise<NavMenuItemResponse> {
    const current = await this.prisma.navMenuItem.findUnique({ where: { id } });
    if (!current) throw new NotFoundException(`NavMenuItem ${id} not found`);
    if (current.deletedAt === null) {
      throw new ConflictException('item is not soft-deleted');
    }
    if (current.parentId !== null) {
      const parent = await this.prisma.navMenuItem.findUnique({
        where: { id: current.parentId },
      });
      if (!parent) {
        throw new NotFoundException(`parent ${current.parentId} not found`);
      }
      if (parent.deletedAt !== null) {
        throw new ConflictException(
          'parent is soft-deleted; restore parent first',
        );
      }
    }
    const restored = await this.prisma.navMenuItem.update({
      where: { id },
      data: { deletedAt: null },
    });
    void this.audit.log(actor.id, 'nav-menu.restore', 'NavMenuItem', id, undefined);
    return toNavMenuItemResponse(restored);
  }

  // ------------------------------------------------------------------ reorder
  //
  // Two-pass renumber inside one Serializable transaction:
  //   1. Validate the scope INSIDE the transaction.
  //   2. Pass 1: temporary positions = base + i, where
  //      base = max(position) + scopeSize + 1 + REORDER_TEMP_SAFETY_MARGIN.
  //      `base` is computed at transaction start so it can never
  //      collide with any existing position.
  //   3. Pass 2: final positions = i (contiguous 0..N-1).
  //
  // Whole transaction retried up to REORDER_MAX_RETRIES times on
  // Postgres serialization failure (40001 / P2034) or deadlock
  // (40P01 / P2035).

  async reorder(
    dto: ReorderNavMenuItemDto,
    actor: AuthedActor,
  ): Promise<NavMenuReorderResponse> {
    const scope = this.resolveReorderScope(dto);

    // Defensive uniqueness check. The DTO enforces this via
    // @ArrayUnique (HTTP 400), but re-checking here means a
    // future caller that bypasses the DTO layer still cannot
    // sneak a duplicate into the renumber logic.
    if (new Set(dto.orderedIds).size !== dto.orderedIds.length) {
      throw new ConflictException('orderedIds must not contain duplicates');
    }

    let attempt = 0;
    let lastErr: unknown;
    while (attempt <= REORDER_MAX_RETRIES) {
      try {
        const result = await this.prisma.$transaction(
          async (tx) => {
            const rows = await tx.navMenuItem.findMany({
              where: { parentId: scope.parentId, deletedAt: null },
              select: { id: true, position: true },
              orderBy: [{ position: 'asc' }, { id: 'asc' }],
            });
            if (rows.length !== dto.orderedIds.length) {
              throw new ConflictException(
                `orderedIds length (${dto.orderedIds.length}) does not match scope size (${rows.length})`,
              );
            }
            const existing = new Set(rows.map((r) => r.id));
            for (const id of dto.orderedIds) {
              if (!existing.has(id)) {
                throw new ConflictException(`id ${id} is not in the scope`);
              }
            }

            // Compute base so temp range is provably disjoint from
            // any existing position in this scope.
            const maxPos = rows.reduce(
              (acc, r) => (r.position > acc ? r.position : acc),
              -1,
            );
            const base =
              maxPos + rows.length + 1 + REORDER_TEMP_SAFETY_MARGIN;

            // Pass 1: temporary positions.
            for (let i = 0; i < dto.orderedIds.length; i++) {
              await tx.navMenuItem.update({
                where: { id: dto.orderedIds[i] },
                data: { position: base + i },
              });
            }
            // Pass 2: final positions.
            for (let i = 0; i < dto.orderedIds.length; i++) {
              await tx.navMenuItem.update({
                where: { id: dto.orderedIds[i] },
                data: { position: i },
              });
            }
            return tx.navMenuItem.findMany({
              where: { parentId: scope.parentId, deletedAt: null },
              orderBy: [{ position: 'asc' }, { id: 'asc' }],
            });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );

        void this.audit.log(actor.id, 'nav-menu.reorder', 'NavMenuItem', undefined, {
          parentId: scope.parentId,
          orderedIds: dto.orderedIds,
        });

        return { items: result.map(toNavMenuItemResponse) };
      } catch (e) {
        if (!this.isSerializationFailure(e)) {
          throw e;
        }
        lastErr = e;
        attempt += 1;
        if (attempt > REORDER_MAX_RETRIES) break;
        await this.jitterBackoff(attempt);
      }
    }
    throw new ConflictException(
      'reorder conflict; please retry',
      lastErr instanceof Error ? { cause: lastErr.message } : undefined,
    );
  }

  // ---------------------------------------------------------------- helpers

  /**
   * Strictly resolve an already-validated scope. By the time this
   * is called, the global ValidationPipe has already enforced:
   *   - `scope` is an object with EXACTLY one of { top: "top" }
   *     or { parentId: "<id>" }.
   *   - Any other shape (empty, both, wrong types) returned 400.
   *
   * `ConflictException` here is reserved for genuine runtime
   * conflicts (the parent scope id does not refer to an existing
   * top-level row at write time), not for malformed DTO structure.
   */
  private resolveReorderScope(
    dto: ReorderNavMenuItemDto,
  ): ReorderScopeResolved {
    const scope = dto.scope as Record<string, unknown>;
    const hasTop = scope.top !== undefined;
    const hasParent = scope.parentId !== undefined;

    if (hasTop && !hasParent) {
      return { parentId: null };
    }
    if (!hasTop && hasParent) {
      return { parentId: scope.parentId as string };
    }
    // Should be unreachable because of class-validator + global
    // forbidNonWhitelisted. If reached, surface as 409 to keep the
    // server from crashing on malformed input.
    throw new ConflictException(
      'scope must be exactly { top: "top" } or { parentId: "<id>" }',
    );
  }

  private async assertParentIsTopLevel(parentId: string): Promise<void> {
    const parent = await this.prisma.navMenuItem.findUnique({
      where: { id: parentId },
    });
    if (!parent) throw new NotFoundException(`parent ${parentId} not found`);
    if (parent.deletedAt !== null) {
      throw new ConflictException('parent is soft-deleted');
    }
    if (parent.parentId !== null) {
      throw new ConflictException('parent must be a top-level item');
    }
  }

  private async assertLabelAvailable(
    label: string,
    parentId: string | null,
    opts: { excludeId?: string } = {},
  ): Promise<void> {
    const where: Prisma.NavMenuItemWhereInput = {
      label,
      deletedAt: null,
      ...(parentId === null ? { parentId: null } : { parentId }),
    };
    if (opts.excludeId) where.id = { not: opts.excludeId };
    const conflict = await this.prisma.navMenuItem.findFirst({
      where,
      select: { id: true },
    });
    if (conflict) {
      throw new ConflictException('duplicate active label in scope');
    }
  }

  private isPrismaCode(e: unknown, code: string): boolean {
    return (
      typeof e === 'object' &&
      e !== null &&
      'code' in e &&
      (e as { code: unknown }).code === code
    );
  }

  private isSerializationFailure(e: unknown): boolean {
    if (typeof e !== 'object' || e === null) return false;
    const anyE = e as { code?: string; message?: string };
    // Prisma tags Postgres 40001 as P2034; 40P01 (deadlock) as P2035.
    if (anyE.code === 'P2034' || anyE.code === 'P2035') return true;
    if (
      typeof anyE.message === 'string' &&
      /deadlock detected|serialization failure|could not serialize/i.test(
        anyE.message,
      )
    ) {
      return true;
    }
    return false;
  }

  private async jitterBackoff(attempt: number): Promise<void> {
    const base = 50;
    const cap = 150;
    const delay = base + Math.floor(Math.random() * (cap - base));
    await new Promise((r) => setTimeout(r, delay * attempt));
  }
}
