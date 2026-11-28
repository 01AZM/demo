'use client';

import { useState } from 'react';
import { SheinReviews } from './shein-reviews';

interface ReviewsSectionProps {
  productId: string;
}

export function ReviewsSection({ productId }: ReviewsSectionProps) {
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div id="reviews-section" className="w-full bg-white">
      <SheinReviews productId={productId} refreshKey={refreshKey} />
    </div>
  );
}
