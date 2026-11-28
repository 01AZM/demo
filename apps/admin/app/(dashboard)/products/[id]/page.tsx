'use client';

import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { useRouter, useParams, notFound } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { adminFetch } from '@/lib/api';
import { revalidateAllProductPages } from '@/lib/revalidate';
import { Banner } from '@/components/admin-ui';
import { ConfirmModal, StatusModal } from '@/components/modal';
import { ImageUploader } from '@/components/image-uploader';
import { PlacementToggle } from '@/components/placement-toggle';
import { UploadReviewModal } from '@/components/reviews/upload-review-modal';
import {
  VariantsBuilder,
  buildColorMediaFromBuilder,
  buildVariantsFromBuilder,
  type VariantsBuilderValue,
} from '@/components/variants-builder';
import { RichTextEditor } from '@/components/rich-text-editor';
import {
  TypeAttributeFields,
  type TagPair,
} from '@/components/products/type-attribute-fields';
import {
  SizeAndFitEditor,
  type ChartRow,
} from '@/components/products/size-and-fit-editor';
import type { FitLandmarks } from '@repo/fit-engine';
import {
  PRODUCT_TYPES,
  TYPE_ATTRIBUTES,
  UNIVERSAL_ATTRIBUTES,
  type ProductType,
} from '@/lib/product-taxonomy';

interface Category {
  id: string;
  name: string;
  slug: string;
}

interface Variant {
  id: string;
  size?: string;
  color?: string;
  colorHex?: string | null;
  stock: number;
  price?: number | null;
  sku?: string;
  images?: string[];
  isPreorder?: boolean;
  preorderLimit?: number | null;
  preorderCount?: number;
  preorderDispatchWindow?: string | null;
  preorderDepositPct?: number | null;
}

interface ColorMediaItem {
  color: string;
  colorHex?: string | null;
  coverImage?: string | null;
  images?: string[];
  sortOrder?: number;
  isHot?: boolean;
}

interface Product {
  id: string;
  name: string;
  slug: string;
  description?: string;
  price: number;
  compareAtPrice?: number;
  categoryId?: string;
  category?: Category;
  tags?: string[];
  isFeatured: boolean;
  isTrending: boolean;
  isNewArrival: boolean;
  isHot?: boolean;
  showStarBadge: boolean;
  isOneOfOne?: boolean;
  featuredColor?: string | null;
  lowStockThreshold?: number | null;
  modelInfo?: string | null;
  colorMedia?: ColorMediaItem[];
  images?: string[];
  variants?: Variant[];
  type?: ProductType | null;
  productTags?: TagPair[];
  fitLandmarks?: unknown;
  sizeCharts?: Array<{
    sizeKey: string;
    dimension: string;
    valueIn: number;
  }>;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-');
}

function formatBdt(value: number): string {
  return value.toLocaleString('en-BD');
}

/** Convert API variants + optional colorMedia to VariantsBuilder format */
function convertVariantsToBuilder(
  variants: Variant[],
  colorMedia: ColorMediaItem[] = [],
): VariantsBuilderValue {
  const mediaByColor = new Map<string, ColorMediaItem>();
  colorMedia.forEach((cm, idx) => {
    if (cm.color) {
      mediaByColor.set(cm.color.trim().toLowerCase(), {
        ...cm,
        sortOrder: cm.sortOrder ?? (cm as any).position ?? idx,
      });
    }
  });

  const colorMap = new Map<string, VariantsBuilderValue['colors'][number]>();

  // 1. Initialize colors from colorMedia in their saved order
  for (const cm of colorMedia) {
    const colorName = (cm.color || '').trim();
    if (!colorName) continue;
    const lower = colorName.toLowerCase();
    if (!colorMap.has(lower)) {
      colorMap.set(lower, {
        id: `color-${crypto.randomUUID()}`,
        name: colorName,
        originalName: colorName,
        hex: cm.colorHex || undefined,
        coverImage: cm.coverImage || cm.images?.[0] || undefined,
        images: cm.images || [],
        sortOrder: cm.sortOrder ?? (cm as any).position,
        isHot: Boolean((cm as any)?.isHot),
        sizes: [],
      });
    }
  }

  // 2. Add or attach variants
  for (const v of variants) {
    const colorName = (v.color || '').trim();
    if (!colorName) continue;
    const lower = colorName.toLowerCase();

    if (!colorMap.has(lower)) {
      const media = mediaByColor.get(lower);
      const mergedImages =
        v.images && v.images.length > 0
          ? v.images
          : media?.images && media.images.length > 0
            ? media.images
            : [];
      colorMap.set(lower, {
        id: `color-${crypto.randomUUID()}`,
        name: colorName,
        originalName: colorName,
        hex: v.colorHex || media?.colorHex || undefined,
        coverImage: media?.coverImage || mergedImages[0] || undefined,
        images: mergedImages,
        sortOrder: media?.sortOrder ?? (media as any)?.position,
        isHot: Boolean((media as any)?.isHot),
        sizes: [],
      });
    }

    const color = colorMap.get(lower)!;
    if (v.size?.trim()) {
      color.sizes.push({
        id: `size-${crypto.randomUUID()}`,
        label: v.size.trim(),
        stock: v.stock,
        price: v.price ?? undefined,
        isPreorder: Boolean(v.isPreorder),
        preorderLimit: v.preorderLimit ?? null,
        preorderDispatchWindow: v.preorderDispatchWindow ?? '',
        preorderDepositPct: v.preorderDepositPct ?? null,
      });
    }
  }

  const list = Array.from(colorMap.values());
  list.sort((a, b) => {
    const posA = a.sortOrder !== undefined ? a.sortOrder : 999;
    const posB = b.sortOrder !== undefined ? b.sortOrder : 999;
    return posA - posB;
  });

  return { colors: list };
}

