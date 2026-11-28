'use client';

import type { NavMenuAdminItem } from '@/lib/nav-api';
import { assertValidHrefClient } from './nav-menu-href';

export interface NavMenuFormValue {
  readonly parentId: string | null;
  readonly label: string;
  readonly href: string;
  readonly isActive: boolean;
}

interface NavMenuFormProps {
  readonly value: NavMenuFormValue;
  readonly onChange: (next: NavMenuFormValue) => void;
  readonly topLevel: readonly NavMenuAdminItem[];
  readonly parentLocked?: boolean;
  readonly disabled?: boolean;
  readonly busy?: boolean;
}

const INPUT_CLASS =
  'w-full border border-outline-variant/40 bg-surface-container-lowest px-3 py-2 font-body text-sm text-on-surface outline-none transition-colors focus:border-ink disabled:opacity-50';

export function NavMenuForm({
  value,
  onChange,
  topLevel,
  parentLocked = false,
  disabled = false,
}: NavMenuFormProps) {
  return (
    <div className="space-y-5">
      <div>
        <label className="mb-1 block font-body text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">
          Parent
        </label>
        <select
          className={INPUT_CLASS + ' appearance-none'}
          value={value.parentId ?? ''}
          disabled={disabled || parentLocked}
          onChange={(e) =>
            onChange({
              ...value,
              parentId: e.target.value === '' ? null : e.target.value,
            })
          }
        >
          <option value="">— Top level —</option>
          {topLevel.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
              {p.deletedAt ? ' (deleted)' : ''}
            </option>
          ))}
        </select>
        {parentLocked && (
          <p className="mt-1 font-body text-[11px] text-[#8a5a00]">
            Cannot move — this item has children. Move or delete children first.
          </p>
        )}
      </div>

      <div>
        <label className="mb-1 block font-body text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">
          Label
        </label>
        <input
          type="text"
          className={INPUT_CLASS}
          value={value.label}
          disabled={disabled}
          maxLength={120}
          onChange={(e) => onChange({ ...value, label: e.target.value })}
        />
      </div>

      <div>
        <label className="mb-1 block font-body text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">
          Href
        </label>
        <input
          type="text"
          className={INPUT_CLASS}
          value={value.href}
          disabled={disabled}
          maxLength={2048}
          placeholder="/shop/women/cargo"
          onChange={(e) => onChange({ ...value, href: e.target.value })}
        />
        <p className="mt-1 font-body text-[11px] text-secondary">
          Relative storefront path, e.g. <code>/shop/women/cargo</code>.
        </p>
        {value.href.length > 0 && (() => {
          const err = assertValidHrefClient(value.href);
          if (!err) return null;
          return (
            <p
              role="alert"
              className="mt-1 font-body text-[11px] text-[#c62828]"
            >
              {err}
            </p>
          );
        })()}
      </div>

      <label className="flex items-center gap-2 font-body text-sm text-on-surface">
        <input
          type="checkbox"
          className="h-4 w-4"
          checked={value.isActive}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, isActive: e.target.checked })}
        />
        Active
      </label>
    </div>
  );
}