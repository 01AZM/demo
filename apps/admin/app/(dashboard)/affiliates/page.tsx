'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { adminFetch } from '@/lib/api';
import { Banner, EmptyState } from '@/components/admin-ui';

type AffiliateStatus = 'PENDING' | 'APPROVED' | 'PAUSED' | 'REJECTED';
type TabId = 'PARTNERS' | 'COUPONS' | 'COMMISSIONS' | 'PAYOUTS';

interface AffiliateCouponSummary {
  id: string;
  isPaused: boolean;
  discount: {
    id: string;
    code: string;
    type: 'PERCENTAGE' | 'FIXED_AMOUNT' | 'FREE_SHIPPING';
    value: number | string;
    isActive: boolean;
    usedCount: number;
    maxUses: number | null;
    stackable?: boolean;
  };
}

interface PartnerRow {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  socialHandle?: string | null;
  websiteUrl?: string | null;
  referralCode: string;
  status: AffiliateStatus;
  commissionRatePct: number | string;
  payoutMethod?: string | null;
  eligibleProductIds?: string[];
  createdAt: string;
  usedCount?: number;
  totalSales?: number;
  totalCommission?: number;
  coupons?: AffiliateCouponSummary[];
  _count?: { commissions: number; payouts: number };
}

interface CommissionRow {
  id: string;
  attributionSource: string;
  couponCode?: string | null;
  eligibleSubtotal: number | string;
  commissionRatePct: number | string;
  amount: number | string;
  status: 'PENDING' | 'ELIGIBLE' | 'PAID' | 'REVERSED';
  isSelfReferral: boolean;
  notes?: string | null;
  createdAt: string;
  partner: { id: string; name: string; email: string; referralCode: string };
  order: {
    id: string;
    orderNumber: string;
    status: string;
    total: number | string;
    createdAt: string;
  };
}

interface PayoutQueueRow {
  partnerId: string;
  name: string;
  email: string;
  referralCode: string;
  payoutMethod?: string | null;
  eligibleCount: number;
  payableBdt: number;
}

interface PayoutRecord {
  id: string;
  amount: number | string;
  reference: string;
  method: string;
  notes?: string | null;
  paidAt: string;
  partner: { id: string; name: string; email: string; referralCode: string };
}

interface PayoutsResponse {
  payouts: PayoutRecord[];
  queue: PayoutQueueRow[];
}

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