export default function EditProductPage() {
  const router = useRouter();
  const params = useParams();
  const productId = params.id as string;
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesError, setCategoriesError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Product form state
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [compareAtPrice, setCompareAtPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [tags, setTags] = useState('');
  const [isFeatured, setIsFeatured] = useState(false);
  const [isTrending, setIsTrending] = useState(false);
  const [isNewArrival, setIsNewArrival] = useState(false);
  const [isOneOfOne, setIsOneOfOne] = useState(false);
  const [isHot, setIsHot] = useState(false);
  const [isPreorder, setIsPreorder] = useState(false);
  const [preorderDispatchWindow, setPreorderDispatchWindow] = useState('');
  const [preorderDepositPct, setPreorderDepositPct] = useState('20');

  const handleTogglePreorder = (checked: boolean) => {
    setIsPreorder(checked);
    setVariantsBuilder((prev) => ({
      ...prev,
      colors: prev.colors.map((c) => ({
        ...c,
        sizes: c.sizes.map((s) => ({
          ...s,
          isPreorder: checked,
          ...(checked && preorderDispatchWindow.trim()
            ? { preorderDispatchWindow: preorderDispatchWindow.trim() }
            : {}),
          ...(checked && preorderDepositPct.trim() !== ''
            ? { preorderDepositPct: Number(preorderDepositPct) }
            : {}),
        })),
      })),
    }));
  };

  const handlePreorderWindowChange = (value: string) => {
    setPreorderDispatchWindow(value);
    setVariantsBuilder((prev) => ({
      ...prev,
      colors: prev.colors.map((c) => ({
        ...c,
        sizes: c.sizes.map((s) => ({
          ...s,
          preorderDispatchWindow: value,
        })),
      })),
    }));
  };

  const handlePreorderDepositChange = (value: string) => {
    setPreorderDepositPct(value);
    const parsed = value.trim() === '' ? null : Number(value);
    setVariantsBuilder((prev) => ({
      ...prev,
      colors: prev.colors.map((c) => ({
        ...c,
        sizes: c.sizes.map((s) => ({
          ...s,
          preorderDepositPct: parsed !== null && Number.isFinite(parsed) ? parsed : null,
        })),
      })),
    }));
  };
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [statusModal, setStatusModal] = useState<{
    open: boolean;
    type: 'success' | 'error';
    title: string;
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  }>({
    open: false,
    type: 'success',
    title: '',
    message: '',
  });
  const [showStarBadge, setShowStarBadge] = useState(false);
  const [featuredColor, setFeaturedColor] = useState('');
  const [lowStockThreshold, setLowStockThreshold] = useState('');
  const [modelInfo, setModelInfo] = useState('');
  const [images, setImages] = useState<string[]>([]);

  // Product type + attribute tags drive the chatbot's product finder.
  // Hydrated from the API response in fetchProduct().
  const [type, setType] = useState<ProductType | null>(null);
  const [productTags, setProductTags] = useState<TagPair[]>([]);
  const [sizeCharts, setSizeCharts] = useState<ChartRow[]>([]);
  const [fitLandmarks, setFitLandmarks] = useState<FitLandmarks | null>(null);

  // Variant state
  const [variants, setVariants] = useState<Variant[]>([]);
  const [variantsBuilder, setVariantsBuilder] = useState<VariantsBuilderValue>({ colors: [] });
  // Per-colour image editing for existing variants. Saving applies the image
  // set to every variant of the same colour (the API enforces they match).
  const [imageEditVariant, setImageEditVariant] = useState<Variant | null>(null);
  const [imageEditUrls, setImageEditUrls] = useState<string[]>([]);
  const [savingImages, setSavingImages] = useState(false);

  const fetchProduct = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const product = await adminFetch<Product>(
        `/products/admin/${productId}`,
        token,
      );
      setName(product.name);
      setSlug(product.slug);
      setDescription(product.description ?? '');
      setPrice(String(product.price));
      setCompareAtPrice(
        product.compareAtPrice ? String(product.compareAtPrice) : '',
      );
      setCategoryId(product.categoryId ?? product.category?.id ?? '');
      setTags((product.tags ?? []).join(', '));
      setIsFeatured(product.isFeatured);
      setIsTrending(product.isTrending ?? false);
      setIsNewArrival(product.isNewArrival ?? false);
      setIsOneOfOne(Boolean(product.isOneOfOne));
      setIsHot(product.isHot ?? false);
      setShowStarBadge(product.showStarBadge ?? false);
      setFeaturedColor(product.featuredColor ?? '');
      setLowStockThreshold(
        product.lowStockThreshold !== null && product.lowStockThreshold !== undefined
          ? String(product.lowStockThreshold)
          : '',
      );
      setModelInfo(
        product.modelInfo ??
          product.name?.match(/\|\|\s*([A-Za-z0-9_-]+)/)?.[1] ??
          '',
      );
      setImages(product.images ?? []);
      // Convert API variants to builder format
      const loadedVariants = product.variants ?? [];
      setVariants(loadedVariants);
      const hasPreorder = loadedVariants.some((v) => v.isPreorder);
      const firstPreorder = loadedVariants.find((v) => v.isPreorder);
      setIsPreorder(hasPreorder);
      if (firstPreorder?.preorderDispatchWindow) {
        setPreorderDispatchWindow(firstPreorder.preorderDispatchWindow);
      }
      if (firstPreorder?.preorderDepositPct) {
        setPreorderDepositPct(String(firstPreorder.preorderDepositPct));
      }
      const builderColors = convertVariantsToBuilder(
        loadedVariants,
        product.colorMedia ?? [],
      );
      setVariantsBuilder(builderColors);
      setType((product.type ?? null) as ProductType | null);
      setProductTags(
        (product.productTags ?? []).map((t) => ({
          dimension: t.dimension,
          value: t.value,
        })),
      );
      setSizeCharts(
        (product.sizeCharts ?? []).map((s) => ({
          sizeKey: s.sizeKey,
          dimension: s.dimension,
          valueIn: s.valueIn,
        })),
      );
      setFitLandmarks(
        (product.fitLandmarks ?? null) as FitLandmarks | null,
      );

      // Ensure isOneOfOne, isHot, and colorMedia are accurately read from direct DB if API omitted it
      try {
        const dbProduct = await fetch(`/api/products/${productId}`).then((r) => r.json());
        if (typeof dbProduct?.isOneOfOne === 'boolean') {
          setIsOneOfOne(dbProduct.isOneOfOne);
        }
        if (typeof dbProduct?.isHot === 'boolean') {
          setIsHot(dbProduct.isHot);
        }
        if (Array.isArray(dbProduct?.colorMedia)) {
          const cmHotMap = new Map(
            dbProduct.colorMedia.map((m: any) => [String(m.color).toLowerCase(), Boolean(m.isHot)])
          );
          setVariantsBuilder((prev) => ({
            colors: prev.colors.map((c) => ({
              ...c,
              isHot: cmHotMap.has(c.name.toLowerCase()) ? Boolean(cmHotMap.get(c.name.toLowerCase())) : c.isHot,
            })),
          }));
        }
      } catch {}
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to load product';
      if (message.includes('404')) {
        notFound();
      }
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [token, productId]);

  useEffect(() => {
    fetchProduct();
  }, [fetchProduct]);

  useEffect(() => {
    if (!token) return;
    setCategoriesError('');
    adminFetch<Category[] | { categories: Category[] }>('/categories', token)
      .then((data) => {
        const list = Array.isArray(data) ? data : (data.categories ?? []);
        setCategories(list);
      })
      .catch((err: unknown) => {
        setCategoriesError(
          err instanceof Error ? err.message : 'Failed to load categories',
        );
      });
  }, [token]);

  const handleUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;

    // Client-side enforcement of the required-attribute rule the API also
    // checks. Keeps round-trips down for the common case.
    if (!type) {
      setError('Type is required.');
      return;
    }
    const effectiveProductTags = [...productTags];
    if (type === 'PANTS' && !effectiveProductTags.some((t) => t.dimension.toLowerCase() === 'rise')) {
      effectiveProductTags.push({ dimension: 'rise', value: 'mid' });
    }
    const missingDims: string[] = [];
    const universalSpec = UNIVERSAL_ATTRIBUTES as unknown as Record<
      string,
      { required: boolean }
    >;
    for (const [dim, spec] of Object.entries(universalSpec)) {
      if (spec.required && !effectiveProductTags.some((t) => t.dimension.toLowerCase() === dim.toLowerCase())) {
        missingDims.push(dim);
      }
    }
    const typeAttrs = type && type in TYPE_ATTRIBUTES ? TYPE_ATTRIBUTES[type as keyof typeof TYPE_ATTRIBUTES] : {};
    for (const [dim, spec] of Object.entries(typeAttrs) as [string, { required?: boolean }][]) {
      if (spec.required && !effectiveProductTags.some((t) => t.dimension.toLowerCase() === dim.toLowerCase())) {
        missingDims.push(dim);
      }
    }
    if (missingDims.length > 0) {
      setError(`Missing required attributes: ${missingDims.join(', ')}.`);
      return;
    }
    if (isPreorder && preorderDepositPct.trim() !== '') {
      const depVal = Number(preorderDepositPct);
      const prodPrice = Number(price);
      if (!Number.isFinite(depVal) || depVal < 0) {
        setError('Advance Deposit (BDT) must be 0 or greater.');
        return;
      }
      if (Number.isFinite(prodPrice) && prodPrice > 0 && depVal >= prodPrice) {
        setError(`Advance Deposit (BDT ${depVal}) must be less than product price (BDT ${prodPrice}).`);
        return;
      }
    }

    setSubmitting(true);
    setError('');

    try {
      const tagList = tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const colorMediaPayload = buildColorMediaFromBuilder(variantsBuilder).map((cm, idx) => ({
        color: cm.color.trim(),
        ...(cm.colorHex ? { colorHex: cm.colorHex } : {}),
        ...(cm.coverImage ? { coverImage: cm.coverImage } : {}),
        images: Array.isArray(cm.images) ? cm.images : [],
        sortOrder: idx,
        isHot: Boolean(cm.isHot),
      }));
      const parsedThreshold = lowStockThreshold.trim();
      const body = {
        name,
        slug: slug || slugify(name),
        description,
        price: Number(price),
        ...(compareAtPrice
          ? { compareAtPrice: Number(compareAtPrice) }
          : { compareAtPrice: null }),
        ...(categoryId ? { categoryId } : {}),
        tags: tagList,
        isFeatured,
        isTrending,
        isNewArrival,
        isOneOfOne,
        isHot,
        showStarBadge,
        featuredColor: featuredColor.trim() || null,
        lowStockThreshold:
          parsedThreshold !== '' ? Math.max(0, Number(parsedThreshold) || 0) : null,
        modelInfo: modelInfo.trim() || null,
        images,
        type,
        productTags: effectiveProductTags,
        sizeCharts,
        fitLandmarks,
        colorMedia: colorMediaPayload,
      };

      // First, update the product (resilient against backend DTO whitelist mismatch)
      try {
        await adminFetch(`/products/${productId}`, token, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      } catch (patchErr: any) {
        if (
          patchErr?.message?.includes('isOneOfOne should not exist') ||
          patchErr?.message?.includes('isHot should not exist')
        ) {
          const { isOneOfOne: _omitted1, isHot: _omitted2, ...fallbackBody } = body;
          await adminFetch(`/products/${productId}`, token, {
            method: 'PATCH',
            body: JSON.stringify(fallbackBody),
          });
        } else {
          throw patchErr;
        }
      }

      // Persist isOneOfOne, isHot, and colorMedia directly into Supabase PostgreSQL
      try {
        await fetch(`/api/products/${productId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isOneOfOne, isHot, colorMedia: colorMediaPayload }),
        });
      } catch {}

      if (colorMediaPayload.length > 0) {
        await adminFetch(`/products/${productId}/color-media`, token, {
          method: 'PATCH',
          body: JSON.stringify({ colorMedia: colorMediaPayload }),
        });
      }

      // Now save/update variants - we need to handle this properly:
      // 1. For colors that existed before, update their properties via PATCH
      // 2. For completely new colors, create new variants via POST

      const currentSlug = slug || slugify(name);
      let hasVariantError = false;
      const variantErrors: string[] = [];

      // Build a map of original variants for lookup
      // Key: lowercase "color|size" -> Variant
      const originalVariantMap = new Map<string, Variant>();
      for (const v of variants) {
        const colorName = (v.color || '').trim().toLowerCase();
        const sizeName = (v.size || '').trim().toLowerCase();
        if (colorName && sizeName) {
          originalVariantMap.set(`${colorName}|${sizeName}`, v);
        }
      }

      // Update existing variants with their new values
      for (const builderColor of variantsBuilder.colors) {
        if (!builderColor.name) continue;

        // Use current name for lookup - simpler approach
        const lookupName = builderColor.name;

        // For each size in this color, update or create the variant
        for (const sizeEntry of builderColor.sizes) {
          if (!sizeEntry.label) continue;

          // Look up existing variant using the ORIGINAL color name
          const key = `${lookupName.toLowerCase()}|${sizeEntry.label.toLowerCase()}`;
          const existingVariant = originalVariantMap.get(key);
          const isPreorderEffective = isPreorder && Boolean(sizeEntry.isPreorder);

          if (existingVariant) {
            // Update existing variant - send all relevant fields including color, price, preorder & colorHex
            try {
              const sanitizedStock = Number.isFinite(Number(sizeEntry.stock))
                ? Math.max(0, Math.trunc(Number(sizeEntry.stock)))
                : 0;
              const rawDepositNum = sizeEntry.preorderDepositPct ?? Number(preorderDepositPct);
              const sanitizedDeposit =
                Number.isFinite(rawDepositNum) && rawDepositNum >= 0 ? rawDepositNum : 20;
              const sanitizedLimit =
                sizeEntry.preorderLimit !== null &&
                sizeEntry.preorderLimit !== undefined &&
                Number.isFinite(Number(sizeEntry.preorderLimit)) &&
                Number(sizeEntry.preorderLimit) >= 0
                  ? Number(sizeEntry.preorderLimit)
                  : null;
              const sanitizedImages = (builderColor.images ?? []).filter(
                (img): img is string => typeof img === 'string' && img.trim().length > 0,
              );

              const updateData: Record<string, unknown> = {
                stock: sanitizedStock,
                color: builderColor.name.trim(),
                price:
                  sizeEntry.price !== undefined && Number(sizeEntry.price) > 0
                    ? Number(sizeEntry.price)
                    : null,
                isPreorder: isPreorderEffective,
                preorderLimit: isPreorderEffective ? sanitizedLimit : null,
                preorderDispatchWindow: isPreorderEffective
                  ? (sizeEntry.preorderDispatchWindow?.trim() || preorderDispatchWindow.trim() || 'about 5 to 9 weeks')
                  : null,
                preorderDepositPct: isPreorderEffective ? sanitizedDeposit : null,
              };
              if (builderColor.hex && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(builderColor.hex)) {
                updateData.colorHex = builderColor.hex;
              }
              if (sanitizedImages.length > 0) {
                updateData.images = sanitizedImages;
              }

              await adminFetch(`/products/${productId}/variants/${existingVariant.id}`, token, {
                method: 'PATCH',
                body: JSON.stringify(updateData),
              });
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              console.error(`Failed to update variant: ${errMsg}`);
              variantErrors.push(`${builderColor.name}/${sizeEntry.label}: ${errMsg}`);
              hasVariantError = true;
            }
          } else {
            // Create new variant (color/size combination that didn't exist before)
            const slugCode = currentSlug.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(2, 'X');
            const colorCode = builderColor.name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3).padEnd(2, 'X');
            const sizeCode = sizeEntry.label.replace(/[^A-Za-z0-9]/g, '');

            try {
              const variantData: Record<string, unknown> = {
                sku: `${slugCode}-${colorCode}-${sizeCode}`,
                size: sizeEntry.label,
                color: builderColor.name,
                stock: sizeEntry.stock,
                ...(sizeEntry.price !== undefined && sizeEntry.price > 0
                  ? { price: sizeEntry.price }
                  : {}),
                ...(isPreorderEffective
                  ? {
                      isPreorder: true,
                      ...(sizeEntry.preorderLimit != null
                        ? { preorderLimit: sizeEntry.preorderLimit }
                        : {}),
                      preorderDispatchWindow:
                        sizeEntry.preorderDispatchWindow?.trim() || preorderDispatchWindow.trim() || 'about 5 to 9 weeks',
                      preorderDepositPct:
                        sizeEntry.preorderDepositPct ?? (Number(preorderDepositPct) || 20),
                    }
                  : {}),
              };
              if (builderColor.hex && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(builderColor.hex)) {
                variantData.colorHex = builderColor.hex;
              }
              if (builderColor.images.length > 0) {
                variantData.images = builderColor.images;
              }

              await adminFetch(`/products/${productId}/variants`, token, {
                method: 'POST',
                body: JSON.stringify(variantData),
              });
            } catch (err) {
              // If we get a 409 Conflict, generate a unique SKU and try again
              const errorMessage = err instanceof Error ? err.message : String(err);

              if (errorMessage.includes('409') || errorMessage.includes('Conflict')) {
                const uniqueSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
                const uniqueSku = `${slugCode}-${colorCode}-${sizeCode}-${uniqueSuffix}`;

                try {
                  const variantData: Record<string, unknown> = {
                    sku: uniqueSku,
                    size: sizeEntry.label,
                    color: builderColor.name,
                    stock: sizeEntry.stock,
                    ...(sizeEntry.price !== undefined && sizeEntry.price > 0
                      ? { price: sizeEntry.price }
                      : {}),
                    ...(isPreorderEffective
                      ? {
                          isPreorder: true,
                          ...(sizeEntry.preorderLimit != null
                            ? { preorderLimit: sizeEntry.preorderLimit }
                            : {}),
                          preorderDispatchWindow:
                            sizeEntry.preorderDispatchWindow?.trim() || preorderDispatchWindow.trim() || 'about 5 to 9 weeks',
                          preorderDepositPct:
                            sizeEntry.preorderDepositPct ?? (Number(preorderDepositPct) || 20),
                        }
                      : {}),
                  };
                  if (builderColor.hex && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(builderColor.hex)) {
                    variantData.colorHex = builderColor.hex;
                  }
                  if (builderColor.images.length > 0) {
                    variantData.images = builderColor.images;
                  }

                  await adminFetch(`/products/${productId}/variants`, token, {
                    method: 'POST',
                    body: JSON.stringify(variantData),
                  });
                } catch (retryErr) {
                  console.error(`Failed to create variant with unique SKU: ${retryErr}`);
                  hasVariantError = true;
                }
              } else {
                console.error(`Failed to create variant: ${err}`);
                hasVariantError = true;
              }
            }
          }
        }
      }

      // Always revalidate storefront cache so price/product changes appear immediately
      await revalidateAllProductPages(currentSlug);

      // Only redirect if no errors occurred
      if (!hasVariantError) {
        setStatusModal({
          open: true,
          type: 'success',
          title: 'Product Saved',
          message: `"${name}" updates have been saved successfully.`,
          actionLabel: 'Go to Products',
          onAction: () => {
            window.location.href = '/products';
          },
        });
      } else {
        const detail = variantErrors.slice(0, 3).join(' | ');
        const msg = detail
          ? `Some variants could not be saved: ${detail}`
          : 'Some variants could not be saved. Please check the variants table.';
        setError(msg);
        setStatusModal({
          open: true,
          type: 'error',
          title: 'Save Incomplete',
          message: msg,
          actionLabel: 'Review Variants',
          onAction: () => setStatusModal((prev) => ({ ...prev, open: false })),
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update product';
      setError(msg);
      setStatusModal({
        open: true,
        type: 'error',
        title: 'Save Failed',
        message: msg,
        actionLabel: 'Try Again',
        onAction: () => setStatusModal((prev) => ({ ...prev, open: false })),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProduct = async () => {
    setDeleting(true);
    setError('');
    try {
      const res = await fetch(`/api/products/${productId}`, { method: 'DELETE' });
      if (!res.ok) {
        if (token) {
          await adminFetch(`/products/${productId}`, token, { method: 'DELETE' });
        } else {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.message || `Failed to delete product (${res.status})`);
        }
      }

      // Revalidate storefront cache so deleted product disappears immediately
      await revalidateAllProductPages(slug);

      setConfirmDeleteOpen(false);
      setStatusModal({
        open: true,
        type: 'success',
        title: 'Product Deleted',
        message: `"${name}" has been permanently removed from the catalog.`,
        actionLabel: 'Return to Products',
        onAction: () => {
          window.location.href = '/products';
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Delete failed';
      setError(msg);
      setConfirmDeleteOpen(false);
      setStatusModal({
        open: true,
        type: 'error',
        title: 'Delete Failed',
        message: msg,
        actionLabel: 'Close',
        onAction: () => setStatusModal((prev) => ({ ...prev, open: false })),
      });
    } finally {
      setDeleting(false);
    }
  };

  // Variants are now managed via VariantsBuilder component below
  const [confirmVariantDeleteId, setConfirmVariantDeleteId] = useState<string | null>(null);
  const [deletingVariant, setDeletingVariant] = useState(false);

  const handleDeleteVariant = async () => {
    if (!token || !confirmVariantDeleteId) return;
    setDeletingVariant(true);
    try {
      await adminFetch(
        `/products/${productId}/variants/${confirmVariantDeleteId}`,
        token,
        { method: 'DELETE' },
      );
      const nextVariants = variants.filter((v) => v.id !== confirmVariantDeleteId);
      setVariants(nextVariants);
      setVariantsBuilder((prev) => {
        const deleted = variants.find((v) => v.id === confirmVariantDeleteId);
        if (!deleted) return prev;
        return {
          colors: prev.colors
            .map((c) =>
              c.name.toLowerCase() === (deleted.color ?? '').toLowerCase()
                ? {
                    ...c,
                    sizes: c.sizes.filter(
                      (s) => s.label.toLowerCase() !== (deleted.size ?? '').toLowerCase(),
                    ),
                  }
                : c,
            )
            .filter((c) => c.sizes.length > 0),
        };
      });
      await revalidateAllProductPages(slug);
      setConfirmVariantDeleteId(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete variant');
      setConfirmVariantDeleteId(null);
    } finally {
      setDeletingVariant(false);
    }
  };

  const handleSaveVariantImages = async () => {
    if (!token || !imageEditVariant) return;
    setSavingImages(true);
    try {
      const color = imageEditVariant.color ?? '';
      // Use bulk endpoint to update all variants of this color at once
      await adminFetch<Variant[]>(
        `/products/${productId}/variants-by-color/${encodeURIComponent(color)}`,
        token,
        { method: 'PATCH', body: JSON.stringify({ images: imageEditUrls }) },
      );
      // Update local state with new images for all variants of this color
      setVariants((prev) =>
        prev.map((v) =>
          (v.color ?? '') === color ? { ...v, images: imageEditUrls } : v,
        ),
      );

      // Revalidate storefront cache so new images appear immediately
      await revalidateAllProductPages(slug);

      setImageEditVariant(null);
      setImageEditUrls([]);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to update images');
    } finally {
      setSavingImages(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-32">
        <p className="text-xs font-semibold uppercase tracking-widest text-secondary">
          Loading garment archive...
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Hero Header */}
      <div className="mb-12 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-secondary">
            Atelier · Edit Entry
          </p>
          <h2 className="mt-2 font-headline text-4xl font-semibold uppercase tracking-[0.15em] text-on-surface">
            {name || 'Untitled Garment'}
          </h2>
          <p className="mt-2 font-body text-sm tracking-wide text-secondary">
            Revise piece details, variants, and storefront placement.
          </p>
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => router.push('/products')}
            className="inline-flex items-center gap-2 bg-surface-container-highest px-6 py-2 text-xs font-semibold uppercase tracking-widest text-on-surface border border-outline-variant/15 hover:bg-surface-container-high transition-colors duration-300 ease-editorial"
          >
            <span
              className="material-symbols-outlined text-sm"
              aria-hidden
            >
              arrow_back
            </span>
            Back
          </button>
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="inline-flex items-center gap-2 bg-[#c62828] px-6 py-2 text-xs font-semibold uppercase tracking-widest text-white transition-opacity duration-300 ease-editorial hover:opacity-90"
          >
            <span
              className="material-symbols-outlined text-sm"
              aria-hidden
            >
              delete
            </span>
            Delete
          </button>
        </div>
      </div>

      {/* Error */}
      {error && <Banner tone="error" message={error} />}
      {categoriesError && (
        <Banner tone="error" message={categoriesError} />
      )}

      <form
        onSubmit={handleUpdate}
        className="grid grid-cols-1 lg:grid-cols-3 gap-6"
      >
        {/* Main Column */}
        <div className="lg:col-span-2 flex flex-col gap-6">
          {/* Basic Info */}
          <section className="bg-surface-container-lowest p-8 shadow-[0_20px_40px_rgba(27,28,28,0.03)]">
            <header className="mb-6 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-secondary">
                I · Identity
              </p>
              <span
                className="material-symbols-outlined text-secondary"
                aria-hidden
              >
                draft
              </span>
            </header>

            <div className="grid gap-6">
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Product Name <span className="text-primary">*</span>
                </span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="w-full border-0 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-0"
                />
              </label>

              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Slug
                </span>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  className="w-full border-0 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-0 font-mono"
                />
              </label>

              <div className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Description
                </span>
                <RichTextEditor
                  value={description}
                  onChange={setDescription}
                  placeholder="Describe the product. Use the toolbar for bold, headings, bullet lists, and links."
                />
                <p className="mt-1.5 text-[11px] text-secondary">
                  Use headings (H2/H3) for sections, bullet lists for spec
                  details, and bold/italic for emphasis. Formatting renders
                  exactly the same on the storefront.
                </p>
              </div>
            </div>
          </section>

          {/* Type + Attributes — drives the product-finder bot */}
          <section className="bg-surface-container-lowest p-8 shadow-[0_20px_40px_rgba(27,28,28,0.03)]">
            <header className="mb-6 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-secondary">
                I·b · Attributes
              </p>
              <span
                className="material-symbols-outlined text-secondary"
                aria-hidden
              >
                tune
              </span>
            </header>

            <div className="grid gap-6">
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Type <span className="text-primary">*</span>
                </span>
                <select
                  value={type ?? ''}
                  onChange={(e) =>
                    setType((e.target.value || null) as ProductType | null)
                  }
                  required
                  className="w-full border-0 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-0"
                >
                  <option value="" disabled>
                    Select type
                  </option>
                  {PRODUCT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>

              <TypeAttributeFields
                type={type}
                selected={productTags}
                onChange={setProductTags}
              />

              <div className="border-t border-outline-variant/20 pt-6">
                <SizeAndFitEditor
                  type={type}
                  variantSizes={Array.from(
                    new Set(
                      variants
                        .map((v) => (v.size ?? '').trim())
                        .filter((s) => s.length > 0),
                    ),
                  )}
                  chartValue={sizeCharts}
                  onChartChange={setSizeCharts}
                  fitLandmarks={fitLandmarks}
                  onFitChange={setFitLandmarks}
                />
              </div>
            </div>
          </section>

          {/* Pricing */}
          <section className="bg-surface-container-lowest p-8 shadow-[0_20px_40px_rgba(27,28,28,0.03)]">
            <header className="mb-6 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-secondary">
                II · Pricing
              </p>
              <span
                className="material-symbols-outlined text-secondary"
                aria-hidden
              >
                payments
              </span>
            </header>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Price (BDT) <span className="text-primary">*</span>
                </span>
                <div className="flex items-center gap-2 border-b border-outline-variant/25 focus-within:border-primary transition-colors duration-300 ease-editorial">
                  <span className="text-sm text-secondary">BDT </span>
                  <input
                    type="number"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    required
                    min="0"
                    step="1"
                    className="w-full border-0 bg-transparent py-2 text-sm text-on-surface focus:outline-none focus:ring-0"
                  />
                </div>
              </label>

              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Compare At Price
                </span>
                <div className="flex items-center gap-2 border-b border-outline-variant/25 focus-within:border-primary transition-colors duration-300 ease-editorial">
                  <span className="text-sm text-secondary">BDT </span>
                  <input
                    type="number"
                    value={compareAtPrice}
                    onChange={(e) => setCompareAtPrice(e.target.value)}
                    min="0"
                    step="1"
                    className="w-full border-0 bg-transparent py-2 text-sm text-on-surface focus:outline-none focus:ring-0"
                  />
                </div>
              </label>
            </div>
          </section>

          {/* Images */}
          <section className="bg-surface-container-lowest p-8 shadow-[0_20px_40px_rgba(27,28,28,0.03)]">
            <header className="mb-6 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-secondary">
                III · Imagery
              </p>
              <span
                className="material-symbols-outlined text-secondary"
                aria-hidden
              >
                image
              </span>
            </header>

            <ImageUploader
              value={images}
              onChange={setImages}
              token={token}
              folder="products"
              maxFiles={12}
            />
            <p className="mt-4 text-[10px] tracking-wide text-secondary">
              First image is used as the product cover. Hover a thumbnail to
              reorder or remove.
            </p>
          </section>
        </div>

        {/* Sidebar */}
        <div className="flex flex-col gap-6">
          {/* Organization */}
          <section className="bg-surface-container-lowest p-8 shadow-[0_20px_40px_rgba(27,28,28,0.03)]">
            <header className="mb-6 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-secondary">
                IV · Taxonomy
              </p>
              <span
                className="material-symbols-outlined text-secondary"
                aria-hidden
              >
                category
              </span>
            </header>

            <div className="grid gap-6">
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Category
                </span>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full border-0 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-0"
                >
                  <option value="">Select a category</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Tags
                </span>
                <input
                  type="text"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="casual, summer, slim-fit"
                  className="w-full border-0 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-0"
                />
              </label>

              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Featured Color (Card Default)
                </span>
                <input
                  type="text"
                  value={featuredColor}
                  onChange={(e) => setFeaturedColor(e.target.value)}
                  placeholder="e.g. Indigo"
                  className="w-full border-0 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-0"
                />
              </label>

              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Low-Stock Alert Threshold (Optional)
                </span>
                <input
                  type="number"
                  min="0"
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                  placeholder="Uses store default if blank"
                  className="w-full border-0 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-0"
                />
              </label>

              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-2">
                  Product Code
                </span>
                <input
                  type="text"
                  value={modelInfo}
                  onChange={(e) => setModelInfo(e.target.value)}
                  placeholder="e.g. 21043"
                  className="w-full border-0 border-b border-outline-variant/25 bg-transparent py-2 text-sm text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none focus:ring-0"
                />
                <p className="mt-1 text-[10px] text-secondary/70">
                  Unique product code for discount and coupon eligibility (e.g. 21043).
                </p>
              </label>
            </div>
          </section>

          {/* Featured toggle — prominent */}
          <section
            className="bg-surface-container-lowest p-8 shadow-[0_20px_40px_rgba(27,28,28,0.03)]"
          >
            <header className="mb-6 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-secondary">
                V · Placement
              </p>
              <span
                className="material-symbols-outlined text-secondary"
                aria-hidden
              >
                {isFeatured ? 'star' : 'star_outline'}
              </span>
            </header>

            <div className="space-y-6">
              <PlacementToggle
                label="Best Seller"
                description="Surfaces this piece on the homepage Best Sellers tab."
                checked={isFeatured}
                onChange={setIsFeatured}
              />
              <PlacementToggle
                label="One of One"
                description="Exclusive 1-of-1 archive piece. Only displays in the One of One homepage section (hidden from Shop, New Arrivals, and general catalog)."
                checked={isOneOfOne}
                onChange={setIsOneOfOne}
              />
              <PlacementToggle
                label="Trending"
                description="Adds this piece to the Trending row on the homepage."
                checked={isTrending}
                onChange={setIsTrending}
              />
              <PlacementToggle
                label="New Arrival"
                description="Pins this piece into the New Arrivals section."
                checked={isNewArrival}
                onChange={setIsNewArrival}
              />
              <PlacementToggle
                label="Pre-Order Product"
                description="Flags this product as Pre-Order with estimated delivery date and advance deposit %."
                checked={isPreorder}
                onChange={handleTogglePreorder}
              />

              {isPreorder && (
                <div className="mt-2 border border-amber-500/30 bg-amber-500/5 p-4 space-y-4 rounded-sm">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-1">
                      Estimated Delivery Window
                    </label>
                    <input
                      type="text"
                      value={preorderDispatchWindow}
                      onChange={(e) => handlePreorderWindowChange(e.target.value)}
                      placeholder="e.g. about 5 to 9 weeks (19 Dec to 12 Jan)"
                      className="w-full border-b border-outline-variant/40 bg-transparent py-1.5 text-sm text-on-surface placeholder:text-secondary/50 focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary mb-1">
                      Advance Deposit (BDT)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={preorderDepositPct}
                      onChange={(e) => handlePreorderDepositChange(e.target.value)}
                      placeholder="e.g. 500"
                      className="w-full border-b border-outline-variant/40 bg-transparent py-1.5 text-sm text-on-surface placeholder:text-secondary/50 focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>
              )}
              <PlacementToggle
                label="Hot Product (Fire Icon)"
                description="Displays the animated fire icon beside this product's name."
                checked={isHot}
                onChange={setIsHot}
              />
              <PlacementToggle
                label="Star Badge on Card"
                description="Renders a ★ badge over this product's card in any list."
                checked={showStarBadge}
                onChange={setShowStarBadge}
              />
            </div>
          </section>

          {/* Customer Reviews & Social Proof (disabled for Pre-Order products) */}
          {!isPreorder && (
            <section className="border border-outline-variant/30 bg-surface-container-lowest p-6">
              <header className="mb-4">
                <h3 className="font-headline text-xs font-semibold tracking-widest text-on-surface uppercase">
                  Product Reviews & Proof
                </h3>
                <p className="text-secondary text-xs mt-1">
                  Upload customer review screenshot. 1 real review counts as 10 on storefront.
                </p>
              </header>
              <button
                type="button"
                onClick={() => setReviewModalOpen(true)}
                className="w-full border border-primary/40 bg-primary/5 py-2.5 px-4 text-xs font-bold uppercase tracking-widest text-primary hover:bg-primary/10 transition"
              >
                + Upload Review Screenshot
              </button>
            </section>
          )}

          {/* Submit */}
          <div className="flex flex-col gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 bg-primary px-6 py-3 text-xs font-semibold uppercase tracking-widest text-on-primary transition-opacity duration-300 ease-editorial hover:opacity-90 disabled:opacity-50"
            >
              <span
                className="material-symbols-outlined text-sm"
                aria-hidden
              >
                save
              </span>
              {submitting ? 'Saving...' : 'Save Changes'}
            </button>
            <button
              type="button"
              onClick={() => router.push('/products')}
              className="w-full inline-flex items-center justify-center bg-surface-container-highest px-6 py-3 text-xs font-semibold uppercase tracking-widest text-on-surface border border-outline-variant/15 hover:bg-surface-container-high transition-colors duration-300 ease-editorial"
            >
              Cancel
            </button>
          </div>
        </div>
      </form>

      {/* Variants Section */}
      <section className="mt-12 bg-surface-container-lowest p-8 shadow-[0_20px_40px_rgba(27,28,28,0.03)]">
        <header className="mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-secondary">
              VI · Variants
            </p>
            <h3 className="mt-2 font-headline text-2xl font-semibold uppercase tracking-[0.15em] text-on-surface">
              Sizing & Colorways
            </h3>
            <p className="mt-2 text-[11px] tracking-wide text-secondary">
              {variants.length}{' '}
              {variants.length === 1 ? 'variant' : 'variants'} archived.
            </p>
          </div>
          <span
            className="material-symbols-outlined text-secondary"
            aria-hidden
          >
            inventory_2
          </span>
        </header>

        {/* Existing variants table */}
        {variants.length > 0 && (
          <div className="mb-8 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low/50">
                  <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-[0.2em] text-secondary border-b border-outline-variant/10">
                    Size
                  </th>
                  <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-[0.2em] text-secondary border-b border-outline-variant/10">
                    Color
                  </th>
                  <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-[0.2em] text-secondary border-b border-outline-variant/10">
                    Stock
                  </th>
                  <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-[0.2em] text-secondary border-b border-outline-variant/10">
                    Price
                  </th>
                  <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-[0.2em] text-secondary border-b border-outline-variant/10">
                    SKU
                  </th>
                  <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-[0.2em] text-secondary border-b border-outline-variant/10 text-right">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/10">
                {variants.map((v) => (
                  <tr
                    key={v.id}
                    className="hover:bg-surface-container-low/40 transition-colors duration-300 ease-editorial"
                  >
                    <td className="px-5 py-4 text-sm font-semibold text-on-surface">
                      {v.size ?? (
                        <span className="text-secondary">—</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-sm text-on-surface">
                      <span className="inline-flex items-center gap-2">
                        {v.colorHex && (
                          <span
                            aria-hidden
                            className="inline-block h-3.5 w-3.5 rounded-full border border-outline-variant/30"
                            style={{ backgroundColor: v.colorHex }}
                            title={v.colorHex}
                          />
                        )}
                        {v.color ?? (
                          <span className="text-secondary">—</span>
                        )}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-on-surface">
                          {v.stock}
                        </span>
                        {v.isPreorder && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-800">
                            Preorder{v.preorderDispatchWindow ? ` · ${v.preorderDispatchWindow}` : ''}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-sm text-on-surface">
                      {v.price != null ? (
                        <>
                          <span className="text-secondary">BDT </span>
                          {formatBdt(v.price)}
                        </>
                      ) : (
                        <span className="text-secondary">—</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-[11px] font-mono tracking-tight text-secondary">
                      {v.sku ?? '—'}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setImageEditVariant(v);
                          setImageEditUrls(v.images ?? []);
                        }}
                        className="mr-4 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-secondary hover:text-primary transition-colors duration-300 ease-editorial"
                      >
                        <span
                          className="material-symbols-outlined text-sm"
                          aria-hidden
                        >
                          image
                        </span>
                        Images
                        {v.images && v.images.length ? ` (${v.images.length})` : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmVariantDeleteId(v.id)}
                        className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-secondary hover:text-primary transition-colors duration-300 ease-editorial"
                      >
                        <span
                          className="material-symbols-outlined text-sm"
                          aria-hidden
                        >
                          delete
                        </span>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Additional Variants - using VariantsBuilder */}
        <div className="mt-8">
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-secondary mb-4">
            Add color
          </p>
          <VariantsBuilder
            value={variantsBuilder}
            onChange={setVariantsBuilder}
            token={token}
            showPreorderControls={isPreorder}
            existingVariants={variants.map(v => ({ id: v.id, color: v.color || '', size: v.size || '' }))}
            onDeleteVariant={async (variantId: string) => {
              if (!token) return;
              await adminFetch(`/products/${productId}/variants/${variantId}`, token, {
                method: 'DELETE',
              });
              setVariants(prev => prev.filter(v => v.id !== variantId));
            }}
            onUpdateVariantImages={async (color: string, images: string[]) => {
              if (!token) return;
              await adminFetch<Variant[]>(
                `/products/${productId}/variants-by-color/${encodeURIComponent(color)}`,
                token,
                { method: 'PATCH', body: JSON.stringify({ images }) },
              );
              setVariants(prev =>
                prev.map(v =>
                  (v.color ?? '') === color ? { ...v, images } : v,
                ),
              );
            }}
          />
        </div>
      </section>

      <ConfirmModal
        open={confirmDeleteOpen}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={handleDeleteProduct}
        title="Delete product"
        message="Delete this product? This cannot be undone."
        confirmLabel="Delete"
        tone="danger"
        busy={deleting}
      />

      <ConfirmModal
        open={confirmVariantDeleteId !== null}
        onCancel={() => setConfirmVariantDeleteId(null)}
        onConfirm={handleDeleteVariant}
        title="Delete variant"
        message="Delete this variant? This cannot be undone."
        confirmLabel="Delete"
        tone="danger"
        busy={deletingVariant}
      />

      {imageEditVariant && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => {
            if (!savingImages) setImageEditVariant(null);
          }}
        >
          <div
            className="w-full max-w-lg border border-outline-variant/20 bg-surface-container p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold uppercase tracking-[0.2em] text-on-surface">
              Variant Images
            </h3>
            <p className="mb-4 mt-1 text-[10px] tracking-wide text-secondary">
              Applies to all{' '}
              {imageEditVariant.color
                ? `"${imageEditVariant.color}"`
                : 'same-colour'}{' '}
              variants of this product.
            </p>
            <ImageUploader
              value={imageEditUrls}
              onChange={setImageEditUrls}
              token={token}
              folder="products"
              maxFiles={8}
            />
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setImageEditVariant(null)}
                disabled={savingImages}
                className="px-5 py-2 text-xs font-semibold uppercase tracking-widest text-secondary hover:text-on-surface disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveVariantImages}
                disabled={savingImages}
                className="bg-primary px-6 py-2 text-xs font-semibold uppercase tracking-widest text-on-primary transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {savingImages ? 'Saving...' : 'Save Images'}
              </button>
            </div>
          </div>
        </div>
      )}

      <UploadReviewModal
        isOpen={reviewModalOpen}
        onClose={() => setReviewModalOpen(false)}
        defaultProductId={productId}
        token={token}
      />

      <StatusModal
        open={statusModal.open}
        type={statusModal.type}
        title={statusModal.title}
        message={statusModal.message}
        actionLabel={statusModal.actionLabel}
        onAction={statusModal.onAction}
        onClose={() => setStatusModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
