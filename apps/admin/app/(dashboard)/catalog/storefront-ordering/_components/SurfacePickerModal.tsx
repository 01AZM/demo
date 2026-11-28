'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { Modal } from '@/components/modal';
import { Banner, PrimaryButton, StatusChip } from '@/components/admin-ui';
import { Field, TextInput } from '@/components/form';
import {
  addProduct,
  listEligible,
  type EligibleProduct,
  type StorefrontSurface,
} from '@/lib/storefront-ordering';

interface SurfacePickerModalProps {
  readonly open: boolean;
  readonly surface: StorefrontSurface;
  readonly surfaceLabel: string;
  readonly onClose: () => void;
  readonly onAdded: () => void;
}

/**
 * Picker modal for adding a product to a storefront surface.
 *
 * Eligibility is enforced server-side via the surface-specific predicate
 * (see `listEligible`). Already-on-surface rows render with a disabled
 * "Already added" chip and cannot be re-added.
 */
export function SurfacePickerModal({
  open,
  surface,
  surfaceLabel,
  onClose,
  onAdded,
}: SurfacePickerModalProps) {
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  const [search, setSearch] = useState('');
  const [items, setItems] = useState<readonly EligibleProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);

  const load = useCallback(
    async (query: string) => {
      if (!token) return;
      setLoading(true);
      setError('');
      try {
        const data = await listEligible(surface, { search: query, limit: 50 }, token);
        setItems(data);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load eligible products');
      } finally {
        setLoading(false);
      }
    },
    [surface, token],
  );

  // Re-fetch when the modal opens or the surface changes.
  useEffect(() => {
    if (!open) return;
    setSearch('');
    void load('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, surface]);

  // Debounced search.
  useEffect(() => {
    if (!open) return;
    const handle = window.setTimeout(() => {
      void load(search);
    }, 250);
    return () => window.clearTimeout(handle);
  }, [search, open, load]);

  const handleAdd = async (productId: string) => {
    if (!token) return;
    setAddingId(productId);
    setError('');
    try {
      await addProduct(surface, productId, token);
      onAdded();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to add product');
    } finally {
      setAddingId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Add product to ${surfaceLabel}`}
      description="Search the eligible product pool. Eligibility is surface-specific."
      width="lg"
    >
      {error && <Banner tone="error" message={error} />}

      <Field label="Search" name="storefront-ordering-search">
        <TextInput
          id="storefront-ordering-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or slug…"
          autoFocus
        />
      </Field>

      <div className="mt-4 divide-y divide-outline-variant/10 border border-outline-variant/15">
        {loading ? (
          <div className="px-4 py-6 text-center font-body text-xs uppercase tracking-[0.2em] text-secondary">
            Loading…
          </div>
        ) : items.length === 0 ? (
          <div className="px-4 py-6 text-center font-body text-xs uppercase tracking-[0.2em] text-secondary">
            No eligible products found
          </div>
        ) : (
          items.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-3 px-4 py-3"
            >
              {p.thumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={p.thumbnail}
                  alt=""
                  className="h-10 w-10 flex-none border border-outline-variant/20 object-cover"
                />
              ) : (
                <div className="flex h-10 w-10 flex-none items-center justify-center border border-outline-variant/20 bg-surface-container-low">
                  <span
                    className="material-symbols-outlined text-base text-secondary"
                    aria-hidden
                  >
                    image
                  </span>
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-body text-sm font-semibold text-on-surface">
                  {p.name}
                </p>
                <p className="truncate font-body text-xs text-secondary">{p.slug}</p>
              </div>
              {p.alreadyOnSurface ? (
                <StatusChip label="Already added" tone="neutral" />
              ) : (
                <PrimaryButton
                  icon="add"
                  onClick={() => void handleAdd(p.id)}
                  disabled={addingId !== null}
                >
                  {addingId === p.id ? 'Adding…' : 'Add'}
                </PrimaryButton>
              )}
            </div>
          ))
        )}
      </div>
    </Modal>
  );
}