export default function AffiliatesAdminPage() {
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  const [tab, setTab] = useState<TabId>('PARTNERS');
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [commissions, setCommissions] = useState<CommissionRow[]>([]);
  const [payoutsData, setPayoutsData] = useState<PayoutsResponse>({
    payouts: [],
    queue: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [onlySelfReferrals, setOnlySelfReferrals] = useState(false);

  // Partner rate drafts keyed by partner id
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [editingCodeId, setEditingCodeId] = useState<string | null>(null);
  const [codeDraft, setCodeDraft] = useState('');

  // Product scope modal state
  const [productPickerPartner, setProductPickerPartner] = useState<PartnerRow | null>(null);
  const [catalogProducts, setCatalogProducts] = useState<Array<{ id: string; name: string; slug: string; price: number }>>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [savingScope, setSavingScope] = useState(false);

  // Create creator coupon form
  const [couponForm, setCouponForm] = useState({
    partnerId: '',
    code: '',
    type: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED_AMOUNT' | 'FREE_SHIPPING',
    value: '10',
    minOrderAmount: '',
    maxUses: '',
    stackable: false,
  });

  // Atomic payout form
  const [payoutTarget, setPayoutTarget] = useState<PayoutQueueRow | null>(null);
  const [payoutRef, setPayoutRef] = useState('');
  const [payoutMethod, setPayoutMethod] = useState('bKash');
  const [payoutNotes, setPayoutNotes] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add Partner state
  const [addPartnerOpen, setAddPartnerOpen] = useState(false);
  const [creatingPartner, setCreatingPartner] = useState(false);
  const [partnerForm, setPartnerForm] = useState({
    name: '',
    email: '',
    phone: '',
    referralCode: '',
    commissionRatePct: '10',
    socialHandle: '',
    payoutMethod: 'bKash',
    autoApprove: true,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      let pList: PartnerRow[] = [];
      let cList: CommissionRow[] = [];
      let pyRes: PayoutsResponse = { payouts: [], queue: [] };

      // Try local direct API route first
      try {
        const directRes = await fetch('/api/affiliates');
        if (directRes.ok) {
          const directData = await directRes.json();
          if (Array.isArray(directData)) {
            pList = directData;
          }
        }
      } catch {}

      if (token && pList.length === 0) {
        try {
          const [pRows, cRows, py] = await Promise.all([
            adminFetch<PartnerRow[]>('/admin/affiliates/partners', token),
            adminFetch<CommissionRow[]>(
              `/admin/affiliates/commissions${onlySelfReferrals ? '?selfReferral=true' : ''}`,
              token,
            ),
            adminFetch<PayoutsResponse>('/admin/affiliates/payouts', token),
          ]);
          pList = Array.isArray(pRows) ? pRows : [];
          cList = Array.isArray(cRows) ? cRows : [];
          pyRes = py ?? { payouts: [], queue: [] };
        } catch {}
      }

      setPartners(pList);
      setCommissions(cList);
      setPayoutsData(pyRes);

      setRateDrafts((prev) => {
        const next = { ...prev };
        for (const p of pList) {
          if (next[p.id] === undefined) {
            next[p.id] = String(Number(p.commissionRatePct));
          }
        }
        return next;
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load affiliate data');
    } finally {
      setLoading(false);
    }
  }, [token, onlySelfReferrals]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const approvedPartners = useMemo(
    () => partners.filter((p) => p.status === 'APPROVED'),
    [partners],
  );

  const allCoupons = useMemo(
    () =>
      partners.flatMap((p) =>
        (p.coupons ?? []).map((c) => ({
          ...c,
          partnerName: p.name,
          partnerCode: p.referralCode,
        })),
      ),
    [partners],
  );

  const updatePartner = async (
    id: string,
    patch: {
      status?: AffiliateStatus;
      commissionRatePct?: number;
      referralCode?: string;
      eligibleProductIds?: string[];
    },
  ) => {
    setBusyId(id);
    setError('');
    setSuccess('');
    try {
      let directSuccess = false;
      try {
        const directRes = await fetch('/api/affiliates', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ partnerId: id, ...patch }),
        });
        if (directRes.ok) {
          directSuccess = true;
        }
      } catch {}

      if (!directSuccess && token) {
        await adminFetch(`/admin/affiliates/partners/${id}`, token, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
      }
      setSuccess('Partner updated');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update partner');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenProductPicker = async (p: PartnerRow) => {
    setProductPickerPartner(p);
    setSelectedProductIds(Array.isArray(p.eligibleProductIds) ? p.eligibleProductIds : []);
    setProductSearch('');
    if (catalogProducts.length === 0) {
      setLoadingProducts(true);
      try {
        const res = await fetch('/api/products?limit=200');
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json.products)) {
            setCatalogProducts(
              json.products.map((prod: any) => ({
                id: prod.id,
                name: prod.name,
                slug: prod.slug,
                price: Number(prod.price) || 0,
              }))
            );
          }
        }
      } catch {} finally {
        setLoadingProducts(false);
      }
    }
  };

  const handleSaveProductScope = async () => {
    if (!productPickerPartner) return;
    setSavingScope(true);
    try {
      await updatePartner(productPickerPartner.id, {
        eligibleProductIds: selectedProductIds,
      });
      setPartners((prev) =>
        prev.map((p) =>
          p.id === productPickerPartner.id
            ? { ...p, eligibleProductIds: selectedProductIds }
            : p
        )
      );
      setSuccess(
        `Product scope updated for ${productPickerPartner.name}. ${
          selectedProductIds.length === 0
            ? 'Now applicable to ALL products.'
            : `Restricted to ${selectedProductIds.length} selected products.`
        }`
      );
      setProductPickerPartner(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save product scope');
    } finally {
      setSavingScope(false);
    }
  };

  const filteredProducts = useMemo(() => {
    if (!productSearch.trim()) return catalogProducts;
    const q = productSearch.toLowerCase();
    return catalogProducts.filter(
      (p) => p.name.toLowerCase().includes(q) || p.slug.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)
    );
  }, [catalogProducts, productSearch]);

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !couponForm.partnerId || !couponForm.code.trim()) return;
    setBusyId('create-coupon');
    setError('');
    setSuccess('');
    try {
      await adminFetch('/admin/affiliates/coupons', token, {
        method: 'POST',
        body: JSON.stringify({
          partnerId: couponForm.partnerId,
          code: couponForm.code.trim().toUpperCase(),
          type: couponForm.type,
          value: Number(couponForm.value) || 0,
          ...(couponForm.minOrderAmount
            ? { minOrderAmount: Number(couponForm.minOrderAmount) }
            : {}),
          ...(couponForm.maxUses ? { maxUses: Number(couponForm.maxUses) } : {}),
          stackable: couponForm.stackable,
        }),
      });
      setCouponForm((p) => ({ ...p, code: '', minOrderAmount: '', maxUses: '' }));
      setSuccess('Creator coupon created');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create coupon');
    } finally {
      setBusyId(null);
    }
  };

  const toggleCouponPause = async (couponId: string, currentlyPaused: boolean) => {
    if (!token) return;
    setBusyId(couponId);
    setError('');
    try {
      await adminFetch(`/admin/affiliates/coupons/${couponId}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ isPaused: !currentlyPaused }),
      });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update coupon');
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewSelfReferral = async (
    commissionId: string,
    decision: 'APPROVE' | 'REVERSE',
  ) => {
    if (!token) return;
    setBusyId(commissionId);
    setError('');
    setSuccess('');
    try {
      await adminFetch(`/admin/affiliates/commissions/${commissionId}/review`, token, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setSuccess(`Commission ${decision === 'APPROVE' ? 'approved' : 'reversed'}`);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to review commission');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreatePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !payoutTarget || !payoutRef.trim()) return;
    setBusyId(payoutTarget.partnerId);
    setError('');
    setSuccess('');
    try {
      await adminFetch('/admin/affiliates/payouts', token, {
        method: 'POST',
        body: JSON.stringify({
          partnerId: payoutTarget.partnerId,
          reference: payoutRef.trim(),
          method: payoutMethod.trim() || 'bKash',
          ...(payoutNotes.trim() ? { notes: payoutNotes.trim() } : {}),
        }),
      });
      setPayoutTarget(null);
      setPayoutRef('');
      setPayoutNotes('');
      setSuccess('Payout recorded & commissions marked PAID');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to record payout');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API}/admin/affiliates/report/csv`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const csv = await res.text();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `denimisia-affiliates-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'CSV export failed');
    }
  };

  const handleCreatePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingPartner) return;
    setCreatingPartner(true);
    setError('');
    setSuccess('');
    try {
      let created = false;
      let createdId: string | null = null;
      try {
        const directRes = await fetch('/api/affiliates', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            name: partnerForm.name.trim(),
            email: partnerForm.email.trim(),
            phone: partnerForm.phone.trim() || undefined,
            referralCode: partnerForm.referralCode.trim().toUpperCase() || undefined,
            commissionRatePct: Number(partnerForm.commissionRatePct) || 10,
            socialHandle: partnerForm.socialHandle.trim() || undefined,
            payoutMethod: partnerForm.payoutMethod.trim() || undefined,
            autoApprove: partnerForm.autoApprove,
          }),
        });
        if (directRes.ok) {
          created = true;
          const directJson = await directRes.json().catch(() => ({}));
          createdId = directJson?.partner?.id ?? null;
        }
      } catch {}

      if (!created && token) {
        try {
          await adminFetch<PartnerRow>('/admin/affiliates/partners', token, {
            method: 'POST',
            body: JSON.stringify({
              name: partnerForm.name.trim(),
              email: partnerForm.email.trim(),
              phone: partnerForm.phone.trim() || undefined,
              referralCode: partnerForm.referralCode.trim().toUpperCase() || undefined,
              commissionRatePct: Number(partnerForm.commissionRatePct) || 10,
              status: partnerForm.autoApprove ? 'APPROVED' : 'PENDING',
              socialHandle: partnerForm.socialHandle.trim() || undefined,
              payoutMethod: partnerForm.payoutMethod.trim() || undefined,
            }),
          });
        } catch {
          // Fallback: apply + approve
          const applyRes = await fetch(`${API}/affiliate/apply`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: partnerForm.name.trim(),
              email: partnerForm.email.trim(),
              phone: partnerForm.phone.trim() || undefined,
              preferredCode: partnerForm.referralCode.trim().toUpperCase() || undefined,
              socialHandle: partnerForm.socialHandle.trim() || undefined,
              payoutMethod: partnerForm.payoutMethod.trim() || undefined,
            }),
          });
          const applyJson = await applyRes.json();
          if (!applyRes.ok || !applyJson.id) {
            throw new Error(applyJson.message || 'Failed to register partner');
          }
          if (partnerForm.autoApprove) {
            await adminFetch(`/admin/affiliates/partners/${applyJson.id}`, token, {
              method: 'PATCH',
              body: JSON.stringify({
                status: 'APPROVED',
                commissionRatePct: Number(partnerForm.commissionRatePct) || 10,
              }),
            });
          }
        }
      }

      setSuccess(`✓ Partner "${partnerForm.name}" added and approved!`);
      setAddPartnerOpen(false);
      setPartnerForm({
        name: '',
        email: '',
        phone: '',
        referralCode: '',
        commissionRatePct: '10',
        socialHandle: '',
        payoutMethod: 'bKash',
        autoApprove: true,
      });
      await loadAll();
      if (createdId) {
        setCouponForm((prev) => ({ ...prev, partnerId: createdId }));
        setTab('COUPONS');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create partner');
    } finally {
      setCreatingPartner(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-secondary">
            Marketing · Partner Operations
          </p>
          <h2 className="mt-1 font-headline text-3xl font-semibold uppercase tracking-tight text-on-surface">
            Affiliate &amp; Creator Program
          </h2>
          <p className="mt-1 text-xs text-secondary">
            Approve creators, assign commission tiers, manage promo codes, audit self-referrals, and settle payouts.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setAddPartnerOpen(true)}
            className="inline-flex items-center gap-2 bg-primary px-4 py-2 text-xs font-bold uppercase tracking-widest text-on-primary hover:opacity-90 transition-opacity"
          >
            <span className="material-symbols-outlined text-base">person_add</span>
            Add Partner
          </button>
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-2 border border-outline-variant/30 bg-surface-container-lowest px-4 py-2 text-xs font-bold uppercase tracking-widest text-on-surface hover:bg-surface-container"
          >
            <span className="material-symbols-outlined text-base">download</span>
            Export CSV
          </button>
        </div>
      </div>

      {error && <Banner tone="error" message={error} />}
      {success && <Banner tone="success" message={success} />}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-outline-variant/20 pb-3">
        {(
          [
            ['PARTNERS', `Partners (${partners.length})`],
            ['COUPONS', `Creator Coupons (${allCoupons.length})`],
            ['COMMISSIONS', `Commissions (${commissions.length})`],
            ['PAYOUTS', `Payout Queue (${payoutsData.queue.length})`],
          ] as [TabId, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-4 py-2 text-xs font-bold uppercase tracking-widest transition ${
              tab === id
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container-low text-secondary hover:text-on-surface'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-16 text-center text-xs uppercase tracking-widest text-secondary">
          Loading affiliate operations...
        </div>
      ) : tab === 'PARTNERS' ? (
        <div className="overflow-x-auto border border-outline-variant/15 bg-surface-container-lowest">
          {partners.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <span className="material-symbols-outlined text-4xl text-secondary mb-3">handshake</span>
              <p className="text-sm font-bold uppercase tracking-wider text-on-surface">No affiliate partners yet</p>
              <p className="text-xs text-secondary mt-1 max-w-sm">
                Add partners directly from admin or accept applications from creators.
              </p>
              <button
                type="button"
                onClick={() => setAddPartnerOpen(true)}
                className="mt-4 inline-flex items-center gap-2 bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-on-primary hover:opacity-90 transition-opacity"
              >
                <span className="material-symbols-outlined text-base">person_add</span>
                Add First Partner
              </button>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low border-b border-outline-variant/20 text-[10px] font-bold uppercase tracking-widest text-secondary">
                  <th className="px-5 py-4">Partner</th>
                  <th className="px-5 py-4">Referral Code (10% Off)</th>
                  <th className="px-5 py-4">Product Scope</th>
                  <th className="px-5 py-4">Commission %</th>
                  <th className="px-5 py-4">Times Used</th>
                  <th className="px-5 py-4">Sales &amp; Earnings</th>
                  <th className="px-5 py-4">Status</th>
                  <th className="px-5 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/10">
                {partners.map((p) => (
                  <tr key={p.id} className="hover:bg-surface-container-low/40">
                    <td className="px-5 py-4">
                      <p className="text-sm font-semibold text-on-surface">{p.name}</p>
                      <p className="text-xs text-secondary">
                        {p.email}
                        {p.socialHandle ? ` · ${p.socialHandle}` : ''}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      {editingCodeId === p.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={codeDraft}
                            onChange={(e) => setCodeDraft(e.target.value.toUpperCase())}
                            className="w-28 font-mono text-xs uppercase border-b border-primary bg-transparent px-1 py-0.5 text-on-surface outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              void updatePartner(p.id, { referralCode: codeDraft });
                              setEditingCodeId(null);
                            }}
                            className="text-[10px] font-bold uppercase text-primary hover:underline"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCodeId(null)}
                            className="text-[10px] font-bold uppercase text-secondary hover:underline"
                          >
                            ✕
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold uppercase text-on-surface bg-surface-container-high px-2 py-0.5">
                            {p.referralCode}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCodeId(p.id);
                              setCodeDraft(p.referralCode);
                            }}
                            className="text-[10px] text-secondary hover:text-on-surface underline uppercase"
                          >
                            Edit
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        {p.eligibleProductIds && p.eligibleProductIds.length > 0 ? (
                          <span className="inline-block bg-primary/10 text-primary px-2 py-0.5 text-xs font-bold rounded-sm">
                            {p.eligibleProductIds.length} Products
                          </span>
                        ) : (
                          <span className="inline-block bg-surface-container-high text-on-surface px-2 py-0.5 text-xs font-semibold rounded-sm">
                            All Products
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleOpenProductPicker(p)}
                          className="text-[10px] font-bold uppercase tracking-wider text-primary hover:underline"
                        >
                          Select
                        </button>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={50}
                          step={0.5}
                          value={rateDrafts[p.id] ?? String(Number(p.commissionRatePct))}
                          onChange={(e) =>
                            setRateDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          className="w-16 border-b border-outline-variant/30 bg-transparent py-1 text-sm text-on-surface"
                        />
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() =>
                            void updatePartner(p.id, {
                              commissionRatePct: Number(rateDrafts[p.id]) || 0,
                            })
                          }
                          className="text-[10px] font-bold uppercase tracking-wider text-primary hover:underline"
                        >
                          Save
                        </button>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-on-surface">
                      <span className="bg-primary/10 text-primary px-2 py-0.5 rounded-sm font-bold">
                        Used {p.usedCount ?? p._count?.commissions ?? 0} times
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs text-secondary">
                      <p className="font-semibold text-on-surface">৳{(p.totalSales || 0).toLocaleString()}</p>
                      <p className="text-[10px] text-primary">10% Comm: ৳{(p.totalCommission || 0).toLocaleString()}</p>
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-block bg-surface-container-high px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-on-surface">
                        {p.status}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex items-center gap-3">
                        {p.status !== 'APPROVED' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => void updatePartner(p.id, { status: 'APPROVED' })}
                            className="text-[10px] font-bold uppercase tracking-widest text-primary hover:underline"
                          >
                            Approve
                          </button>
                        )}
                        {p.status === 'APPROVED' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => void updatePartner(p.id, { status: 'PAUSED' })}
                            className="text-[10px] font-bold uppercase tracking-widest text-secondary hover:text-on-surface"
                          >
                            Pause
                          </button>
                        )}
                        {p.status === 'PENDING' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => void updatePartner(p.id, { status: 'REJECTED' })}
                            className="text-[10px] font-bold uppercase tracking-widest text-error hover:underline"
                          >
                            Reject
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : tab === 'COUPONS' ? (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateCoupon}
            className="grid grid-cols-1 gap-4 border border-outline-variant/15 bg-surface-container-lowest p-6 md:grid-cols-6"
          >
            <div className="md:col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-secondary">
                  Approved Partner *
                </label>
                <button
                  type="button"
                  onClick={() => setAddPartnerOpen(true)}
                  className="text-[10px] font-bold uppercase tracking-widest text-primary hover:underline flex items-center gap-0.5"
                >
                  <span className="material-symbols-outlined text-[14px]">person_add</span>
                  + Add Partner
                </button>
              </div>
              <select
                required
                value={couponForm.partnerId}
                onChange={(e) => setCouponForm((p) => ({ ...p, partnerId: e.target.value }))}
                className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm text-on-surface"
              >
                <option value="">
                  {approvedPartners.length === 0 ? 'No partners yet — click "+ Add Partner"' : 'Select partner...'}
                </option>
                {approvedPartners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.referralCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-widest text-secondary">
                Code *
              </label>
              <input
                type="text"
                required
                value={couponForm.code}
                onChange={(e) =>
                  setCouponForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))
                }
                placeholder="TANVIR10"
                className="w-full border-b border-outline-variant/30 bg-transparent py-2 font-mono text-sm uppercase text-on-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-widest text-secondary">
                Type
              </label>
              <select
                value={couponForm.type}
                onChange={(e) =>
                  setCouponForm((p) => ({
                    ...p,
                    type: e.target.value as 'PERCENTAGE' | 'FIXED_AMOUNT' | 'FREE_SHIPPING',
                  }))
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm text-on-surface"
              >
                <option value="PERCENTAGE">Percentage</option>
                <option value="FIXED_AMOUNT">Fixed BDT</option>
                <option value="FREE_SHIPPING">Free Ship</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-widest text-secondary">
                Value *
              </label>
              <input
                type="number"
                required
                min={1}
                value={couponForm.value}
                onChange={(e) => setCouponForm((p) => ({ ...p, value: e.target.value }))}
                className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm text-on-surface"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={busyId === 'create-coupon'}
                className="w-full bg-primary px-4 py-2.5 text-xs font-bold uppercase tracking-widest text-on-primary disabled:opacity-50"
              >
                Assign Coupon
              </button>
            </div>
          </form>

          <div className="overflow-x-auto border border-outline-variant/15 bg-surface-container-lowest">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low border-b border-outline-variant/20 text-[10px] font-bold uppercase tracking-widest text-secondary">
                  <th className="px-5 py-4">Code</th>
                  <th className="px-5 py-4">Creator</th>
                  <th className="px-5 py-4">Discount</th>
                  <th className="px-5 py-4">Uses</th>
                  <th className="px-5 py-4">State</th>
                  <th className="px-5 py-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/10">
                {allCoupons.map((c) => (
                  <tr key={c.id}>
                    <td className="px-5 py-4 font-mono text-sm font-bold text-on-surface">
                      {c.discount.code}
                    </td>
                    <td className="px-5 py-4 text-xs text-secondary">
                      {c.partnerName} ({c.partnerCode})
                    </td>
                    <td className="px-5 py-4 text-xs text-on-surface">
                      {c.discount.type === 'PERCENTAGE'
                        ? `${Number(c.discount.value)}%`
                        : c.discount.type === 'FREE_SHIPPING'
                          ? 'Free Shipping'
                          : `BDT ${Number(c.discount.value).toLocaleString()}`}
                    </td>
                    <td className="px-5 py-4 text-xs text-secondary">
                      {c.discount.usedCount} / {c.discount.maxUses ?? '∞'}
                    </td>
                    <td className="px-5 py-4 text-xs uppercase">
                      {c.isPaused || !c.discount.isActive ? 'Paused' : 'Active'}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => void toggleCouponPause(c.id, c.isPaused)}
                        className="text-[10px] font-bold uppercase tracking-widest text-primary hover:underline"
                      >
                        {c.isPaused ? 'Resume' : 'Pause'}
                      </button>
                    </td>
                  </tr>
                ))}
                {allCoupons.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs uppercase tracking-widest text-secondary">
                      No creator coupons assigned yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'COMMISSIONS' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs font-medium text-on-surface">
              <input
                type="checkbox"
                checked={onlySelfReferrals}
                onChange={(e) => setOnlySelfReferrals(e.target.checked)}
              />
              Show flagged self-referrals only
            </label>
          </div>
          <div className="overflow-x-auto border border-outline-variant/15 bg-surface-container-lowest">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low border-b border-outline-variant/20 text-[10px] font-bold uppercase tracking-widest text-secondary">
                  <th className="px-5 py-4">Order</th>
                  <th className="px-5 py-4">Partner</th>
                  <th className="px-5 py-4">Source</th>
                  <th className="px-5 py-4">Eligible BDT</th>
                  <th className="px-5 py-4">Commission</th>
                  <th className="px-5 py-4">Status</th>
                  <th className="px-5 py-4 text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/10">
                {commissions.map((c) => (
                  <tr key={c.id}>
                    <td className="px-5 py-4">
                      <p className="font-mono text-xs font-bold text-on-surface">
                        #{c.order.orderNumber}
                      </p>
                      <p className="text-[11px] text-secondary">{c.order.status}</p>
                    </td>
                    <td className="px-5 py-4 text-xs text-on-surface">
                      {c.partner.name} ({c.partner.referralCode})
                    </td>
                    <td className="px-5 py-4 text-xs text-secondary">
                      {c.attributionSource}
                      {c.couponCode ? ` · ${c.couponCode}` : ''}
                    </td>
                    <td className="px-5 py-4 text-xs text-on-surface">
                      BDT {Number(c.eligibleSubtotal).toLocaleString()}
                    </td>
                    <td className="px-5 py-4 text-xs font-semibold text-on-surface">
                      BDT {Number(c.amount).toLocaleString()} ({Number(c.commissionRatePct)}%)
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-block bg-surface-container-high px-2 py-1 text-[10px] font-bold uppercase">
                        {c.status}
                        {c.isSelfReferral ? ' · SELF-REF' : ''}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      {c.isSelfReferral && c.status !== 'REVERSED' && (
                        <div className="inline-flex gap-3">
                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={() => void handleReviewSelfReferral(c.id, 'APPROVE')}
                            className="text-[10px] font-bold uppercase tracking-wider text-primary hover:underline"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={() => void handleReviewSelfReferral(c.id, 'REVERSE')}
                            className="text-[10px] font-bold uppercase tracking-wider text-error hover:underline"
                          >
                            Reverse
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {commissions.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs uppercase tracking-widest text-secondary">
                      No affiliate commissions recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          <div className="overflow-x-auto border border-outline-variant/15 bg-surface-container-lowest">
            <div className="border-b border-outline-variant/15 bg-surface-container-low px-6 py-4">
              <h3 className="text-xs font-bold uppercase tracking-widest text-on-surface">
                Payable Queue (Eligible Mature Commissions)
              </h3>
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline-variant/15 text-[10px] font-bold uppercase tracking-widest text-secondary">
                  <th className="px-5 py-3">Partner</th>
                  <th className="px-5 py-3">Preferred Method</th>
                  <th className="px-5 py-3">Eligible Orders</th>
                  <th className="px-5 py-3">Payable Amount</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/10">
                {payoutsData.queue.map((q) => (
                  <tr key={q.partnerId}>
                    <td className="px-5 py-4 text-xs font-semibold text-on-surface">
                      {q.name} ({q.referralCode})
                    </td>
                    <td className="px-5 py-4 text-xs text-secondary">
                      {q.payoutMethod ?? 'bKash'}
                    </td>
                    <td className="px-5 py-4 text-xs text-secondary">{q.eligibleCount}</td>
                    <td className="px-5 py-4 text-sm font-bold text-primary">
                      BDT {q.payableBdt.toLocaleString()}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setPayoutTarget(q);
                          setPayoutMethod(q.payoutMethod || 'bKash');
                        }}
                        className="bg-primary px-4 py-1.5 text-[10px] font-bold uppercase tracking-widest text-on-primary"
                      >
                        Record Payout
                      </button>
                    </td>
                  </tr>
                ))}
                {payoutsData.queue.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-xs uppercase tracking-widest text-secondary">
                      No partners currently have eligible unpaid commissions.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {payoutTarget && (
            <form
              onSubmit={handleCreatePayout}
              className="grid grid-cols-1 gap-4 border border-primary/30 bg-surface-container-lowest p-6 md:grid-cols-4"
            >
              <div className="md:col-span-4 flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-widest text-on-surface">
                  Recording Payout for {payoutTarget.name} · BDT{' '}
                  {payoutTarget.payableBdt.toLocaleString()}
                </p>
                <button
                  type="button"
                  onClick={() => setPayoutTarget(null)}
                  className="text-xs text-secondary hover:text-on-surface"
                >
                  Cancel
                </button>
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-widest text-secondary">
                  Method *
                </label>
                <input
                  type="text"
                  required
                  value={payoutMethod}
                  onChange={(e) => setPayoutMethod(e.target.value)}
                  className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm text-on-surface"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-widest text-secondary">
                  Transaction / Reference *
                </label>
                <input
                  type="text"
                  required
                  value={payoutRef}
                  onChange={(e) => setPayoutRef(e.target.value)}
                  placeholder="bKash TrxID / Bank Ref"
                  className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm text-on-surface"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-widest text-secondary">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={payoutNotes}
                  onChange={(e) => setPayoutNotes(e.target.value)}
                  className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm text-on-surface"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={busyId === payoutTarget.partnerId}
                  className="w-full bg-primary px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-on-primary"
                >
                  Confirm &amp; Mark Paid
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto border border-outline-variant/15 bg-surface-container-lowest">
            <div className="border-b border-outline-variant/15 bg-surface-container-low px-6 py-4">
              <h3 className="text-xs font-bold uppercase tracking-widest text-on-surface">
                Completed Payout History
              </h3>
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline-variant/15 text-[10px] font-bold uppercase tracking-widest text-secondary">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Partner</th>
                  <th className="px-5 py-3">Method</th>
                  <th className="px-5 py-3">Reference</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/10">
                {payoutsData.payouts.map((py) => (
                  <tr key={py.id}>
                    <td className="px-5 py-3 text-xs text-secondary">
                      {new Date(py.paidAt).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-3 text-xs text-on-surface">
                      {py.partner.name} ({py.partner.referralCode})
                    </td>
                    <td className="px-5 py-3 text-xs text-secondary">{py.method}</td>
                    <td className="px-5 py-3 font-mono text-xs text-on-surface">{py.reference}</td>
                    <td className="px-5 py-3 text-right text-xs font-bold text-on-surface">
                      BDT {Number(py.amount).toLocaleString()}
                    </td>
                  </tr>
                ))}
                {payoutsData.payouts.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-xs uppercase tracking-widest text-secondary">
                      No payouts recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Partner Modal */}
      {addPartnerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-surface border border-outline-variant/30 max-w-lg w-full max-h-[90vh] overflow-y-auto p-8 shadow-2xl relative">
            <div className="flex items-start justify-between mb-6 pb-4 border-b border-outline-variant/20">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-primary font-bold">
                  Onboard Creator / Influencer
                </span>
                <h3 className="text-xl font-headline font-bold uppercase tracking-wider text-on-surface mt-1">
                  Add Affiliate Partner
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAddPartnerOpen(false)}
                className="text-secondary hover:text-on-surface transition-colors p-1"
                aria-label="Close"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            <form onSubmit={handleCreatePartner} className="space-y-4">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-secondary mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={partnerForm.name}
                  onChange={(e) => setPartnerForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Tanvir Ahmed"
                  className="w-full bg-surface border border-outline-variant/30 py-2 px-3 text-xs text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider text-secondary mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={partnerForm.email}
                  onChange={(e) => setPartnerForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="partner@example.com"
                  className="w-full bg-surface border border-outline-variant/30 py-2 px-3 text-xs text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-secondary mb-1">
                    Referral Code (Optional)
                  </label>
                  <input
                    type="text"
                    value={partnerForm.referralCode}
                    onChange={(e) =>
                      setPartnerForm((p) => ({ ...p, referralCode: e.target.value.toUpperCase() }))
                    }
                    placeholder="e.g. TANVIR (auto if blank)"
                    className="w-full bg-surface border border-outline-variant/30 py-2 px-3 text-xs uppercase font-mono text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-secondary mb-1">
                    Commission (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="80"
                    value={partnerForm.commissionRatePct}
                    onChange={(e) =>
                      setPartnerForm((p) => ({ ...p, commissionRatePct: e.target.value }))
                    }
                    className="w-full bg-surface border border-outline-variant/30 py-2 px-3 text-xs text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-secondary mb-1">
                    Phone / WhatsApp
                  </label>
                  <input
                    type="tel"
                    value={partnerForm.phone}
                    onChange={(e) => setPartnerForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="01XXXXXXXXX"
                    className="w-full bg-surface border border-outline-variant/30 py-2 px-3 text-xs text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-secondary mb-1">
                    Social Handle / Profile
                  </label>
                  <input
                    type="text"
                    value={partnerForm.socialHandle}
                    onChange={(e) =>
                      setPartnerForm((p) => ({ ...p, socialHandle: e.target.value }))
                    }
                    placeholder="@tanvir_lifestyle"
                    className="w-full bg-surface border border-outline-variant/30 py-2 px-3 text-xs text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider text-secondary mb-1">
                  Preferred Payout Method
                </label>
                <select
                  value={partnerForm.payoutMethod}
                  onChange={(e) => setPartnerForm((p) => ({ ...p, payoutMethod: e.target.value }))}
                  className="w-full bg-surface border border-outline-variant/30 py-2 px-3 text-xs text-on-surface focus:outline-none focus:border-primary"
                >
                  <option value="bKash">bKash</option>
                  <option value="Nagad">Nagad</option>
                  <option value="Rocket">Rocket</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>

              <div className="p-3 bg-surface-container-high/40 border border-outline-variant/20 flex items-center justify-between">
                <div>
                  <span className="block text-xs font-bold uppercase tracking-wider text-on-surface">
                    Approve Immediately
                  </span>
                  <span className="block text-[11px] text-secondary">
                    Mark partner as Active so you can assign coupon codes right away.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={partnerForm.autoApprove}
                  onChange={(e) =>
                    setPartnerForm((p) => ({ ...p, autoApprove: e.target.checked }))
                  }
                  className="w-4 h-4 text-primary rounded"
                />
              </div>

              <div className="pt-4 border-t border-outline-variant/20 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setAddPartnerOpen(false)}
                  className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-secondary hover:text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingPartner}
                  className="px-6 py-2.5 bg-primary text-on-primary text-xs font-bold uppercase tracking-widest hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {creatingPartner ? 'Creating...' : 'Create & Approve Partner'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Scope Picker Modal */}
      {productPickerPartner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="bg-surface border border-outline-variant/30 max-w-xl w-full max-h-[85vh] flex flex-col p-6 shadow-2xl relative">
            <div className="flex items-start justify-between pb-4 border-b border-outline-variant/20">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-primary font-bold">
                  Affiliate Product Eligibility
                </span>
                <h3 className="text-lg font-headline font-bold uppercase tracking-wider text-on-surface mt-0.5">
                  Scope Products: {productPickerPartner.name}
                </h3>
                <p className="text-xs text-secondary mt-1">
                  Code: <strong className="font-mono text-on-surface">{productPickerPartner.referralCode}</strong> · If nothing is selected, the promo code applies to <strong className="text-primary">ALL products</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProductPickerPartner(null)}
                className="text-secondary hover:text-on-surface transition-colors p-1"
                aria-label="Close"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Quick action bar */}
            <div className="py-3 flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/15">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedProductIds([])}
                  className={`px-3 py-1 text-xs font-bold uppercase tracking-wider transition ${
                    selectedProductIds.length === 0
                      ? 'bg-primary text-on-primary'
                      : 'border border-outline-variant/30 text-secondary hover:text-on-surface'
                  }`}
                >
                  All Products ({selectedProductIds.length === 0 ? 'Active' : 'Clear'})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedProductIds(catalogProducts.map((p) => p.id))}
                  className="px-3 py-1 text-xs font-bold uppercase tracking-wider border border-outline-variant/30 text-secondary hover:text-on-surface"
                >
                  Select All ({catalogProducts.length})
                </button>
              </div>

              <span className="text-xs font-semibold text-secondary">
                {selectedProductIds.length === 0 ? (
                  <span className="text-primary font-bold">✓ Applicable to All Products</span>
                ) : (
                  <span>{selectedProductIds.length} Products Selected</span>
                )}
              </span>
            </div>

            {/* Search */}
            <div className="py-2.5">
              <input
                type="text"
                placeholder="Search products by title or slug..."
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant/30 py-2 px-3 text-xs text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            {/* Products List */}
            <div className="flex-1 overflow-y-auto divide-y divide-outline-variant/10 border border-outline-variant/15 p-1 my-2 max-h-72">
              {loadingProducts ? (
                <div className="p-8 text-center text-xs text-secondary uppercase tracking-widest">
                  Loading catalog products...
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="p-8 text-center text-xs text-secondary">
                  No products found matching &quot;{productSearch}&quot;
                </div>
              ) : (
                filteredProducts.map((prod) => {
                  const isChecked = selectedProductIds.includes(prod.id);
                  return (
                    <label
                      key={prod.id}
                      className="flex items-center justify-between p-2.5 hover:bg-surface-container-low/50 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedProductIds((prev) => [...prev, prod.id]);
                            } else {
                              setSelectedProductIds((prev) => prev.filter((id) => id !== prod.id));
                            }
                          }}
                          className="w-4 h-4 text-primary rounded"
                        />
                        <div>
                          <p className="text-xs font-semibold text-on-surface">{prod.name}</p>
                          <p className="text-[10px] text-secondary font-mono">ID: {prod.id} · {prod.slug}</p>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-on-surface">৳{prod.price.toLocaleString()}</span>
                    </label>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="pt-4 border-t border-outline-variant/20 flex items-center justify-between">
              <span className="text-[11px] text-secondary">
                {selectedProductIds.length === 0
                  ? 'Promo code will apply to any product at checkout'
                  : `Promo code will ONLY apply to the ${selectedProductIds.length} selected items`}
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setProductPickerPartner(null)}
                  className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-secondary hover:text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveProductScope()}
                  disabled={savingScope}
                  className="px-6 py-2.5 bg-primary text-on-primary text-xs font-bold uppercase tracking-widest hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {savingScope ? 'Saving...' : 'Save Product Scope'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
