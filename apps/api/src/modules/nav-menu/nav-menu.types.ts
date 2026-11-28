import type { Prisma } from '@prisma/client';

export type NavMenuItemRow = Prisma.NavMenuItemGetPayload<{}>;

export interface NavMenuItemResponse {
  id: string;
  parentId: string | null;
  label: string;
  href: string;
  position: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface NavMenuTreeResponse {
  items: NavMenuItemResponse[];
}

export interface NavMenuListResponse {
  items: NavMenuItemResponse[];
}

export interface NavMenuReorderResponse {
  items: NavMenuItemResponse[];
}

export function toNavMenuItemResponse(
  row: NavMenuItemRow,
): NavMenuItemResponse {
  return {
    id: row.id,
    parentId: row.parentId,
    label: row.label,
    href: row.href,
    position: row.position,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
  };
}
