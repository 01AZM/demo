import { SITE_URL, brand } from '@/config/brand';
import { commercePolicies } from '@/config/commerce-policies';
import type { JsonLdNode } from './types';

interface VariantLike {
  id?: string;
  sku: string;
  size?: string;
  color?: string;
  price: string | number;
  stock: number;
  images?: string[];
  isPreorder?: boolean;
  preorderLimit?: number | null;
  preorderCount?: number;
}

interface ProductLike {
  id: string;
  slug: string;
  name: string;
  description: string;
  price: string | number;
  compareAtPrice?: string | null;
  images: string[];
  category?: { name: string; slug: string };
  variants?: VariantLike[];
  averageRating?: number | null;
  reviewCount?: number;
  activeCampaign?: {
    discountType: 'PERCENTAGE' | 'FIXED_AMOUNT' | 'FREE_SHIPPING';
    discountValue: number;
    finalPrice: number;
  } | null;
}

function toNumber(v: string | number): number {
  return typeof v === 'number' ? v : Number(v);
}

function applyCampaignToPrice(
  base: number,
  campaign?: ProductLike['activeCampaign'],
): number {
  if (!campaign) return base;
  if (campaign.discountType === 'PERCENTAGE') {
    return Math.max(0, Math.round(base - (base * campaign.discountValue) / 100));
  }
  if (campaign.discountType === 'FIXED_AMOUNT') {
    return Math.max(0, base - campaign.discountValue);
  }
  return base;
}

function availability(
  stock: number,
  isPreorder?: boolean,
  preorderLimit?: number | null,
  preorderCount?: number,
): string {
  if (stock > 0) return 'https://schema.org/InStock';
  if (
    isPreorder &&
    (preorderLimit == null || (preorderCount ?? 0) < preorderLimit)
  ) {
    return 'https://schema.org/PreOrder';
  }
  return 'https://schema.org/OutOfStock';
}

function offerShippingDetails(priceBdt: number): JsonLdNode {
  const { shipping, delivery } = commercePolicies;
  const isFree = priceBdt >= shipping.freeShippingMinBdt;
  return {
    '@context': 'https://schema.org',
    '@type': 'OfferShippingDetails',
    shippingRate: {
      '@type': 'MonetaryAmount',
      value: isFree ? 0 : shipping.flatRateBdt,
      currency: shipping.currency,
    },
    shippingDestination: {
      '@type': 'DefinedRegion',
      addressCountry: shipping.destinationCountry,
    },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: {
        '@type': 'QuantitativeValue',
        minValue: delivery.handlingMinDays,
        maxValue: delivery.handlingMaxDays,
        unitCode: 'DAY',
      },
      transitTime: {
        '@type': 'QuantitativeValue',
        minValue: delivery.transitMinDays,
        maxValue: delivery.transitMaxDays,
        unitCode: 'DAY',
      },
    },
  };
}

function merchantReturnPolicy(): JsonLdNode {
  const { returnWindow, returnMethod, returnFees, returnPolicyCountry } =
    commercePolicies;
  return {
    '@context': 'https://schema.org',
    '@type': 'MerchantReturnPolicy',
    applicableCountry: returnPolicyCountry,
    returnPolicyCategory:
      'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: returnWindow.value,
    returnMethod: `https://schema.org/${returnMethod}`,
    returnFees: `https://schema.org/${returnFees}`,
  };
}

function buildOffer(
  product: ProductLike,
  variantPrice: number,
  variantSku: string | undefined,
  variantStock: number,
  variant?: Pick<VariantLike, 'color' | 'isPreorder' | 'preorderLimit' | 'preorderCount'>,
): JsonLdNode {
  const colorQuery = variant?.color ? `?color=${encodeURIComponent(variant.color)}` : '';
  return {
    '@context': 'https://schema.org',
    '@type': 'Offer',
    url: `${SITE_URL}/products/${product.slug}${colorQuery}`,
    price: variantPrice.toFixed(2),
    priceCurrency: 'BDT',
    availability: availability(
      variantStock,
      variant?.isPreorder,
      variant?.preorderLimit,
      variant?.preorderCount,
    ),
    itemCondition: 'https://schema.org/NewCondition',
    sku: variantSku ?? undefined,
    seller: { '@id': `${SITE_URL}/#organization` },
    shippingDetails: offerShippingDetails(variantPrice),
    hasMerchantReturnPolicy: merchantReturnPolicy(),
  };
}

