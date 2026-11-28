'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { PageShell } from '@/components/page-shell';
import {
  Banner,
  EmptyState,
  PrimaryButton,
  SkeletonList,
  StatusChip,
  SurfaceCard,
  SurfaceHeader,
} from '@/components/admin-ui';
import { SurfacePickerModal } from './_components/SurfacePickerModal';
import { RemoveConfirmModal } from './_components/RemoveConfirmModal';
import {
  listForSurface,
  listSurfaces,
  moveProduct,
  reorderProducts,
  removeProduct,
  DEFAULT_SURFACES,
  type StorefrontOrderingEntry,
  type StorefrontSurface,
  type StorefrontSurfaceInfo,
} from '@/lib/storefront-ordering';

export default function StorefrontOrderingPage() {
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  const [surfaces, setSurfaces] = useState<readonly StorefrontSurfaceInfo[]>(DEFAULT_SURFACES);
  const [surface, setSurface] = useState<StorefrontSurface>('shop');
  const [entries, setEntries] = useState<readonly StorefrontOrderingEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Fetch surfaces from CMS so any added product container section appears as a new tab
  useEffect(() => {
    if (!token) return;
    void listSurfaces(token).then((data) => {
      if (Array.isArray(data) && data.length > 0) {
        setSurfaces(data);
      }
    });
  }, [token]);

  // productId → in-flight move. Both ↑ and ↓ are disabled while pending.
  const [pendingMoves, setPendingMoves] = useState<ReadonlySet<string>>(new Set());
  const [priorityInputs, setPriorityInputs] = useState<Record<string, string>>({});

  const [pickerOpen, setPickerOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<StorefrontOrderingEntry | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const currentSurfaceInfo =
    surfaces.find((s) => s.key === surface) ||
    surfaces[0] ||
    DEFAULT_SURFACES[0];
  const currentSurfaceLabel = currentSurfaceInfo?.label || 'Shop';
  const currentSurfaceDescription =
    currentSurfaceInfo?.description ||
    `Manual ordering for the ${currentSurfaceLabel} surface. Products are displayed in this exact sequence from top to bottom.`;

  const load = useCallback(
    async (s: StorefrontSurface) => {
      if (!token) return;
      setLoading(true);
      setError('');
      try {
        const data = await listForSurface(s, token);
        setEntries(data);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load surface');
      } finally {
        setLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    void load(surface);
  }, [load, surface]);

  const handlePrioritySubmit = async (productId: string, currentPosition: number) => {
    if (!token) return;
    const rawVal = priorityInputs[productId];
    if (rawVal === undefined || rawVal === '') return;
    const targetPos = parseInt(rawVal, 10);
    if (
      isNaN(targetPos) ||
      targetPos < 1 ||
      targetPos > entries.length ||
      targetPos === currentPosition
    ) {
      setPriorityInputs((prev) => {
        const next = { ...prev };
        delete next[productId];
        return next;
      });
      return;
    }

    const currentIndex = entries.findIndex((e) => e.productId === productId);
    if (currentIndex === -1) return;

    const targetIndex = targetPos - 1;
    const nextEntries = [...entries];
    const [moved] = nextEntries.splice(currentIndex, 1);
    if (!moved) return;
    nextEntries.splice(targetIndex, 0, moved);

    setEntries(nextEntries);
    setPriorityInputs({});

    try {
      const nextProductIds = nextEntries.map((e) => e.productId);
      const serverOrdered = await reorderProducts(surface, nextProductIds, token);
      if (Array.isArray(serverOrdered) && serverOrdered.length > 0) {
        setEntries(serverOrdered);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reorder failed');
      await load(surface);
    }
  };

  const handleMove = async (productId: string, direction: 'up' | 'down') => {
    if (!token) return;
    if (pendingMoves.has(productId)) return;

    setPendingMoves((prev) => {
      const next = new Set(prev);
      next.add(productId);
      return next;
    });
    setError('');
    try {
      const next = await moveProduct(surface, productId, direction, token);
      // Server response is authoritative: replace with the returned order.
      setEntries(next);
    } catch (e) {
      // On error, re-fetch authoritative state and surface the API message.
      const message = e instanceof Error ? e.message : 'Move failed';
      setError(message);
      await load(surface);
    } finally {
      setPendingMoves((prev) => {
        const next = new Set(prev);
        next.delete(productId);
        return next;
      });
    }
  };

  const handleConfirmRemove = async () => {
    if (!token || !removeTarget) return;
    setRemovingId(removeTarget.productId);
    try {
      await removeProduct(surface, removeTarget.productId, token);
      setRemoveTarget(null);
      await load(surface);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Remove failed');
      setRemoveTarget(null);
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <PageShell
      title="Storefront Ordering"
      description="Manual ordering for storefront surfaces."
      breadcrumbs={[{ label: 'Catalog' }, { label: 'Storefront Ordering' }]}
      actions={
        surface !== 'shop' ? (
          <PrimaryButton icon="add" onClick={() => setPickerOpen(true)}>
            Add product
          </PrimaryButton>
        ) : null
      }
    >
      {error && <Banner tone="error" message={error} />}

      <div className="mb-6 flex flex-wrap gap-2">
        {surfaces.map((s) => {
          const active = s.key === surface;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setSurface(s.key)}
              className={
                'border px-4 py-2 font-body text-[10px] font-bold uppercase tracking-[0.2em] transition-colors duration-300 ease-editorial ' +
                (active
                  ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-ink'
                  : 'border-outline-variant/40 bg-surface-container-low text-secondary hover:text-on-surface')
              }
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <SurfaceCard>
        <SurfaceHeader>
          {currentSurfaceLabel} · {currentSurfaceDescription}
        </SurfaceHeader>

        {loading ? (
          <SkeletonList rowHeight={72} />
        ) : entries.length === 0 ? (
          <EmptyState
            icon="format_list_numbered"
            label="No products on this surface"
            description="Add a product to begin manual ordering. The storefront will follow the manual order once at least one product is placed."
            action={
              surface !== 'shop' ? (
                <PrimaryButton icon="add" onClick={() => setPickerOpen(true)}>
                  Add product
                </PrimaryButton>
              ) : null
            }
          />
        ) : (
          <div className="divide-y divide-outline-variant/10">
            {entries.map((entry, index) => {
              const isFirst = index === 0;
              const isLast = index === entries.length - 1;
              const pending = pendingMoves.has(entry.productId);
              const removing = removingId === entry.productId;
              const isFirstIneligible =
                !entry.currentlyEligible &&
                (index === 0 || Boolean(entries[index - 1]?.currentlyEligible));

              return (
                <div key={entry.productId}>
                  {isFirstIneligible && (
                    <div className="border-y border-amber-500/20 bg-amber-500/10 px-4 py-2 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                      Currently Ineligible Products (Placed at end of sequence)
                    </div>
                  )}
                  <div
                    className="flex items-center gap-3 px-4 py-3"
                    style={{ opacity: removing ? 0.5 : 1 }}
                  >
                    <div className="flex flex-none items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={entries.length}
                        value={priorityInputs[entry.productId] ?? index + 1}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPriorityInputs((prev) => ({
                            ...prev,
                            [entry.productId]: val,
                          }));
                        }}
                        onBlur={() =>
                          void handlePrioritySubmit(entry.productId, index + 1)
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            (e.target as HTMLInputElement).blur();
                          }
                        }}
                        className="h-8 w-12 border border-outline-variant/40 bg-surface-container-lowest px-1 text-center font-mono text-xs font-bold text-on-surface focus:border-primary focus:outline-none"
                        title="Type sequence number (e.g. 1 for top) and press Enter"
                      />
                    </div>

                  {entry.product.thumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={entry.product.thumbnail}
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
                      {entry.product.name}
                    </p>
                    <p className="truncate font-body text-xs text-secondary">
                      {entry.product.slug}
                    </p>
                  </div>

                  {!entry.currentlyEligible && (
                    <StatusChip label="Currently ineligible" tone="warning" />
                  )}

                  {pending && (
                    <span
                      className="material-symbols-outlined animate-spin text-base text-secondary"
                      aria-hidden
                    >
                      progress_activity
                    </span>
                  )}

                  <button
                    type="button"
                    aria-label="Move up"
                    title="Move up"
                    disabled={isFirst || pending}
                    onClick={() => void handleMove(entry.productId, 'up')}
                    className="flex h-8 w-8 items-center justify-center text-secondary transition-colors duration-300 ease-editorial hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <span className="material-symbols-outlined text-base" aria-hidden>
                      arrow_upward
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
                    title="Move down"
                    disabled={isLast || pending}
                    onClick={() => void handleMove(entry.productId, 'down')}
                    className="flex h-8 w-8 items-center justify-center text-secondary transition-colors duration-300 ease-editorial hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <span className="material-symbols-outlined text-base" aria-hidden>
                      arrow_downward
                    </span>
                  </button>
                  {surface !== 'shop' && (
                    <button
                      type="button"
                      aria-label="Remove"
                      title="Remove"
                      onClick={() => setRemoveTarget(entry)}
                      className="flex h-8 w-8 items-center justify-center text-secondary transition-colors duration-300 ease-editorial hover:text-primary"
                    >
                      <span className="material-symbols-outlined text-base" aria-hidden>
                        delete
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        )}
      </SurfaceCard>

      <SurfacePickerModal
        open={pickerOpen}
        surface={surface}
        surfaceLabel={currentSurfaceLabel}
        onClose={() => setPickerOpen(false)}
        onAdded={() => void load(surface)}
      />

      <RemoveConfirmModal
        open={removeTarget !== null}
        productName={removeTarget?.product.name ?? ''}
        pending={removingId !== null}
        onCancel={() => {
          if (removingId === null) setRemoveTarget(null);
        }}
        onConfirm={() => void handleConfirmRemove()}
      />
    </PageShell>
  );
}
