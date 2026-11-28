'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { StarRating } from '@/components/ui/star-rating';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

interface ReviewFormProps {
  productId: string;
  onSubmitted: () => void;
}

export function ReviewForm({ productId, onSubmitted }: ReviewFormProps) {
  const { data: session } = useSession();
  const accessToken = (session as any)?.accessToken as string | undefined;

  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  if (!session) {
    return (
      <div className="border border-border px-6 py-8 text-center">
        <p className="mb-3 text-sm text-muted">Share your experience with this product.</p>
        <Link
          href="/login"
          className="text-sm text-ink underline underline-offset-4"
        >
          Sign in to leave a review
        </Link>
      </div>
    );
  }

  if (success) {
    return (
      <div className="border border-success/30 bg-success/5 px-6 py-8 text-center">
        <p className="text-sm text-success">Your review has been submitted. Thank you!</p>
      </div>
    );
  }

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !accessToken) return;
    setUploadingPhoto(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch(`${API}/uploads/review-photo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: formData,
      });
      const json = await res.json();
      const data = json.data ?? json;
      if (!res.ok || !data?.url) {
        setError(json?.message ?? 'Failed to upload photo');
        return;
      }
      setPhotoUrls((prev) => [...prev.slice(0, 2), data.url]);
    } catch {
      setError('Failed to upload review photo.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (rating === 0) {
      setError('Please select a rating');
      return;
    }

    if (body.length < 10) {
      setError('Review must be at least 10 characters');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch(`${API}/reviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          productId,
          rating,
          title: title || undefined,
          body,
          images: photoUrls.length > 0 ? photoUrls : undefined,
        }),
      });

      if (!res.ok) {
        const json = await res.json();
        setError(json.message ?? 'Failed to submit review');
        return;
      }

      setSuccess(true);
      onSubmitted();
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 border border-border p-6">
      <h3 className="text-xs font-semibold uppercase tracking-[0.1em] text-ink">
        Write a Review
      </h3>

      {error && <p className="text-sm text-error">{error}</p>}

      <div>
        <label className="mb-2 block text-xs text-muted">Rating</label>
        <StarRating rating={rating} onRate={setRating} />
      </div>

      <div>
        <label htmlFor="review-title" className="mb-1.5 block text-xs text-muted">
          Title (optional)
        </label>
        <input
          id="review-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full border border-border bg-transparent px-4 py-2.5 text-sm text-ink outline-none transition-colors focus:border-ink"
          placeholder="Summarize your experience"
        />
      </div>

      <div>
        <label htmlFor="review-body" className="mb-1.5 block text-xs text-muted">
          Review
        </label>
        <textarea
          id="review-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          required
          minLength={10}
          rows={4}
          className="w-full resize-none border border-border bg-transparent px-4 py-2.5 text-sm text-ink outline-none transition-colors focus:border-ink"
          placeholder="What did you like or dislike?"
        />
      </div>

      <div>
        <label htmlFor="review-photo" className="mb-1.5 block text-xs text-muted">
          Add photo (optional, up to 3)
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <input
            id="review-photo"
            type="file"
            accept="image/*"
            disabled={uploadingPhoto || photoUrls.length >= 3}
            onChange={handlePhotoUpload}
            className="text-xs text-muted file:mr-3 file:border file:border-border file:bg-transparent file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-ink"
          />
          {uploadingPhoto && <span className="text-xs text-muted">Uploading...</span>}
        </div>
        {photoUrls.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {photoUrls.map((url, idx) => (
              <div key={url} className="relative h-14 w-14 border border-border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={`Upload ${idx + 1}`} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setPhotoUrls((prev) => prev.filter((_, i) => i !== idx))}
                  className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-ink text-[10px] text-paper"
                  aria-label="Remove photo"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={loading || uploadingPhoto}
        className="bg-ink px-8 py-3 text-sm font-semibold uppercase tracking-[0.15em] text-paper transition-colors hover:bg-ink/90 disabled:bg-muted"
      >
        {loading ? 'Submitting...' : 'Submit Review'}
      </button>
    </form>
  );
}
