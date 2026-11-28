'use client';

import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { X } from 'lucide-react';
import {
  SilhouetteCanvas,
  defaultPlaceholderFit,
  type FitLandmarks,
  type SilhouetteData,
} from '@repo/fit-engine';
import {
  getProductSizeChart,
  getSilhouettes,
  type SizeChartRow,
} from '@/lib/api';
import { cn, sortApparelSizes } from '@/lib/utils';
import { useChatStore } from '@/components/chat/use-chat-store';

export interface ColorSwatchItem {
  name: string;
  image: string;
  hex?: string | null;
}

interface SizeAndFitModalProps {
  productId: string;
  productName: string;
  productType: 'PANTS' | 'SHIRTS' | 'JACKETS' | null;
  fitLandmarks: FitLandmarks | null;
  open: boolean;
  onClose: () => void;
  productImage?: string | null;
  selectedColor?: string | null;
  colorSwatches?: ColorSwatchItem[] | null;
}

function genId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `m-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function SizeAndFitModal({
  productId,
  productName,
  productType,
  fitLandmarks,
  open,
  onClose,
  productImage,
  selectedColor,
  colorSwatches,
}: SizeAndFitModalProps) {
  const [rows, setRows] = useState<SizeChartRow[]>([]);
  const [silhouettes, setSilhouettes] = useState<SilhouetteData[]>([]);
  const [chosenGender, setChosenGender] = useState<'MALE' | 'FEMALE'>(
    fitLandmarks?.silhouetteGender === 'MALE' ? 'MALE' : 'FEMALE',
  );
  const [unit, setUnit] = useState<'in' | 'cm'>('in');
  const [loading, setLoading] = useState(true);
  const [currentColor, setCurrentColor] = useState<string>(selectedColor || '');
  const [currentImage, setCurrentImage] = useState<string>(productImage || '');
  const [activeView, setActiveView] = useState<'photo' | 'silhouette'>('photo');
  const setChatOpen = useChatStore((s) => s.setOpen);
  const pushMessage = useChatStore((s) => s.pushMessage);

  useEffect(() => {
    if (selectedColor) setCurrentColor(selectedColor);
    if (productImage) {
      setCurrentImage(productImage);
    } else if (colorSwatches && colorSwatches.length > 0) {
      const match = colorSwatches.find(
        (s) => s.name.toLowerCase().trim() === (selectedColor || '').toLowerCase().trim(),
      );
      setCurrentImage(match?.image || colorSwatches[0]?.image || '');
    }
  }, [selectedColor, productImage, colorSwatches, open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([getProductSizeChart(productId), getSilhouettes()])
      .then(([sc, sils]) => {
        if (cancelled) return;
        setRows(sc.rows);
        setSilhouettes(sils);
      })
      .catch(() => {
        if (cancelled) return;
        setRows([]);
        setSilhouettes([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, productId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  const showGenderToggle = fitLandmarks?.silhouetteGender === 'BOTH';
  const silhouette = silhouettes.find((s) => s.gender === chosenGender);

  const effectiveFit: FitLandmarks | null = useMemo(() => {
    if (fitLandmarks) return fitLandmarks;
    return defaultPlaceholderFit(productType, chosenGender);
  }, [fitLandmarks, productType, chosenGender]);

  const sizes = useMemo(
    () => sortApparelSizes(rows.map((r) => r.sizeKey)),
    [rows],
  );
  // Preserve every dimension stored in ProductSizeChart, ordering standard pants
  // measurements first when applicable so no admin-defined dimension gets dropped.
  const dimensions = useMemo(() => {
    const allDims = Array.from(new Set(rows.map((r) => r.dimension.toLowerCase())));
    if (productType === 'PANTS') {
      const priority = ['waist', 'front rise', 'back rise', 'hip', 'thigh', 'inseam', 'leg opening', 'length'];
      const known = priority.filter((d) => allDims.includes(d));
      const extra = allDims.filter((d) => !priority.includes(d));
      return [...known, ...extra];
    }
    return allDims;
  }, [rows, productType]);
  const display = (v: number | undefined | null) =>
    v == null ? '-' : unit === 'cm' ? (v * 2.54).toFixed(1) : v.toFixed(1);

  function helpMePick() {
    setChatOpen(true);
    pushMessage({
      id: genId(),
      role: 'user',
      text: 'Help me find my size',
      ts: Date.now(),
    });
    onClose();
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="size-fit-title"
      className="pointer-events-auto fixed inset-0 z-[150] flex items-end justify-center bg-ink/60 backdrop-blur-sm p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg bg-paper shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-border px-5 py-4">
          <h3
            id="size-fit-title"
            className="text-xs font-semibold uppercase tracking-[0.2em] text-ink"
          >
            Size &amp; Fit
          </h3>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setUnit(unit === 'in' ? 'cm' : 'in')}
              className="text-xs font-medium uppercase tracking-[0.15em] text-muted underline-offset-2 hover:underline"
              aria-label={`Switch to ${unit === 'in' ? 'centimetres' : 'inches'}`}
            >
              {unit === 'in' ? 'Show cm' : 'Show in'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-full p-1 text-ink/60 hover:bg-ink/5 hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-[280px_1fr] flex-1 overflow-hidden">
          <aside className="bg-muted-bg/30 border-r border-border p-5 flex flex-col items-center justify-between gap-3 overflow-y-auto">
            {silhouette && (
              <div className="inline-flex bg-paper border border-border rounded-full p-0.5 text-[9px] uppercase tracking-wider font-semibold shadow-xs">
                <button
                  type="button"
                  onClick={() => setActiveView('photo')}
                  className={cn(
                    'px-2.5 py-0.5 rounded-full transition-colors',
                    activeView === 'photo' ? 'bg-ink text-paper' : 'text-muted hover:text-ink',
                  )}
                >
                  Photo
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView('silhouette')}
                  className={cn(
                    'px-2.5 py-0.5 rounded-full transition-colors',
                    activeView === 'silhouette' ? 'bg-ink text-paper' : 'text-muted hover:text-ink',
                  )}
                >
                  Silhouette
                </button>
              </div>
            )}

            {showGenderToggle && activeView === 'silhouette' && (
              <div className="inline-flex bg-paper border border-border rounded-full p-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => setChosenGender('FEMALE')}
                  className={cn(
                    'px-3 py-1 rounded-full',
                    chosenGender === 'FEMALE' && 'bg-ink text-paper',
                  )}
                >
                  Women
                </button>
                <button
                  type="button"
                  onClick={() => setChosenGender('MALE')}
                  className={cn(
                    'px-3 py-1 rounded-full',
                    chosenGender === 'MALE' && 'bg-ink text-paper',
                  )}
                >
                  Men
                </button>
              </div>
            )}

            {activeView === 'silhouette' && silhouette ? (
              <div className="flex items-center justify-center py-2">
                <SilhouetteCanvas
                  silhouette={silhouette}
                  fit={effectiveFit}
                  editable={false}
                />
              </div>
            ) : (
              <div className="relative aspect-[3/4] w-full max-w-[210px] overflow-hidden rounded-md bg-[var(--color-surface-low,#f4f4f4)] border border-border/80 shadow-sm flex items-center justify-center">
                {currentImage ? (
                  <Image
                    src={currentImage}
                    alt={currentColor ? `${productName} — ${currentColor}` : productName}
                    fill
                    priority
                    className="object-cover"
                    sizes="(max-width: 640px) 180px, 210px"
                  />
                ) : silhouette ? (
                  <SilhouetteCanvas
                    silhouette={silhouette}
                    fit={effectiveFit}
                    editable={false}
                  />
                ) : loading ? (
                  <p className="text-xs text-muted">Loading preview…</p>
                ) : (
                  <p className="text-xs text-muted">No photo available</p>
                )}
              </div>
            )}

            <div className="text-center w-full px-1 flex flex-col items-center gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-[0.1em] text-ink line-clamp-2">
                {productName}
              </p>
              {currentColor && (
                <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-secondary">
                  Color: <span className="font-semibold text-ink">{currentColor}</span>
                </p>
              )}

              {colorSwatches && colorSwatches.length > 1 && (
                <div className="flex flex-wrap justify-center items-center gap-1.5 pt-1">
                  {colorSwatches.map((swatch) => {
                    const isSelected =
                      currentColor.toLowerCase().trim() === swatch.name.toLowerCase().trim();
                    return (
                      <button
                        key={swatch.name}
                        type="button"
                        onClick={() => {
                          setCurrentColor(swatch.name);
                          if (swatch.image) setCurrentImage(swatch.image);
                        }}
                        title={swatch.name}
                        aria-label={`Select ${swatch.name}`}
                        className={cn(
                          'group relative h-6 w-6 rounded-full border transition-all duration-200',
                          isSelected
                            ? 'border-ink scale-110 shadow-sm ring-2 ring-ink ring-offset-1 ring-offset-paper'
                            : 'border-border/80 hover:scale-105 opacity-80 hover:opacity-100',
                        )}
                      >
                        {swatch.hex ? (
                          <span
                            className="block h-full w-full rounded-full"
                            style={{ backgroundColor: swatch.hex }}
                          />
                        ) : swatch.image ? (
                          <span className="relative block h-full w-full overflow-hidden rounded-full">
                            <Image
                              src={swatch.image}
                              alt={swatch.name}
                              fill
                              sizes="24px"
                              className="object-cover"
                            />
                          </span>
                        ) : (
                          <span className="block h-full w-full rounded-full bg-border" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>

          <section className="flex flex-col p-5 overflow-y-auto">
            <h4 className="text-[10px] uppercase tracking-[0.15em] text-muted mb-2">
              Size chart
            </h4>
            {loading ? (
              <p className="py-6 text-center text-sm text-muted">Loading…</p>
            ) : rows.length === 0 ? (
              <p className="py-6 text-sm text-muted">
                Size chart not available for this product yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border border-border text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted-bg/50">
                      <th className="px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.1em] text-ink">
                        Size
                      </th>
                      {sizes.map((s) => (
                        <th
                          key={s}
                          className="px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-[0.1em] text-ink"
                        >
                          {s}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dimensions.map((d, i) => (
                      <tr
                        key={d}
                        className={cn(
                          i !== dimensions.length - 1 && 'border-b border-border/60',
                        )}
                      >
                        <td className="px-2 py-2 text-left text-sm font-medium text-ink capitalize">
                          {d}
                        </td>
                        {sizes.map((s) => {
                          const row = rows.find(
                            (r) => r.sizeKey === s && r.dimension.toLowerCase() === d.toLowerCase(),
                          );
                          return (
                            <td
                              key={`${s}-${d}`}
                              className="px-2 py-2 text-center text-sm text-muted"
                            >
                              {row ? display(row.valueIn) : '—'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="mt-auto pt-5 border-t border-border/60">
              <button
                type="button"
                onClick={helpMePick}
                className="w-full rounded-full bg-ink px-5 py-2.5 text-xs font-medium uppercase tracking-[0.15em] text-paper hover:opacity-90"
              >
                Help me pick →
              </button>
              <p className="text-[10px] text-muted text-center mt-2">
                Opens chat for personalised sizing
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
