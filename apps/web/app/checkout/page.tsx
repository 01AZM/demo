'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useCart } from '@/stores/cart';
import { useStorePolicies } from '@/lib/policies';
import { getStoredReferralCode } from '@/components/affiliate/referral-tracker';
// Checkout uses the ৳ glyph (see lib/utils); aliased so call sites stay tidy.
import { formatTaka as formatPrice } from '@/lib/utils';
import {
  trackInitiateCheckout,
  trackPurchase,
  getUserMatchData,
  setUserMatchData,
  getFbpCookie,
  getFbcCookie,
  getOrCreateVisitorId,
} from '@/lib/meta-pixel';
import { trackGa4BeginCheckout, trackGa4Purchase } from '@/lib/analytics/ga4';

interface CheckoutProfile {
  id: string;
  firstName: string;
  lastName: string;
  phones: string[];
}

interface AppliedPromo {
  code: string;
  discountAmount: number;
  freeShipping: boolean;
  isAffiliateCoupon: boolean;
  type?: string;
  value?: number;
  applicableProductIds?: string[];
}

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

export default function CheckoutPage() {
  const { data: session, status } = useSession();
  const { items, total, count, clearCart } = useCart();
  const policies = useStorePolicies();

  const [profile, setProfile] = useState<CheckoutProfile | null>(null);

  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const DIVISIONS = ['Dhaka', 'Barishal', 'Chattogram', 'Khulna', 'Rajshahi', 'Sylhet', 'Rangpur', 'Mymensingh'];
  const [phone, setPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestName, setGuestName] = useState('');
  const [discountCode, setDiscountCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromo | null>(null);
  const [promoError, setPromoError] = useState('');
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [orderPlaced, setOrderPlaced] = useState<{
    id: string;
    orderNumber?: string;
    hasPreorder: boolean;
  } | null>(null);
  const hasTrackedCheckoutRef = useRef(false);

  const isGuest = status === 'unauthenticated';
  const isSignedIn = status === 'authenticated';

  // Fetch profile for signed-in users so we can pre-fill phones[0].
  useEffect(() => {
    if (!isSignedIn) return;
    const accessToken = (session as { accessToken?: string } | null)?.accessToken;
    if (!accessToken) return;

    fetch(`${API}/users/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { success?: boolean; data?: { id?: string; firstName?: string; lastName?: string; phones?: string[] } } | null) => {
        if (json?.success && json.data) {
          const raw = json.data;
          setProfile({
            id: raw.id ?? '',
            firstName: raw.firstName ?? '',
            lastName: raw.lastName ?? '',
            phones: Array.isArray(raw.phones) ? raw.phones : [],
          });
        }
      })
      .catch(() => {
        // Best-effort — checkout still works without the profile.
      });
  }, [isSignedIn, session]);

  // Pre-fill phone from phones[0] when the profile loads (signed-in only).
  // Only sets once: if the user has already typed something, respect that.
  useEffect(() => {
    const first = profile?.phones[0];
    if (first && phone === '') {
      setPhone(first);
    }
  }, [profile, phone]);

  // Pre-fill customer fields from stored match data if available
  useEffect(() => {
    const match = getUserMatchData();
    if (!phone && match.phone) setPhone(match.phone);
    if (!guestName && match.name) setGuestName(match.name);
    if (!guestEmail && match.email) setGuestEmail(match.email);
    if (!city && match.city) setCity(match.city);
    if (!state && match.state) setState(match.state);
  }, []);

  // Client-side phone validation: 10–11 digits (BD mobile format).
  const phoneDigitsOnly = phone.replace(/\D/g, '');
  const isPhoneValid = /^\d{10,11}$/.test(phoneDigitsOnly);

  // Shipping & Promo calculation from live StorePolicies
  const subtotal = total();
  const isDhaka = city.toLowerCase().includes('dhaka');
  const baseShippingCost =
    subtotal >= policies.freeShippingThresholdBdt
      ? 0
      : isDhaka
        ? policies.dhakaShippingBdt
        : policies.outsideDhakaShippingBdt;
  const shippingCost = appliedPromo?.freeShipping ? 0 : baseShippingCost;
  const discountAmount = useMemo(() => {
    if (!appliedPromo) return 0;
    if (appliedPromo.type === 'FREE_SHIPPING') return 0;

    const scopedIds = appliedPromo.applicableProductIds;
    if (Array.isArray(scopedIds) && scopedIds.length > 0) {
      const eligibleItems = items.filter(
        (i) =>
          (i.productId && scopedIds.includes(i.productId)) ||
          (i.productSlug && scopedIds.some((id) => i.productSlug.includes(id))) ||
          (i.productName && scopedIds.some((id) => i.productName.includes(id)))
      );
      const eligibleSubtotal = eligibleItems.reduce(
        (sum, i) => sum + i.price * (i.qty || 1),
        0,
      );
      if (appliedPromo.type === 'PERCENTAGE' && appliedPromo.value) {
        return Math.round((eligibleSubtotal * (appliedPromo.value / 100)) * 100) / 100;
      }
      return Math.min(appliedPromo.discountAmount, eligibleSubtotal);
    }

    if (appliedPromo.type === 'PERCENTAGE' && appliedPromo.value) {
      return Math.round((subtotal * (appliedPromo.value / 100)) * 100) / 100;
    }
    return appliedPromo.discountAmount;
  }, [appliedPromo, items, subtotal]);
  const grandTotal = Math.max(0, subtotal - discountAmount + shippingCost);
  const hasPreorderItems = items.some((i) => i.isPreorder);

  // Sync customer match data (Meta SDK hashes in-browser; zero PII pushed to dataLayer)
  useEffect(() => {
    const customerEmail = guestEmail || (session?.user as { email?: string } | undefined)?.email;
    const customerName = guestName || (session?.user as { name?: string } | undefined)?.name;
    const customerPhone = phone || profile?.phones[0];
    if (customerPhone || customerEmail) {
      setUserMatchData({
        phone: customerPhone || undefined,
        email: customerEmail || undefined,
        name: customerName || undefined,
        city: city || undefined,
        state: state || undefined,
        external_id: (session?.user as { id?: string } | undefined)?.id,
      });
    }
  }, [phone, guestEmail, guestName, city, state, profile, session]);

  // Auto-fill referral promo code if visitor arrived via referral link
  useEffect(() => {
    if (!discountCode && !appliedPromo) {
      const storedRef = getStoredReferralCode();
      if (storedRef) {
        setDiscountCode(storedRef);
      }
    }
  }, [appliedPromo, discountCode]);

  // Fire InitiateCheckout + GA4 begin_checkout once per checkout visit when cart has items
  useEffect(() => {
    if (hasTrackedCheckoutRef.current || items.length === 0) return;
    hasTrackedCheckoutRef.current = true;

    const currentSubtotal = total();
    const initialShipping =
      currentSubtotal >= policies.freeShippingThresholdBdt
        ? 0
        : policies.outsideDhakaShippingBdt;
    const initialGrandTotal = currentSubtotal + initialShipping;

    const cartItems = items.map((item) => ({
      productId: item.productSlug,
      quantity: item.qty,
      price: item.price,
    }));

    const eventId = `ic_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const match = getUserMatchData();
    const externalId =
      (session?.user as { id?: string } | undefined)?.id || match.external_id || getOrCreateVisitorId();
    const userEmail =
      (session?.user as { email?: string } | undefined)?.email ||
      guestEmail.trim() ||
      match.email ||
      undefined;
    const firstName = profile?.firstName || (session?.user as { name?: string } | undefined)?.name?.split(/\s+/)[0] || guestName.trim().split(/\s+/)[0] || match.first_name || undefined;
    const lastName = profile?.lastName || (session?.user as { name?: string } | undefined)?.name?.split(/\s+/).slice(1).join(' ') || guestName.trim().split(/\s+/).slice(1).join(' ') || match.last_name || firstName || undefined;
    const userName = firstName ? `${firstName} ${lastName || ''}`.trim() : match.name;
    const customerPhone = phone || profile?.phones?.[0] || match.phone || undefined;

    trackInitiateCheckout(
      cartItems,
      initialGrandTotal,
      'BDT',
      {
        external_id: externalId,
        email: userEmail,
        phone: customerPhone,
        name: userName,
        first_name: firstName,
        last_name: lastName,
        city: city || 'Dhaka',
        state: state || city || 'Dhaka',
        country: 'BD',
        zip: '1200',
      },
      eventId
    );
    trackGa4BeginCheckout(
      items.map((item, idx) => ({
        item_id: item.productId,
        item_name: item.productName,
        item_variant: `${item.color} / ${item.size}`,
        price: item.price,
        quantity: item.qty,
        index: idx,
      })),
      initialGrandTotal,
      appliedPromo?.code,
      eventId
    );
  }, [items, total, policies.freeShippingThresholdBdt, policies.outsideDhakaShippingBdt, session, appliedPromo?.code]);

  const handleApplyPromo = async () => {
    const trimmed = discountCode.trim().toUpperCase();
    if (!trimmed) return;
    setPromoError('');
    setApplyingPromo(true);
    try {
      const accessToken = (session as { accessToken?: string } | null)?.accessToken;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const isRefCode = trimmed.startsWith('REF-');

      // Extract all candidate product identifiers (IDs, plus numeric codes from name/slug like 21043)
      const candidateProductIds = Array.from(
        new Set(
          items.flatMap((i) => {
            const list = [i.productId];
            const slugNums = i.productSlug?.match(/\d{4,6}/g);
            if (slugNums) list.push(...slugNums);
            const nameNums = i.productName?.match(/\d{4,6}/g);
            if (nameNums) list.push(...nameNums);
            return list.filter(Boolean);
          })
        )
      );

      let json: any = {};
      let isSuccess = false;

      // Try local direct route first
      try {
        const directRes = await fetch('/api/discounts/checkout-validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: trimmed,
            orderAmount: subtotal,
            productIds: candidateProductIds,
            items: items.map((i) => ({
              productId: i.productId,
              productSlug: i.productSlug,
              productName: i.productName,
              price: i.price,
              quantity: i.qty,
            })),
          }),
        });
        if (directRes.ok) {
          json = await directRes.json();
          if (json?.valid || json?.data?.valid) {
            isSuccess = true;
          }
        }
      } catch {}

      if (!isSuccess) {
        // Fallback to external API
        const res = await fetch(`${API}/discounts/checkout-validate`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            code: trimmed,
            orderAmount: subtotal,
            productIds: candidateProductIds,
            items: items.map((i) => ({
              productId: i.productId,
              productSlug: i.productSlug,
              productName: i.productName,
              price: i.price,
              quantity: i.qty,
            })),
          }),
        });
        json = await res.json().catch(() => ({}));
        isSuccess = res.ok && Boolean(json?.data?.valid || json?.valid);
      }
      const isValid = Boolean(json?.valid || json?.data?.valid);
      const data = json.data ? { ...json.data, valid: isValid } : json;

      if (!isSuccess || !isValid) {
        let msg = data?.message ?? data?.reason ?? json?.message;
        const msgStr = typeof msg === 'string' ? msg : '';

        if (
          isRefCode &&
          (data?.reason === 'NOT_ELIGIBLE' ||
            !data?.valid ||
            msgStr.includes('should not exist') ||
            msgStr.includes('not apply') ||
            msgStr.includes('items in your cart') ||
            msgStr.includes('Applicable'))
        ) {
          msg = 'Referral Code is not Applicable for this Product';
        } else if (msgStr.includes('should not exist')) {
          msg = 'Invalid promo code for the selected items.';
        } else if (data?.reason === 'NOT_ELIGIBLE') {
          msg = 'Code does not apply to items in your cart';
        }

        setPromoError(msg || (isRefCode ? 'Referral Code is not Applicable for this Product' : 'Promo code is invalid or expired.'));
        return;
      }
      const promoType = data.type ?? 'FIXED_AMOUNT';
      const promoValue = Number(data.value ?? 0);
      const computedDiscount = Number(data.discountAmount ?? data.amount ?? 0);

      setAppliedPromo({
        code: data.code ?? trimmed,
        type: promoType,
        value: promoValue,
        discountAmount: computedDiscount,
        applicableProductIds: Array.isArray(data.applicableProductIds) && data.applicableProductIds.length > 0 ? data.applicableProductIds : undefined,
        freeShipping: Boolean(data.freeShipping || promoType === 'FREE_SHIPPING'),
        isAffiliateCoupon: Boolean(data.isAffiliateCoupon),
      });
      setDiscountCode(data.code ?? trimmed);
    } catch {
      setPromoError('Could not verify promo code right now.');
    } finally {
      setApplyingPromo(false);
    }
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    setDiscountCode('');
    setPromoError('');
  };

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center pt-24">
        <p className="text-sm text-muted">Loading...</p>
      </div>
    );
  }

  if (count() === 0 && !orderPlaced) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 pt-24">
        <p className="text-sm text-muted">Your cart is empty.</p>
        <Link href="/" className="btn-pill btn-pill-outline !border-ink !text-ink">
          Continue Shopping
        </Link>
      </div>
    );
  }

  if (orderPlaced) {
    const followUpHref = isGuest
      ? `/track-order?order=${orderPlaced.id}`
      : '/account/orders';
    const followUpLabel = isGuest ? 'Track Order' : 'View Orders';
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 pt-24 text-center">
        <h1 className="text-2xl font-medium uppercase tracking-[0.2em] text-ink">
          Order Placed
        </h1>
        <p className="text-sm text-muted">
          Thank you! Your order #
          {orderPlaced.orderNumber ?? orderPlaced.id.slice(-8).toUpperCase()} has
          been placed.
        </p>
        <p className="text-sm text-muted">
          Payment method: Cash on Delivery (COD)
        </p>
        {orderPlaced.hasPreorder && (
          <p className="max-w-md border border-border px-4 py-2 text-xs text-ink">
            This order contains Preorder item(s) and will dispatch according to the item dispatch window.
          </p>
        )}
        {isGuest && (
          <p className="max-w-md text-xs text-muted">
            We&apos;ve sent a confirmation to {guestEmail}. Keep your order
            number — you&apos;ll need it (with your email) to check status.
          </p>
        )}
        <Link
          href={followUpHref}
          className="btn-pill btn-pill-outline !border-ink !text-ink mt-4"
        >
          {followUpLabel}
        </Link>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const accessToken = (session as { accessToken?: string } | null)?.accessToken;

      // Validate BD phone format (10–11 digits) before hitting the API.
      if (!isPhoneValid) {
        setError('Phone number must be 10–11 digits (BD mobile format).');
        setLoading(false);
        return;
      }

      // Validate guest tuple up front. The API also enforces this and the
      // DB has a CHECK constraint, but failing fast in the form is friendlier.
      if (isGuest) {
        if (!guestEmail.trim() || !guestName.trim() || !phone.trim()) {
          setError(
            'Guest checkout needs your email, name, and phone so we can reach you about delivery.',
          );
          setLoading(false);
          return;
        }
      } else if (!accessToken) {
        setError('Session expired. Please sign in again.');
        setLoading(false);
        return;
      }

      // If signed in and the phone differs from the stored phones[0], patch
      // the profile first so the server dedup-prepends it into phones[].
      // This is best-effort — a failure does NOT block the order.
      if (isSignedIn && accessToken && profile) {
        const storedDigits = (profile.phones[0] ?? '').replace(/\D/g, '');
        if (phoneDigitsOnly !== storedDigits) {
          try {
            await fetch(`${API}/users/me`, {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify({
                firstName: profile.firstName,
                lastName: profile.lastName,
                phone: phoneDigitsOnly,
              }),
            });
          } catch {
            // Intentionally silent — profile update failure must not block checkout.
          }
        }
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (!isGuest && accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }

      const referralCode = getStoredReferralCode();
      const promoCodeToSubmit = appliedPromo?.code ?? (discountCode.trim() || undefined);
      const fbp = getFbpCookie();
      const fbc = getFbcCookie();
      const externalId = (session?.user as { id?: string } | undefined)?.id || getOrCreateVisitorId();
      let testEventCode: string | undefined;
      try {
        testEventCode =
          new URL(window.location.href).searchParams.get('test_event_code') ||
          window.sessionStorage.getItem('meta_test_event_code') ||
          undefined;
      } catch {}

      const orderPayload = {
        items: items.map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.qty,
        })),
        shippingAddress: {
          name: isGuest
            ? guestName || undefined
            : session?.user?.name ?? undefined,
          line1: street,
          city,
          state,
          phone,
        },
        ...(isGuest
          ? {
              guestEmail: guestEmail.trim(),
              guestName: guestName.trim(),
              guestPhone: phone.trim(),
            }
          : {}),
        ...(promoCodeToSubmit ? { discountCode: promoCodeToSubmit } : {}),
        ...(referralCode ? { referralCode } : {}),
        ...(externalId ? { externalId } : {}),
        ...(fbp ? { fbp } : {}),
        ...(fbc ? { fbc } : {}),
        ...(testEventCode ? { testEventCode } : {}),
      };

      let json: any = null;
      let orderOk = false;

      // Try local direct route first
      try {
        const directRes = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(orderPayload),
        });
        if (directRes.ok) {
          json = await directRes.json();
          if (json?.success) {
            orderOk = true;
          }
        }
      } catch {}

      if (!orderOk) {
        const { testEventCode: _omitTest, ...apiOrderPayload } = orderPayload as Record<string, unknown>;
        let res = await fetch(`${API}/orders`, {
          method: 'POST',
          headers,
          body: JSON.stringify(apiOrderPayload),
        });
        json = await res.json().catch(() => ({}));
        orderOk = res.ok && Boolean(json?.success);

        // Retry without Meta tracking fields if backend DTO whitelist rejects fbp/fbc
        const errText = JSON.stringify(json || {});
        if (!orderOk && res.status === 400 && errText.includes('should not exist')) {
          const { fbp: _omitFbp, fbc: _omitFbc, ...cleanPayload } = apiOrderPayload;
          res = await fetch(`${API}/orders`, {
            method: 'POST',
            headers,
            body: JSON.stringify(cleanPayload),
          });
          json = await res.json().catch(() => ({}));
          orderOk = res.ok && Boolean(json?.success);
        }
      }

      if (!orderOk) {
        // NestJS validation responses look like
        //   { success: false, error: 'Bad Request', message: '...', details: [...] }
        // We previously only surfaced `json.error` which is always the HTTP-
        // level label ('Bad Request', 'Conflict', etc.). Prefer the actual
        // human-readable validator message so the customer can see which
        // field was wrong.
        const fromDetails =
          Array.isArray(json.details) && json.details.length > 0
            ? String(json.details[0])
            : null;
        const fromMessage =
          typeof json.message === 'string'
            ? json.message
            : Array.isArray(json.message)
              ? String(json.message[0])
              : null;
        const fromError = Array.isArray(json.error)
          ? String(json.error[0])
          : typeof json.error === 'string'
            ? json.error
            : null;
        setError(
          fromDetails ??
            fromMessage ??
            fromError ??
            'Failed to place order',
        );
        return;
      }

      const createdOrderId = String(json.data.id);
      const authoritativeTotal = Number(json.data.total ?? grandTotal);
      const authoritativeShipping = Number(json.data.shippingCost ?? shippingCost);
      const orderItems = items.map((item) => ({
        productId: item.productSlug,
        quantity: item.qty,
        price: item.price,
      }));
      const purchaseEventId = `purchase_${createdOrderId}`;

      const rawFirst = isGuest ? guestName?.split(/\s+/)[0] ?? '' : profile?.firstName || '';
      const rawLast = isGuest ? guestName?.split(/\s+/).slice(1).join(' ') ?? '' : profile?.lastName || '';
      const finalFirst = rawFirst || 'Customer';
      const finalLast = rawLast || rawFirst || 'Customer';
      const finalCity = (city || '').trim() || 'Dhaka';
      const finalState = (state || city || '').trim() || 'Dhaka';

      const purchaseCustomer = {
        email: isGuest ? guestEmail : (session?.user?.email as string | undefined),
        phone,
        first_name: finalFirst,
        last_name: finalLast,
        city: finalCity,
        state: finalState,
        country: 'BD',
        zip: '1200',
        external_id: (session?.user as { id?: string } | undefined)?.id || getOrCreateVisitorId(),
      };
      setUserMatchData(purchaseCustomer);

      const dedupeKey = `denimisia:meta-purchase:${createdOrderId}`;
      let alreadyTracked = false;
      try {
        alreadyTracked = window.sessionStorage.getItem(dedupeKey) === '1';
        if (!alreadyTracked) window.sessionStorage.setItem(dedupeKey, '1');
      } catch {
        // Ignore sessionStorage failures
      }
      if (!alreadyTracked) {
        trackPurchase(createdOrderId, authoritativeTotal, 'BDT', orderItems, purchaseCustomer, purchaseEventId);
      }

      trackGa4Purchase({
        transactionId: String(json.data.orderNumber ?? createdOrderId),
        value: authoritativeTotal,
        shipping: authoritativeShipping,
        coupon: promoCodeToSubmit,
        items: items.map((item, idx) => ({
          item_id: item.productId,
          item_name: item.productName,
          item_variant: `${item.color} / ${item.size}`,
          price: item.price,
          quantity: item.qty,
          index: idx,
        })),
        eventId: purchaseEventId,
      });

      const hadPreorder = items.some((i) => i.isPreorder);
      clearCart();
      setOrderPlaced({
        id: createdOrderId,
        orderNumber: json.data.orderNumber,
        hasPreorder: hadPreorder,
      });
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-6 pb-20 pt-28 lg:px-12">
      <h1 className="mb-10 text-2xl font-medium uppercase tracking-[0.2em] text-ink">
        Checkout
      </h1>

      <div className="grid gap-12 lg:grid-cols-[1fr_400px]">
        {/* Left: Shipping form */}
        <form onSubmit={handleSubmit} id="checkout-form" className="space-y-5">
          {error && <p className="text-sm text-error">{error}</p>}

          {isGuest && (
            <div className="space-y-5 border border-border p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-[0.15em] text-ink">
                  Contact Details
                </h2>
                <Link
                  href="/login"
                  className="text-xs text-muted underline-offset-4 hover:text-ink hover:underline"
                >
                  Have an account? Sign in
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="guest-name"
                    className="mb-1.5 block text-xs text-muted"
                  >
                    Full Name
                  </label>
                  <input
                    id="guest-name"
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    required
                    autoComplete="name"
                    className="w-full border border-border bg-transparent px-4 py-3 text-sm text-ink outline-none focus:border-ink"
                  />
                </div>
                <div>
                  <label
                    htmlFor="guest-email"
                    className="mb-1.5 block text-xs text-muted"
                  >
                    Email
                  </label>
                  <input
                    id="guest-email"
                    type="email"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                    className="w-full border border-border bg-transparent px-4 py-3 text-sm text-ink outline-none focus:border-ink"
                  />
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-muted">
                We&apos;ll send order updates to this email. No password
                required — but creating an account later lets you see your
                full order history in one place.
              </p>
            </div>
          )}

          <h2 className="text-xs font-semibold uppercase tracking-[0.15em] text-ink">
            Shipping Address
          </h2>

          <div>
            <label htmlFor="street" className="mb-1.5 block text-xs text-muted">Street Address</label>
            <input
              id="street"
              type="text"
              value={street}
              onChange={(e) => setStreet(e.target.value)}
              required
              className="w-full border border-border bg-transparent px-4 py-3 text-sm text-ink outline-none focus:border-ink"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="city" className="mb-1.5 block text-xs text-muted">City</label>
              <input
                id="city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                required
                className="w-full border border-border bg-transparent px-4 py-3 text-sm text-ink outline-none focus:border-ink"
              />
            </div>
            <div>
              <label htmlFor="state" className="mb-1.5 block text-xs text-muted">Division/State</label>
              <div className="relative">
                <input
                  id="state"
                  type="text"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  required
                  placeholder="Search division..."
                  list="divisions-list"
                  className="w-full border border-border bg-transparent px-4 py-3 text-sm text-ink outline-none focus:border-ink"
                />
                <datalist id="divisions-list">
                  {DIVISIONS.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="phone" className="mb-1.5 block text-xs text-muted">Phone</label>
            <input
              id="phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
              autoComplete="tel"
              placeholder="01XXXXXXXXX"
              className={`w-full border bg-transparent px-4 py-3 text-sm text-ink outline-none focus:border-ink ${
                phone && !isPhoneValid ? 'border-error' : 'border-border'
              }`}
            />
            {phone && !isPhoneValid && (
              <p className="mt-1 text-[11px] text-error">
                Enter a valid BD phone number (10–11 digits).
              </p>
            )}
          </div>

          <div>
            <label htmlFor="discount" className="mb-1.5 block text-xs text-muted">
              Promo / Creator Code (optional)
            </label>
            <div className="flex gap-2">
              <input
                id="discount"
                type="text"
                value={discountCode}
                disabled={Boolean(appliedPromo)}
                onChange={(e) => {
                  setDiscountCode(e.target.value);
                  setPromoError('');
                }}
                className="flex-1 border border-border bg-transparent px-4 py-3 text-sm uppercase text-ink outline-none focus:border-ink disabled:bg-muted-bg/40"
                placeholder="e.g. WELCOME10"
              />
              {appliedPromo ? (
                <button
                  type="button"
                  onClick={handleRemovePromo}
                  className="border border-border px-5 py-3 text-xs font-semibold uppercase tracking-widest text-ink transition-colors hover:border-ink"
                >
                  Remove
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleApplyPromo}
                  disabled={applyingPromo || !discountCode.trim()}
                  className="bg-ink px-6 py-3 text-xs font-semibold uppercase tracking-widest text-paper transition-opacity hover:opacity-85 disabled:opacity-50"
                >
                  {applyingPromo ? 'Checking...' : 'Apply'}
                </button>
              )}
            </div>
            {promoError && <p className="mt-1.5 text-xs text-error">{promoError}</p>}
            {appliedPromo && (
              <p className="mt-1.5 text-xs text-success">
                Code <strong>{appliedPromo.code}</strong> applied
                {appliedPromo.type === 'PERCENTAGE' && appliedPromo.value
                  ? ` (${appliedPromo.value}% OFF: −${formatPrice(discountAmount)})`
                  : discountAmount > 0
                    ? ` (−${formatPrice(discountAmount)})`
                    : appliedPromo.freeShipping
                      ? ' (Free Shipping)'
                      : ''}
                .
              </p>
            )}
          </div>

          <div className="pt-2">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-ink">Payment Method</p>
            <div className="flex items-center gap-3 border border-ink p-4">
              <div className="flex h-4 w-4 items-center justify-center rounded-full border-2 border-ink">
                <div className="h-2 w-2 rounded-full bg-ink" />
              </div>
              <span className="text-sm text-ink">Cash on Delivery (COD)</span>
            </div>
          </div>
        </form>

        {/* Right: Order summary */}
        <div className="lg:sticky lg:top-28 lg:self-start">
          <div className="border border-border p-6">
            <h2 className="mb-4 text-xs font-semibold uppercase tracking-[0.15em] text-ink">
              Order Summary
            </h2>

            <div className="space-y-4">
              {items.map((item) => (
                <div key={item.variantId} className="flex gap-3">
                  <div className="relative h-16 w-12 flex-shrink-0 overflow-hidden bg-muted-bg">
                    <Image src={item.image} alt={item.productName} fill className="object-cover" sizes="48px" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-ink">{item.productName}</p>
                    <p className="text-xs text-muted">{item.color} / {item.size} &times; {item.qty}</p>
                    {item.isPreorder && (
                      <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink">
                        Preorder
                        {item.preorderDispatchWindow ? ` · Ships ${item.preorderDispatchWindow}` : ''}
                      </p>
                    )}
                  </div>
                  <p className="text-sm text-ink">{formatPrice(item.price * item.qty)}</p>
                </div>
              ))}
            </div>

            {hasPreorderItems && (
              <p className="mt-4 border border-border bg-muted-bg/40 px-3 py-2 text-[11px] text-ink">
                Mixed or preorder items dispatch per item dispatch windows shown above.
              </p>
            )}

            <div className="mt-6 space-y-2 border-t border-border pt-4">
              <div className="flex justify-between text-sm">
                <span className="text-muted">Subtotal</span>
                <span className="text-ink">{formatPrice(subtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-sm text-success">
                  <span>
                    Promo ({appliedPromo?.code}
                    {appliedPromo?.type === 'PERCENTAGE' && appliedPromo.value ? ` · ${appliedPromo.value}%` : ''})
                  </span>
                  <span>−{formatPrice(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm">
                <span className="text-muted">Shipping</span>
                <span className="text-ink">
                  {shippingCost === 0 ? 'Free' : formatPrice(shippingCost)}
                </span>
              </div>
              {shippingCost === 0 && (
                <p className="text-xs text-success">
                  {appliedPromo?.freeShipping
                    ? 'Free shipping applied with promo code'
                    : `Free shipping on orders over ${formatPrice(policies.freeShippingThresholdBdt)}`}
                </p>
              )}
              <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
                <span className="text-ink">Total</span>
                <span className="text-ink">{formatPrice(grandTotal)}</span>
              </div>
            </div>

            <button
              type="submit"
              form="checkout-form"
              disabled={loading || !isPhoneValid}
              className="mt-6 w-full bg-ink py-3.5 text-sm font-semibold uppercase tracking-[0.15em] text-paper transition-colors hover:bg-ink/90 disabled:bg-muted"
            >
              {loading ? 'Placing order...' : `Place Order — ${formatPrice(grandTotal)}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
