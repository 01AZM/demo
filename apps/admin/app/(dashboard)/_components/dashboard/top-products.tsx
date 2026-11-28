'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';

interface TopProductRow {
  readonly product: {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
    readonly images: readonly string[];
  } | undefined;
  readonly totalSold: number;
  readonly totalRevenue: number;
}

interface TopProductsProps {
  readonly rows: readonly TopProductRow[];
}

export function TopProductsList({ rows }: TopProductsProps) {
  const [showAll, setShowAll] = useState(false);
  const top20 = rows.filter((r) => r.product && r.totalSold >= 1).slice(0, 20);

  if (top20.length === 0) {
    return (
      <p className="py-8 text-center font-body text-xs uppercase tracking-[0.2em] text-secondary">
        No product sales recorded
      </p>
    );
  }

  const initialTop5 = top20.slice(0, 5);
  const remaining15 = top20.slice(5);
  const displayed = showAll ? top20 : initialTop5;

  return (
    <div className="flex flex-col">
      <div className={showAll ? 'max-h-[385px] overflow-y-auto pr-1 transition-all duration-300' : ''}>
        <ul className="divide-y divide-outline-variant/15">
          {displayed.map((row, index) => {
            const p = row.product!;
            const img = p.images[0];
            return (
              <li key={p.id}>
                <Link
                  href={`/products/${p.id}`}
                  className="group flex items-center gap-4 py-3 transition-colors duration-300 ease-editorial"
                >
                  <span className="w-5 text-right font-mono text-xs font-semibold text-secondary">
                    {index + 1}
                  </span>
                  <div className="relative h-14 w-14 flex-shrink-0 overflow-hidden bg-surface-container">
                    {img ? (
                      <Image
                        src={img}
                        alt={p.name}
                        fill
                        sizes="56px"
                        className="object-cover transition-transform duration-300 ease-editorial group-hover:scale-105"
                      />
                    ) : (
                      <span className="material-symbols-outlined flex h-full items-center justify-center text-secondary">
                        inventory_2
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-body text-sm font-semibold text-on-surface group-hover:underline">
                      {p.name}
                    </p>
                    <p className="mt-0.5 text-[10px] uppercase tracking-[0.15em] text-secondary">
                      {row.totalSold} {row.totalSold === 1 ? 'Sale' : 'Sales'}
                    </p>
                  </div>
                  <span
                    className="material-symbols-outlined text-sm text-secondary transition-transform duration-300 ease-editorial group-hover:translate-x-1"
                    aria-hidden
                  >
                    chevron_right
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      {remaining15.length > 0 && (
        <div className="mt-3 border-t border-outline-variant/15 pt-2 text-center">
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="inline-flex items-center gap-1.5 font-body text-xs font-semibold uppercase tracking-[0.15em] text-primary transition-colors hover:text-primary/80"
          >
            <span>{showAll ? 'Show Top 5' : `See More (Remaining ${remaining15.length} Products)`}</span>
            <span className="material-symbols-outlined text-sm">
              {showAll ? 'expand_less' : 'expand_more'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
