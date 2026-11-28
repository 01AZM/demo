'use client';

import { ImageUploader } from './image-uploader';

// Variant matrix builder. Full (color × size) matrix:
//  - Each color has its own list of sizes
//  - Each (color, size) pair has its own stock count
// On product create, every entry becomes one CreateVariantDto row with an
// auto-generated SKU. The template `sizes` field just seeds new colors so
// the admin doesn't have to retype S/M/L for every color.

export interface SizeEntry {
  /** Stable id for React keys. */
  id: string;
  /** Size label as shown to the customer: "S", "M", "30", etc. */
  label: string;
  stock: number;
  /** Optional variant-specific price override in BDT. */
  price?: number;
  /** Preorder controls per SKU. */
  isPreorder?: boolean;
  preorderLimit?: number | null;
  preorderDispatchWindow?: string;
  preorderDepositPct?: number | null;
}

export interface ColorEntry {
  /** Stable id so React keys + image uploaders don't lose state on reorder. */
  id: string;
  name: string;
  /** Original name from the database - used to track variants when name changes */
  originalName?: string;
  coverImage?: string;
  images: string[];
  sortOrder?: number;
  /**
   * Optional hex (e.g. "#1B1B1B"). Used as the swatch fallback when the
   * color has no uploaded images yet. The storefront's selector prefers
   * variant images; this is a nicety so the admin can preview "Olive" as
   * an actual olive dot before photos are added.
   */
  hex?: string;
  /** Whether this specific color is badged as HOT on storefront PDP. */
  isHot?: boolean;
  /** Per-color size list. Each size has its own stock. */
  sizes: SizeEntry[];
}

export interface VariantsBuilderValue {
  colors: ColorEntry[];
}

interface VariantsBuilderProps {
  value: VariantsBuilderValue;
  onChange: (next: VariantsBuilderValue) => void;
  token: string | undefined;
  /**
   * Existing variants loaded from the database.
   * Used to track which variants can be deleted.
   */
  existingVariants?: Array<{ id: string; color: string; size: string }>;
  /**
   * Callback when a color/variant should be deleted via API
   */
  onDeleteVariant?: (variantId: string) => Promise<void>;
  /**
   * Callback when variant images should be updated via API
   */
  onUpdateVariantImages?: (color: string, images: string[]) => Promise<void>;
  /**
   * Size labels used to pre-fill a new color when "+ Add color" is clicked.
   * Typically the Main Variant's size labels so additional colors inherit
   * the same size set with stocks defaulted to 0. Falls back to one blank
   * size row when empty.
   */
  seedSizes?: string[];
  /**
   * Whether to show preorder checkboxes and inputs. When false (e.g. Pre-Order
   * Product toggle is off at top), preorder controls are hidden.
   */
  showPreorderControls?: boolean;
}

function isValidHex(hex: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(hex);
}

function ColorSwatchPreview({
  imageUrl,
  hex,
}: {
  imageUrl?: string;
  hex?: string;
}) {
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt="Color preview"
        className="h-8 w-8 rounded-full object-cover border border-outline-variant/20"
      />
    );
  }
  if (hex) {
    return (
      <span
        className="h-8 w-8 rounded-full border border-outline-variant/20"
        style={{ backgroundColor: hex }}
      />
    );
  }
  return (
    <div className="h-8 w-8 rounded-full border border-outline-variant/20 bg-gradient-to-br from-white via-gray-100 to-gray-300" />
  );
}

function ColorSwatch({
  hex,
  images,
}: {
  hex?: string;
  images: string[];
}) {
  const preview = images[0] || hex;
  if (!preview) {
    return (
      <span className="block h-6 w-6 rounded-full border border-outline-variant/20 bg-gradient-to-br from-white via-gray-100 to-gray-300" />
    );
  }
  if (preview.startsWith('#')) {
    return (
      <span
        className="block h-6 w-6 rounded-full border border-outline-variant/20"
        style={{ backgroundColor: preview }}
      />
    );
  }
  return (
    <img
      src={preview}
      alt="Swatch"
      className="h-6 w-6 rounded-full object-cover border border-outline-variant/20"
    />
  );
}

