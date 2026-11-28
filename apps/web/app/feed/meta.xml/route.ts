import { NextResponse } from 'next/server';
import { getWebDbPool } from '@/lib/db';

export const dynamic = 'force-dynamic';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function GET() {
  try {
    const pool = getWebDbPool();
    const result = await pool.query(`
      SELECT
        p.id,
        p.name,
        p.slug,
        p.description,
        p.price::text AS price,
        p."compareAtPrice"::text AS "compareAtPrice",
        p.images,
        p."featuredColor",
        c.name AS "categoryName",
        COALESCE(SUM(GREATEST(v.stock, 0)), 0) AS "totalStock",
        BOOL_OR(v."isPreorder") AS "hasPreorder",
        ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(TRIM(v.size), '')), NULL) AS sizes,
        ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(TRIM(v.color), '')), NULL) AS colors
      FROM "Product" p
      LEFT JOIN "Category" c ON p."categoryId" = c.id
      LEFT JOIN "ProductVariant" v ON v."productId" = p.id AND v."deletedAt" IS NULL
      WHERE p."isActive" = true
        AND p."deletedAt" IS NULL
      GROUP BY p.id, c.name
      ORDER BY p."createdAt" DESC
    `);

    const siteUrl = 'https://denimisia.com';
    const itemsXml = result.rows
      .filter((row) => row.slug && row.name)
      .map((row) => {
        const images = Array.isArray(row.images) ? (row.images as string[]).filter(Boolean) : [];
        const mainImage = images[0] || `${siteUrl}/opengraph-image`;
        const extraImages = images.slice(1, 5);
        const priceNum = Number(row.price) || 0;
        const compareNum = row.compareAtPrice ? Number(row.compareAtPrice) : 0;
        const inStock = Number(row.totalStock) > 0 || Boolean(row.hasPreorder);
        const availability = inStock ? 'in stock' : 'out of stock';
        const description = (row.description || row.name || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

        const sizes = Array.isArray(row.sizes) ? (row.sizes as string[]).filter(Boolean) : [];
        const colors = Array.isArray(row.colors) ? (row.colors as string[]).filter(Boolean) : [];
        const primarySize = sizes.length > 0 ? sizes.join('/') : '28';
        const primaryColor = row.featuredColor || colors[0] || 'Blue';

        const extraImageTags = extraImages
          .map((img) => `      <g:additional_image_link>${escapeXml(img)}</g:additional_image_link>`)
          .join('\n');

        const salePriceTag =
          compareNum > priceNum
            ? `      <g:price>${compareNum.toFixed(2)} BDT</g:price>\n      <g:sale_price>${priceNum.toFixed(2)} BDT</g:sale_price>`
            : `      <g:price>${priceNum.toFixed(2)} BDT</g:price>`;

        return `    <item>
      <g:id>${escapeXml(row.slug)}</g:id>
      <g:item_group_id>${escapeXml(row.slug)}</g:item_group_id>
      <g:title>${escapeXml(row.name)}</g:title>
      <g:description>${escapeXml(description.slice(0, 5000))}</g:description>
      <g:link>${escapeXml(`${siteUrl}/products/${row.slug}`)}</g:link>
      <g:image_link>${escapeXml(mainImage)}</g:image_link>
${extraImageTags ? `${extraImageTags}\n` : ''}      <g:condition>new</g:condition>
      <g:availability>${availability}</g:availability>
${salePriceTag}
      <g:brand>Denimisia</g:brand>
      <g:size>${escapeXml(primarySize.slice(0, 100))}</g:size>
      <g:color>${escapeXml(String(primaryColor).slice(0, 100))}</g:color>
      <g:gender>female</g:gender>
      <g:age_group>adult</g:age_group>
      <g:google_product_category>Apparel &amp; Accessories &gt; Clothing &gt; Pants &gt; Jeans</g:google_product_category>
      <g:product_type>${escapeXml(row.categoryName || 'Denim')}</g:product_type>
    </item>`;
      })
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">
  <channel>
    <title>Denimisia Product Catalog</title>
    <link>${siteUrl}</link>
    <description>Denimisia official product catalog feed for Meta Commerce Manager</description>
${itemsXml}
  </channel>
</rss>`;

    return new NextResponse(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=300',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate Meta catalog XML feed';
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
