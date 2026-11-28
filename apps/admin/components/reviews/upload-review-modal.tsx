'use client';

import { useState, useEffect, useCallback } from 'react';
import { adminFetch } from '@/lib/api';
import { ImageUploader } from '@/components/image-uploader';
import { X, Star, Upload, Check } from 'lucide-react';

interface ProductOption {
  id: string;
  name: string;
  slug?: string;
}

interface UploadReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  token?: string;
  defaultProductId?: string;
}

export function UploadReviewModal({
  isOpen,
  onClose,
  onSuccess,
  token,
  defaultProductId = '',
}: UploadReviewModalProps) {
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [productId, setProductId] = useState(defaultProductId);
  const [authorName, setAuthorName] = useState('Nusrat Jahan');
  const [rating, setRating] = useState(5);
  const [overallFit, setOverallFit] = useState<'Small' | 'True to Size' | 'Large'>('True to Size');
  const [color, setColor] = useState('');
  const [size, setSize] = useState('');
  const [body, setBody] = useState('');
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [sourceDate, setSourceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [helpfulCount, setHelpfulCount] = useState(12);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Fetch product list when opened
  useEffect(() => {
    if (!isOpen || !token) return;
    let active = true;
    adminFetch<ProductOption[] | { products: ProductOption[] }>('/products/admin/all?limit=250', token)
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : res.products ?? [];
        setProducts(list);
        if (!productId && list.length > 0 && list[0]?.id) {
          setProductId(defaultProductId || list[0].id);
        }
      })
      .catch(() => {
        // Fallback to public products list
        fetch(`${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1'}/products?limit=250`)
          .then((r) => r.json())
          .then((json) => {
            if (!active) return;
            const data = json.data;
            const list = Array.isArray(data) ? data : data?.products ?? [];
            setProducts(list);
            if (!productId && list.length > 0 && list[0]?.id) {
              setProductId(defaultProductId || list[0].id);
            }
          })
          .catch(() => {});
      });

    return () => {
      active = false;
    };
  }, [isOpen, token, defaultProductId, productId]);

  useEffect(() => {
    if (defaultProductId) setProductId(defaultProductId);
  }, [defaultProductId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setError('Admin authorization token is missing.');
      return;
    }
    if (!productId) {
      setError('Please select a product for this review.');
      return;
    }
    if (!body.trim()) {
      setError('Please enter review comment text.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccessMsg('');

    try {
      await adminFetch('/reviews/admin/screenshot', token, {
        method: 'POST',
        body: JSON.stringify({
          productId,
          authorName: authorName.trim() || 'F***s',
          rating: Number(rating) || 5,
          overallFit,
          color: color.trim() || undefined,
          size: size.trim() || undefined,
          body: body.trim(),
          mediaUrls,
          sourceDate: sourceDate ? new Date(sourceDate).toISOString() : new Date().toISOString(),
          helpfulCount: Number(helpfulCount) || 12,
        }),
      });

      setSuccessMsg('Review screenshot published! Count multiplier (1 review = 10 count) applied.');
      setTimeout(() => {
        onSuccess?.();
        onClose();
        setSuccessMsg('');
        setBody('');
        setMediaUrls([]);
      }, 1000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to publish review screenshot');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="relative w-full max-w-2xl rounded-sm bg-surface-container-lowest p-6 shadow-2xl border border-outline-variant/30 my-8">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-outline-variant/20 pb-4 mb-5">
          <div>
            <h3 className="text-base font-bold uppercase tracking-wider text-on-surface">
              Upload Customer Review Screenshot
            </h3>
            <p className="text-xs text-secondary mt-1">
              Upload customer review screenshot, rating, and feedback for any product. 1 real review counts as 10 on storefront.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-secondary hover:text-on-surface p-1 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xs bg-error/10 border border-error/20 p-3 text-xs text-error font-medium">
            {error}
          </div>
        )}

        {successMsg && (
          <div className="mb-4 rounded-xs bg-success/10 border border-success/20 p-3 text-xs text-success font-medium flex items-center gap-2">
            <Check className="h-4 w-4" />
            {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Product Selector */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1">
              Select Product *
            </label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              required
              className="w-full border border-outline-variant/30 rounded-xs bg-surface-container-low px-3 py-2 text-sm text-on-surface focus:outline-hidden focus:border-primary"
            >
              <option value="" disabled>-- Select a Product --</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Screenshot / Photo Uploader */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1">
              Customer Screenshot / Photo(s)
            </label>
            <div className="border border-outline-variant/30 rounded-xs p-3 bg-surface-container-low">
              <ImageUploader
                value={mediaUrls}
                onChange={setMediaUrls}
                token={token}
                folder="reviews"
                maxFiles={4}
              />
            </div>
            <p className="text-[10px] text-secondary mt-1">
              Upload screenshot of review/chat or photo of customer wearing product. Clickable full-size in PDP Shein review section.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Reviewer Name */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1">
                Customer / Reviewer Name *
              </label>
              <input
                type="text"
                required
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="e.g. F***s or Sarah M."
                className="w-full border border-outline-variant/30 rounded-xs bg-surface-container-low px-3 py-2 text-sm text-on-surface focus:outline-hidden focus:border-primary"
              />
            </div>

            {/* Rating */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1">
                Star Rating (1 - 5)
              </label>
              <div className="flex items-center gap-2 pt-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    className="p-1 text-amber-500 hover:scale-110 transition"
                  >
                    <Star
                      className={`h-6 w-6 ${
                        star <= rating ? 'fill-amber-400 text-amber-500' : 'text-outline-variant/40'
                      }`}
                    />
                  </button>
                ))}
                <span className="text-xs font-semibold text-secondary ml-1">{rating} / 5</span>
              </div>
            </div>
          </div>

          {/* Fit & Specs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1">
                Overall Fit
              </label>
              <select
                value={overallFit}
                onChange={(e) => setOverallFit(e.target.value as any)}
                className="w-full border border-outline-variant/30 rounded-xs bg-surface-container-low px-3 py-2 text-xs text-on-surface"
              >
                <option value="True to Size">True to Size (Recommended)</option>
                <option value="Small">Runs Small</option>
                <option value="Large">Runs Large</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1">
                Color Purchased
              </label>
              <input
                type="text"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="e.g. Blue Ambition"
                className="w-full border border-outline-variant/30 rounded-xs bg-surface-container-low px-3 py-2 text-xs text-on-surface"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1">
                Size Purchased
              </label>
              <input
                type="text"
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder="e.g. 32 / XXL"
                className="w-full border border-outline-variant/30 rounded-xs bg-surface-container-low px-3 py-2 text-xs text-on-surface"
              />
            </div>
          </div>

          {/* Comment / Text */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1">
              Review Text / Comment *
            </label>
            <textarea
              required
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="e.g. Love it 😍 Fabric quality is fantastic and fits like a glove!"
              className="w-full border border-outline-variant/30 rounded-xs bg-surface-container-low p-3 text-sm text-on-surface focus:outline-hidden focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            {/* Review Date */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1">
                Review Date
              </label>
              <input
                type="date"
                value={sourceDate}
                onChange={(e) => setSourceDate(e.target.value)}
                className="w-full border border-outline-variant/30 rounded-xs bg-surface-container-low px-3 py-2 text-xs text-on-surface"
              />
            </div>

            {/* Helpful count */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-widest text-secondary mb-1">
                Helpful Likes Count
              </label>
              <input
                type="number"
                min={0}
                value={helpfulCount}
                onChange={(e) => setHelpfulCount(Number(e.target.value) || 0)}
                className="w-full border border-outline-variant/30 rounded-xs bg-surface-container-low px-3 py-2 text-xs text-on-surface"
              />
            </div>
          </div>

          {/* Footer buttons */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-outline-variant/20">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-secondary hover:text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 bg-primary px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-on-primary hover:opacity-90 disabled:opacity-50 transition"
            >
              <Upload className="h-4 w-4" />
              {saving ? 'Publishing...' : 'Publish Screenshot Review'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