export function VariantsBuilder({
  value,
  onChange,
  token,
  existingVariants = [],
  onDeleteVariant,
  onUpdateVariantImages,
  seedSizes = [],
  showPreorderControls = true,
}: VariantsBuilderProps) {
  const { colors } = value;

  const update = (patch: Partial<VariantsBuilderValue>) => {
    onChange({ ...value, ...patch });
  };

  const seedSizeEntries = (): SizeEntry[] => {
    if (seedSizes.length === 0) {
      return [{ id: crypto.randomUUID(), label: '', stock: 0 }];
    }
    return seedSizes.map((label) => ({
      id: crypto.randomUUID(),
      label,
      stock: 0,
    }));
  };

  // Find existing variant IDs for a given color
  // Simply matches by the color name (case insensitive)
  const getExistingVariantIdsForColor = (color: ColorEntry): string[] => {
    return existingVariants
      .filter(v => v.color?.toLowerCase() === color.name?.toLowerCase())
      .map(v => v.id);
  };

  const addColor = () => {
    update({
      colors: [
        ...colors,
        {
          id: crypto.randomUUID(),
          name: '',
          images: [],
          hex: '',
          sizes: seedSizeEntries(),
        },
      ],
    });
  };

  const moveColor = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= colors.length) return;
    const next = [...colors];
    const item = next[index]!;
    next[index] = next[targetIndex]!;
    next[targetIndex] = item;
    update({ colors: next });
  };

  const updateColor = (id: string, patch: Partial<ColorEntry>) => {
    const color = colors.find(c => c.id === id);
    if (!color) return;

    // We don't need to track originalName anymore - we'll always use the current name
    // for looking up variants. The key insight is that we check BOTH the current name
    // AND any previous names when saving.

    // If images are being updated and there's an existing variant for this color, save them
    if (patch.images && onUpdateVariantImages && color.name) {
      const existingIds = getExistingVariantIdsForColor(color);
      if (existingIds.length > 0) {
        onUpdateVariantImages(color.name, patch.images).catch(console.error);
      }
    }

    update({
      colors: colors.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const removeColor = async (id: string) => {
    const color = colors.find((c) => c.id === id);
    if (!color) return;

    // If there are existing variants for this color, delete them via API
    if (onDeleteVariant && color.name) {
      const existingIds = getExistingVariantIdsForColor(color);
      for (const variantId of existingIds) {
        try {
          await onDeleteVariant(variantId);
        } catch (err) {
          console.error('Failed to delete variant:', err);
        }
      }
    }

    update({ colors: colors.filter((c) => c.id !== id) });
  };

  const addSize = (colorId: string) => {
    updateColor(colorId, {
      sizes: [
        ...(colors.find((c) => c.id === colorId)?.sizes ?? []),
        { id: crypto.randomUUID(), label: '', stock: 0 },
      ],
    });
  };

  const updateSize = (
    colorId: string,
    sizeId: string,
    patch: Partial<SizeEntry>,
  ) => {
    const color = colors.find((c) => c.id === colorId);
    if (!color) return;
    updateColor(colorId, {
      sizes: color.sizes.map((s) => (s.id === sizeId ? { ...s, ...patch } : s)),
    });
  };

  const removeSize = (colorId: string, sizeId: string) => {
    const color = colors.find((c) => c.id === colorId);
    if (!color) return;
    // If there's an existing variant for this color+size, delete it
    if (onDeleteVariant && color.name) {
      const sizeLabel = color.sizes.find(s => s.id === sizeId)?.label;
      if (sizeLabel) {
        const existingVariant = existingVariants.find(
          v => v.color?.toLowerCase() === color.name?.toLowerCase() &&
               v.size?.toLowerCase() === sizeLabel?.toLowerCase()
        );
        if (existingVariant) {
          onDeleteVariant(existingVariant.id).catch(console.error);
        }
      }
    }
    updateColor(colorId, {
      sizes: color.sizes.filter((s) => s.id !== sizeId),
    });
  };

  return (
    <div className="space-y-6">
      {colors.map((color, idx) => {
        const firstImage = color.images[0];
        const swatchHex = color.hex && isValidHex(color.hex) ? color.hex : undefined;
        return (
          <div
            key={color.id}
            className="border border-outline-variant/15 bg-surface-container/40 p-4"
          >
            <div className="mb-3 flex items-center gap-3">
              {/* Order Controls (Up / Down) + Sequence Number */}
              <div className="flex items-center gap-1 shrink-0">
                <div className="flex flex-col -my-1">
                  <button
                    type="button"
                    onClick={() => moveColor(idx, 'up')}
                    disabled={idx === 0}
                    className="p-0 text-secondary hover:text-primary disabled:opacity-20 disabled:hover:text-secondary transition"
                    title="Move color up in sequence"
                  >
                    <span className="material-symbols-outlined text-[16px] leading-none">arrow_drop_up</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => moveColor(idx, 'down')}
                    disabled={idx === colors.length - 1}
                    className="p-0 text-secondary hover:text-primary disabled:opacity-20 disabled:hover:text-secondary transition"
                    title="Move color down in sequence"
                  >
                    <span className="material-symbols-outlined text-[16px] leading-none">arrow_drop_down</span>
                  </button>
                </div>
                <span className="text-[11px] font-bold uppercase tracking-widest text-secondary w-5">
                  {String(idx + 1).padStart(2, '0')}
                </span>
              </div>

              {idx === 0 && (
                <span className="rounded bg-primary/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary shrink-0">
                  1st on Storefront
                </span>
              )}

              {/* Circular swatch preview — image wins, hex fallback,
                  neutral checker if neither set yet. Same visual the
                  customer sees on the product detail page. */}
              <ColorSwatchPreview imageUrl={firstImage} hex={swatchHex} />

              <div className="flex-1">
                <input
                  type="text"
                  value={color.name}
                  onChange={(e) => updateColor(color.id, { name: e.target.value })}
                  placeholder="e.g. Black, Olive, Off White"
                  className="w-full border-0 border-b border-outline-variant/25 bg-transparent py-2 text-sm font-medium text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-0"
                />
              </div>

              <input
                type="color"
                value={color.hex || '#cccccc'}
                onChange={(e) => updateColor(color.id, { hex: e.target.value })}
                className="h-8 w-8 cursor-pointer rounded-full border-0 bg-transparent p-0"
                aria-label="Pick swatch color"
                title="Hex shown as the solid PDP swatch when set"
              />

              <button
                type="button"
                onClick={() => updateColor(color.id, { isHot: !color.isHot })}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider transition ${
                  color.isHot
                    ? 'bg-[#ef4444] text-white shadow-sm ring-1 ring-[#ef4444]'
                    : 'bg-surface-container-high text-secondary hover:text-on-surface hover:bg-surface-container-highest border border-outline-variant/30'
                }`}
                title="Toggle HOT badge for this color on storefront"
              >
                <span>🔥</span>
                <span>{color.isHot ? 'HOT' : 'HOT'}</span>
              </button>

              <button
                type="button"
                onClick={() => removeColor(color.id)}
                className="text-secondary hover:text-error"
                title="Delete this color and all its sizes"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="ml-9 space-y-4">
              {/* Per-color image upload — optional, but if provided, the PDP
                  prioritises these over the general product images. */}
              <div>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">
                  Photos for this color
                </p>
                <ImageUploader
                  value={color.images}
                  onChange={(images) =>
                    updateColor(color.id, {
                      images,
                      coverImage:
                        color.coverImage && images.includes(color.coverImage)
                          ? color.coverImage
                          : images[0],
                    })
                  }
                  token={token}
                  folder="products"
                  maxFiles={8}
                />
                {color.images.length > 0 && (
                  <div className="mt-2">
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-secondary">
                      Primary Cover Image for &ldquo;{color.name || 'this color'}&rdquo;
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {color.images.map((imgUrl, imgIdx) => {
                        const isCover = (color.coverImage || color.images[0]) === imgUrl;
                        return (
                          <button
                            key={imgUrl}
                            type="button"
                            onClick={() => updateColor(color.id, { coverImage: imgUrl })}
                            className={`relative h-12 w-10 overflow-hidden border ${
                              isCover ? 'border-primary ring-2 ring-primary/40' : 'border-outline-variant/30 opacity-75 hover:opacity-100'
                            }`}
                            title={`Use image #${imgIdx + 1} as cover for ${color.name || 'color'}`}
                          >
                            <img src={imgUrl} alt="" className="h-full w-full object-cover" />
                            {isCover && (
                              <span className="absolute bottom-0 left-0 right-0 bg-primary/90 text-[8px] font-bold uppercase text-on-primary text-center">
                                Cover
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Per-size stock, optional price override & preorder matrix for this color. */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">
                    {showPreorderControls
                      ? 'Sizes, stock, price override & preorder'
                      : 'Sizes, stock & price override'}
                  </p>
                  <button
                    type="button"
                    onClick={() => addSize(color.id)}
                    className="text-[10px] font-bold uppercase tracking-widest text-primary"
                  >
                    + Add size
                  </button>
                </div>

                <div className="space-y-3">
                  {color.sizes.map((sz) => (
                    <div key={sz.id} className="space-y-2 border-b border-outline-variant/10 pb-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          type="text"
                          value={sz.label}
                          onChange={(e) =>
                            updateSize(color.id, sz.id, { label: e.target.value })
                          }
                          placeholder="Size (e.g. M, 32)"
                          className="min-w-[100px] flex-1 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-0"
                        />
                        <input
                          type="number"
                          value={sz.stock}
                          onChange={(e) =>
                            updateSize(color.id, sz.id, {
                              stock: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          placeholder="Stock"
                          title="Available stock"
                          min="0"
                          className="w-20 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-0"
                        />
                        <input
                          type="number"
                          value={sz.price ?? ''}
                          onChange={(e) => {
                            const val = e.target.value.trim();
                            updateSize(color.id, sz.id, {
                              price: val === '' ? undefined : Math.max(1, Number(val) || 0),
                            });
                          }}
                          placeholder="Price (opt)"
                          title="Optional variant price override (BDT)"
                          min="1"
                          className="w-28 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-0"
                        />
                        {showPreorderControls && (
                          <label className="flex items-center gap-1.5 text-[11px] font-medium text-secondary">
                            <input
                              type="checkbox"
                              checked={Boolean(sz.isPreorder)}
                              onChange={(e) =>
                                updateSize(color.id, sz.id, {
                                  isPreorder: e.target.checked,
                                })
                              }
                            />
                            Preorder
                          </label>
                        )}
                        <button
                          type="button"
                          onClick={() => removeSize(color.id, sz.id)}
                          className="text-secondary hover:text-error"
                        >
                          <span className="material-symbols-outlined text-sm">
                            close
                          </span>
                        </button>
                      </div>
                      {showPreorderControls && sz.isPreorder && (
                        <div className="grid grid-cols-1 gap-2 bg-surface-container/60 p-2 sm:grid-cols-3">
                          <input
                            type="number"
                            min={1}
                            value={sz.preorderLimit ?? ''}
                            onChange={(e) =>
                              updateSize(color.id, sz.id, {
                                preorderLimit: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                            placeholder="Max preorder units (opt)"
                            className="border-b border-outline-variant/25 bg-transparent py-1 text-xs text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none"
                          />
                          <input
                            type="text"
                            value={sz.preorderDispatchWindow ?? ''}
                            onChange={(e) =>
                              updateSize(color.id, sz.id, {
                                preorderDispatchWindow: e.target.value,
                              })
                            }
                            placeholder="Dispatch window (e.g. Ships in 2 weeks)"
                            className="border-b border-outline-variant/25 bg-transparent py-1 text-xs text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none"
                          />
                          <input
                            type="number"
                            min={0}
                            value={sz.preorderDepositPct ?? ''}
                            onChange={(e) =>
                              updateSize(color.id, sz.id, {
                                preorderDepositPct: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                            placeholder="Deposit BDT (opt)"
                            className="border-b border-outline-variant/25 bg-transparent py-1 text-xs text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })}

      <button
        type="button"
        onClick={addColor}
        className="w-full rounded-sm border border-dashed border-outline-variant/30 py-4 text-[10px] font-bold uppercase tracking-widest text-secondary hover:border-primary hover:text-primary transition-colors"
      >
        + Add color
      </button>
    </div>
  );
}

/**
 * Builds a collision-resistant SKU prefix from a product slug.
 * Combines up to 4 leading alphanumeric chars with any trailing digits
 * (e.g. `snow-blossom-jacket-8037` -> `SNOW8037`), or a 4-char deterministic
 * base36 hash when the slug has no digits.
 */
export function buildSlugSkuPrefix(slug: string): string {
  const clean = slug.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const head = clean.slice(0, 4).padEnd(2, 'X');
  const digitsMatch = slug.match(/(\d+)\s*$/);
  if (digitsMatch?.[1]) {
    return `${head}${digitsMatch[1].slice(-6)}`;
  }
  let hash = 0;
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  const suffix = hash.toString(36).toUpperCase().slice(0, 4).padStart(4, '0');
  return `${head}${suffix}`;
}

export function buildVariantsFromBuilder(
  product: { slug: string },
  builder: VariantsBuilderValue,
): {
  sku: string;
  size: string;
  color: string;
  colorHex?: string;
  stock: number;
  price?: number;
  images?: string[];
  isPreorder?: boolean;
  preorderLimit?: number | null;
  preorderDispatchWindow?: string | null;
  preorderDepositPct?: number | null;
}[] {
  const colorList = builder.colors.filter(
    (c) => c.name.trim().length > 0 && c.sizes.some((s) => s.label.trim()),
  );
  if (colorList.length === 0) return [];

  const slugCode = buildSlugSkuPrefix(product.slug);
  const usedSkus = new Set<string>();

  return colorList.flatMap((color) => {
    const colorCode = color.name
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 3)
      .padEnd(2, 'X');
    return color.sizes
      .filter((s) => s.label.trim().length > 0)
      .map((sz) => {
        const sizeCode = sz.label.replace(/[^A-Za-z0-9]/g, '');
        const baseSku = `${slugCode}-${colorCode}-${sizeCode}`;
        let sku = baseSku;
        let idx = 2;
        while (usedSkus.has(sku)) {
          sku = `${baseSku}-${idx}`;
          idx += 1;
        }
        usedSkus.add(sku);
        return {
          sku,
          size: sz.label.trim(),
          color: color.name.trim(),
          ...(color.hex ? { colorHex: color.hex } : {}),
          stock: sz.stock,
          ...(sz.price !== undefined && sz.price > 0 ? { price: sz.price } : {}),
          ...(color.images.length > 0 ? { images: color.images } : {}),
          ...(sz.isPreorder
            ? {
                isPreorder: true,
                ...(sz.preorderLimit !== undefined ? { preorderLimit: sz.preorderLimit } : {}),
                ...(sz.preorderDispatchWindow?.trim()
                  ? { preorderDispatchWindow: sz.preorderDispatchWindow.trim() }
                  : {}),
                ...(sz.preorderDepositPct !== undefined
                  ? { preorderDepositPct: sz.preorderDepositPct }
                  : {}),
              }
            : { isPreorder: false }),
        };
      });
  });
}

export function buildColorMediaFromBuilder(builder: VariantsBuilderValue): {
  color: string;
  colorHex?: string;
  coverImage?: string;
  images: string[];
  sortOrder: number;
  isHot?: boolean;
}[] {
  return builder.colors
    .filter((c) => c.name.trim().length > 0)
    .map((c, idx) => {
      const mergedImages =
        c.coverImage && c.images.includes(c.coverImage)
          ? [c.coverImage, ...c.images.filter((url) => url !== c.coverImage)]
          : c.images;
      return {
        color: c.name.trim(),
        ...(c.hex && isValidHex(c.hex) ? { colorHex: c.hex } : {}),
        ...(c.coverImage ? { coverImage: c.coverImage } : mergedImages[0] ? { coverImage: mergedImages[0] } : {}),
        images: mergedImages,
        sortOrder: idx,
        isHot: Boolean(c.isHot),
      };
    });
}