/**
 * Product + ProductGroup + Offer JSON-LD. Emits one `ProductGroup` per product
 * with `hasVariant[]` when variants differ in price/size/color. Otherwise
 * falls back to a single `Product` with aggregated Offer.
 */
export function productJsonLd(product: ProductLike): JsonLdNode {
  const variants = product.variants ?? [];
  const totalStock = variants.reduce((sum, v) => sum + (v.stock ?? 0), 0);
  const anyPreorderAvailable = variants.some(
    (v) =>
      v.stock <= 0 &&
      v.isPreorder &&
      (v.preorderLimit == null || (v.preorderCount ?? 0) < v.preorderLimit),
  );
  const basePrice = toNumber(product.price);

  const rating =
    product.reviewCount && product.reviewCount > 0 && product.averageRating
      ? {
          '@type': 'AggregateRating',
          ratingValue: product.averageRating,
          reviewCount: product.reviewCount,
          bestRating: 5,
          worstRating: 1,
        }
      : undefined;

  // Single-variant product → plain Product.
  if (variants.length <= 1) {
    const single = variants[0];
    const effectivePrice = applyCampaignToPrice(
      single ? toNumber(single.price) : basePrice,
      product.activeCampaign,
    );
    return {
      '@context': 'https://schema.org',
      '@type': 'Product',
      '@id': `${SITE_URL}/products/${product.slug}#product`,
      productID: product.slug,
      name: product.name,
      description: product.description,
      image: product.images,
      sku: single?.sku ?? product.slug,
      brand: { '@type': 'Brand', name: brand.displayName },
      category: product.category?.name,
      offers: buildOffer(
        product,
        effectivePrice,
        single?.sku,
        single?.stock ?? (totalStock || 1),
        single,
      ),
      aggregateRating: rating,
    };
  }

  // Multi-variant → ProductGroup + hasVariant[].
  const variantPrices: number[] = [];
  const variantNodes = variants.map((v) => {
    const rawP = toNumber(v.price ?? basePrice);
    const effectiveP = applyCampaignToPrice(rawP, product.activeCampaign);
    if (!Number.isNaN(effectiveP)) variantPrices.push(effectiveP);
    return {
      '@type': 'Product',
      '@id': `${SITE_URL}/products/${product.slug}#variant-${v.id ?? v.sku}`,
      name: [product.name, v.color, v.size].filter(Boolean).join(' — '),
      sku: v.sku,
      image: v.images && v.images.length > 0 ? v.images : product.images,
      color: v.color,
      size: v.size,
      offers: buildOffer(product, effectiveP, v.sku, v.stock, v),
    };
  });

  const lowPrice = variantPrices.length ? Math.min(...variantPrices) : applyCampaignToPrice(basePrice, product.activeCampaign);
  const highPrice = variantPrices.length ? Math.max(...variantPrices) : lowPrice;

  return {
    '@context': 'https://schema.org',
    '@type': 'ProductGroup',
    '@id': `${SITE_URL}/products/${product.slug}#group`,
    productGroupID: product.slug,
    productID: product.slug,
    name: product.name,
    description: product.description,
    image: product.images,
    brand: { '@type': 'Brand', name: brand.displayName },
    category: product.category?.name,
    variesBy: [
      ...(variants.some((v) => v.color) ? ['https://schema.org/color'] : []),
      ...(variants.some((v) => v.size) ? ['https://schema.org/size'] : []),
    ],
    hasVariant: variantNodes,
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: 'BDT',
      lowPrice: lowPrice.toFixed(2),
      highPrice: highPrice.toFixed(2),
      offerCount: variants.length,
      availability: availability(totalStock, anyPreorderAvailable),
    },
    aggregateRating: rating,
  };
}
