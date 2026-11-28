'use client';

import { useEffect, useState, useCallback } from 'react';
import { useSession, signIn, signOut } from 'next-auth/react';
import Link from 'next/link';
import { Check, Copy, Tag, TrendingUp, Users, DollarSign, Wallet, Edit3, ArrowRight, LogOut } from 'lucide-react';
import { formatPrice } from '@/lib/utils';

interface AttributedOrder {
  id: string;
  orderNumber: string;
  createdAt: string;
  subtotal: number;
  discount: number;
  commission: number;
  status: string;
}

interface PartnerProfile {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  socialHandle?: string | null;
  referralCode: string;
  status: string;
  commissionRatePct: number;
  payoutMethod: string;
  payoutAccount?: string;
  createdAt: string;
}

interface PartnerStats {
  usedCount: number;
  totalSales: number;
  totalCommission: number;
  orderCount: number;
}

export default function AffiliatePage() {
  const { data: session, status: authStatus } = useSession();
  const [partner, setPartner] = useState<PartnerProfile | null>(null);
  const [stats, setStats] = useState<PartnerStats>({
    usedCount: 0,
    totalSales: 0,
    totalCommission: 0,
    orderCount: 0,
  });
  const [orders, setOrders] = useState<AttributedOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Edit custom referral code
  const [editingCode, setEditingCode] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [savingCode, setSavingCode] = useState(false);

  // Unauthenticated Auth tabs
  const [authTab, setAuthTab] = useState<'login' | 'register'>('register');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginSubmitting, setLoginSubmitting] = useState(false);

  // Registration form
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regSocialHandle, setRegSocialHandle] = useState('');
  const [regPreferredCode, setRegPreferredCode] = useState('');
  const [regPayoutMethod, setRegPayoutMethod] = useState('bKash');
  const [regPayoutAccount, setRegPayoutAccount] = useState('');
  const [regSubmitting, setRegSubmitting] = useState(false);

  const loadAffiliateData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/affiliate');
      if (res.status === 401) {
        setPartner(null);
        return;
      }
      if (!res.ok) throw new Error('Failed to load affiliate details');
      const data = await res.json();
      if (data.authenticated && data.partner) {
        setPartner(data.partner);
        setNewCode(data.partner.referralCode);
        setStats(data.stats || { usedCount: 0, totalSales: 0, totalCommission: 0, orderCount: 0 });
        setOrders(data.orders || []);
      }
    } catch {
      setError('Could not connect to affiliate database. Please refresh.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authStatus === 'authenticated') {
      void loadAffiliateData();
    } else if (authStatus === 'unauthenticated') {
      setLoading(false);
    }
  }, [authStatus, loadAffiliateData]);

  const copyText = (text: string, key: string) => {
    if (typeof navigator === 'undefined') return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginEmail || !loginPassword) return;
    setError('');
    setLoginSubmitting(true);
    try {
      const result = await signIn('credentials', {
        redirect: false,
        email: loginEmail.trim().toLowerCase(),
        password: loginPassword,
      });
      if (result?.error) {
        setError('Invalid email or password.');
      } else {
        await loadAffiliateData();
      }
    } catch {
      setError('Sign in failed. Please try again.');
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regEmail || !regPassword) return;
    setError('');
    setRegSubmitting(true);
    try {
      const res = await fetch('/api/affiliate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: regFirstName.trim(),
          lastName: regLastName.trim(),
          email: regEmail.trim(),
          password: regPassword,
          socialHandle: regSocialHandle.trim(),
          preferredCode: regPreferredCode.trim().toUpperCase(),
          payoutMethod: regPayoutMethod,
          payoutAccount: regPayoutAccount.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Registration failed');
      }

      // Automatically sign in
      const signInResult = await signIn('credentials', {
        redirect: false,
        email: regEmail.trim().toLowerCase(),
        password: regPassword,
      });

      if (signInResult?.error) {
        setAuthTab('login');
        setLoginEmail(regEmail);
        setSuccess('Account created successfully! Please sign in.');
      } else {
        await loadAffiliateData();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setRegSubmitting(false);
    }
  };

  const handleUpdateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim()) return;
    setSavingCode(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch('/api/affiliate', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referralCode: newCode.trim().toUpperCase(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to update code');
      setSuccess(`✓ Referral code updated to ${data.referralCode}!`);
      setEditingCode(false);
      await loadAffiliateData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSavingCode(false);
    }
  };

  if (authStatus === 'loading' || loading) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center pt-24">
        <p className="text-xs uppercase tracking-[0.25em] text-muted">Loading Affiliate Portal...</p>
      </div>
    );
  }

  // ─── Unauthenticated Auth & Info View ───
  if (authStatus === 'unauthenticated' || !partner) {
    return (
      <div className="mx-auto max-w-4xl px-6 pb-24 pt-32">
        {/* Banner */}
        <div className="text-center mb-12">
          <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-accent">
            Denimisia Partner Program
          </p>
          <h1 className="mt-3 text-3xl font-black uppercase tracking-tight text-ink md:text-5xl">
            Give 10% Off. Earn 10% Cash.
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-muted">
            Share your unique referral code with your audience. Your followers get <strong className="text-ink">10% OFF</strong> on all Denimisia products, and you earn <strong className="text-ink">10% commission</strong> on every single purchase made with your code.
          </p>
        </div>

        {session?.user && (
          <div className="mb-8 flex items-center justify-between border border-border bg-muted-bg/30 px-5 py-3 text-xs max-w-md mx-auto">
            <span>
              Signed in as <strong className="text-ink">{session.user.email}</strong>
            </span>
            <button
              type="button"
              onClick={async () => {
                await signOut({ callbackUrl: '/affiliate' });
              }}
              className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-error hover:underline text-[11px]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        )}

        {error && (
          <div className="mb-8 border border-error/40 bg-error/5 px-4 py-3 text-sm text-error text-center">
            {error}
          </div>
        )}
        {success && (
          <div className="mb-8 border border-primary/40 bg-primary/5 px-4 py-3 text-sm text-primary text-center">
            {success}
          </div>
        )}

        {/* Tabbed Auth Container */}
        <div className="mx-auto max-w-md border border-border bg-paper p-8 shadow-sm">
          <div className="flex border-b border-border mb-6">
            <button
              type="button"
              onClick={() => { setAuthTab('register'); setError(''); }}
              className={`flex-1 pb-3 text-xs font-bold uppercase tracking-widest transition-colors ${
                authTab === 'register' ? 'border-b-2 border-ink text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              Join as Partner
            </button>
            <button
              type="button"
              onClick={() => { setAuthTab('login'); setError(''); }}
              className={`flex-1 pb-3 text-xs font-bold uppercase tracking-widest transition-colors ${
                authTab === 'login' ? 'border-b-2 border-ink text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              Partner Sign In
            </button>
          </div>

          {authTab === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-muted mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="partner@example.com"
                  className="w-full border border-border bg-transparent px-4 py-2.5 text-sm text-ink outline-none focus:border-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-medium uppercase tracking-wider text-muted mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full border border-border bg-transparent px-4 py-2.5 text-sm text-ink outline-none focus:border-ink"
                />
              </div>
              <button
                type="submit"
                disabled={loginSubmitting}
                className="w-full bg-ink py-3 text-xs font-bold uppercase tracking-widest text-paper hover:opacity-90 disabled:opacity-50 transition-opacity"
              >
                {loginSubmitting ? 'Signing In...' : 'Sign In to Profile'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-muted mb-1">
                    First Name
                  </label>
                  <input
                    type="text"
                    required
                    value={regFirstName}
                    onChange={(e) => setRegFirstName(e.target.value)}
                    placeholder="Sarah"
                    className="w-full border border-border bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-ink"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-muted mb-1">
                    Last Name
                  </label>
                  <input
                    type="text"
                    value={regLastName}
                    onChange={(e) => setRegLastName(e.target.value)}
                    placeholder="Khan"
                    className="w-full border border-border bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-ink"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-muted mb-1">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="sarah@example.com"
                  className="w-full border border-border bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-ink"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-muted mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full border border-border bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-ink"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-muted mb-1">
                  Preferred 10% Referral Code (Optional)
                </label>
                <input
                  type="text"
                  value={regPreferredCode}
                  onChange={(e) => setRegPreferredCode(e.target.value.toUpperCase())}
                  placeholder="e.g. SARAH10"
                  className="w-full border border-border bg-transparent px-3 py-2 text-sm font-mono uppercase text-ink outline-none focus:border-ink"
                />
                <p className="mt-1 text-[10px] text-muted">Leave blank to auto-generate from your name.</p>
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-muted mb-1">
                  Instagram / TikTok / Social Handle
                </label>
                <input
                  type="text"
                  value={regSocialHandle}
                  onChange={(e) => setRegSocialHandle(e.target.value)}
                  placeholder="@sarahstyle"
                  className="w-full border border-border bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-ink"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-muted mb-1">
                    Payout Method
                  </label>
                  <select
                    value={regPayoutMethod}
                    onChange={(e) => setRegPayoutMethod(e.target.value)}
                    className="w-full border border-border bg-paper px-2 py-2 text-sm text-ink outline-none focus:border-ink"
                  >
                    <option value="bKash">bKash</option>
                    <option value="Nagad">Nagad</option>
                    <option value="Bank">Bank Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-muted mb-1">
                    Account / Number
                  </label>
                  <input
                    type="text"
                    value={regPayoutAccount}
                    onChange={(e) => setRegPayoutAccount(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full border border-border bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-ink"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={regSubmitting}
                className="w-full mt-2 bg-ink py-3 text-xs font-bold uppercase tracking-widest text-paper hover:opacity-90 disabled:opacity-50 transition-opacity"
              >
                {regSubmitting ? 'Creating Profile...' : 'Get My 10% Referral Code'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // ─── Authenticated Affiliate Partner Dashboard ───
  const refCode = partner.referralCode;
  const refLink = typeof window !== 'undefined'
    ? `${window.location.origin}/?ref=${refCode}`
    : `https://denimisia.com/?ref=${refCode}`;

  return (
    <div className="mx-auto max-w-5xl px-6 pb-24 pt-32">
      {/* Top Header */}
      <div className="mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-6">
        <div>
          <span className="inline-block bg-ink text-paper px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest mb-2">
            Affiliate Partner Active
          </span>
          <h1 className="text-3xl font-black uppercase tracking-tight text-ink md:text-4xl">
            Welcome, {partner.name}
          </h1>
          <p className="mt-1 text-xs text-muted">
            Partner Email: {partner.email} {partner.socialHandle ? `· ${partner.socialHandle}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={async () => {
              await signOut({ callbackUrl: '/affiliate' });
            }}
            className="inline-flex items-center gap-2 border border-red-600/40 bg-red-50 text-red-700 px-4 py-2 text-xs font-bold uppercase tracking-widest hover:bg-red-100 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            Logout
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-6 border border-error/40 bg-error/5 px-4 py-3 text-sm text-error">
          {error}
        </div>
      )}
      {success && (
        <div className="mb-6 border border-primary/40 bg-primary/5 px-4 py-3 text-sm text-primary">
          {success}
        </div>
      )}

      {/* Hero: 10% Offer & Referral Codes */}
      <div className="mb-10 bg-muted-bg/50 border border-border p-6 md:p-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="bg-primary/10 text-primary font-bold px-2 py-0.5 text-xs uppercase tracking-wider">
                10% OFF OFFER CODE
              </span>
              <span className="text-xs text-muted">Followers get 10% off · You get 10% commission</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-3xl font-black text-ink tracking-wider">
                {refCode}
              </span>
              <button
                type="button"
                onClick={() => setEditingCode(!editingCode)}
                className="inline-flex items-center gap-1 text-xs text-secondary hover:text-ink underline"
              >
                <Edit3 size={13} />
                {editingCode ? 'Cancel' : 'Change Code'}
              </button>
            </div>
            <p className="mt-2 font-mono text-xs text-muted break-all">
              {refLink}
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => copyText(refCode, 'code')}
              className="inline-flex items-center gap-2 bg-ink px-6 py-3 text-xs font-bold uppercase tracking-widest text-paper hover:opacity-90 transition-opacity"
            >
              {copiedKey === 'code' ? <Check size={14} /> : <Tag size={14} />}
              {copiedKey === 'code' ? 'Copied Code' : 'Copy 10% Code'}
            </button>
            <button
              type="button"
              onClick={() => copyText(refLink, 'link')}
              className="inline-flex items-center gap-2 border border-ink px-6 py-3 text-xs font-bold uppercase tracking-widest text-ink hover:bg-ink hover:text-paper transition-colors"
            >
              {copiedKey === 'link' ? <Check size={14} /> : <Copy size={14} />}
              {copiedKey === 'link' ? 'Copied Link' : 'Copy Referral Link'}
            </button>
          </div>
        </div>

        {/* Change Referral Code Form */}
        {editingCode && (
          <form onSubmit={handleUpdateCode} className="mt-6 pt-6 border-t border-border flex flex-col sm:flex-row items-center gap-3">
            <input
              type="text"
              required
              value={newCode}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              placeholder="e.g. SUMMER10"
              className="w-full sm:w-64 border border-border bg-paper px-4 py-2.5 text-sm font-mono uppercase text-ink outline-none focus:border-ink"
            />
            <button
              type="submit"
              disabled={savingCode || !newCode.trim()}
              className="w-full sm:w-auto bg-ink px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-paper hover:opacity-90 disabled:opacity-50"
            >
              {savingCode ? 'Saving...' : 'Save New Code'}
            </button>
          </form>
        )}
      </div>

      {/* Real-time Usage & Earnings Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10">
        <div className="border border-border p-6 bg-paper">
          <div className="flex items-center justify-between text-muted mb-2">
            <span className="text-[10px] font-bold uppercase tracking-widest">Times Used</span>
            <Users size={16} />
          </div>
          <p className="text-3xl font-black text-ink">{stats.usedCount}</p>
          <p className="text-[11px] text-muted mt-1">
            {stats.usedCount === 1 ? '1 person used your code' : `${stats.usedCount} people used your code`}
          </p>
        </div>

        <div className="border border-border p-6 bg-paper">
          <div className="flex items-center justify-between text-muted mb-2">
            <span className="text-[10px] font-bold uppercase tracking-widest">Total Sales</span>
            <TrendingUp size={16} />
          </div>
          <p className="text-3xl font-black text-ink">{formatPrice(stats.totalSales)}</p>
          <p className="text-[11px] text-muted mt-1">Purchases generated</p>
        </div>

        <div className="border border-border p-6 bg-paper">
          <div className="flex items-center justify-between text-muted mb-2">
            <span className="text-[10px] font-bold uppercase tracking-widest">Your 10% Commission</span>
            <DollarSign size={16} />
          </div>
          <p className="text-3xl font-black text-primary">{formatPrice(stats.totalCommission)}</p>
          <p className="text-[11px] text-muted mt-1">Earnings accrued</p>
        </div>

        <div className="border border-border p-6 bg-paper">
          <div className="flex items-center justify-between text-muted mb-2">
            <span className="text-[10px] font-bold uppercase tracking-widest">Payout Details</span>
            <Wallet size={16} />
          </div>
          <p className="text-lg font-bold text-ink">{partner.payoutMethod || 'bKash'}</p>
          <p className="text-xs font-mono text-muted mt-1">
            {partner.payoutAccount || 'Not set'}
          </p>
        </div>
      </div>

      {/* Attributed Orders History */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-ink">
            Orders Attributed to Your Code ({orders.length})
          </h2>
          <span className="text-xs text-muted">
            Track whenever someone checks out with code <strong className="font-mono text-ink">{refCode}</strong>
          </span>
        </div>

        {orders.length === 0 ? (
          <div className="border border-border p-12 text-center bg-paper">
            <Tag size={28} className="mx-auto text-muted mb-2" />
            <p className="text-sm font-bold uppercase tracking-wider text-ink">No purchases using your code yet</p>
            <p className="text-xs text-muted mt-1 max-w-sm mx-auto">
              Share your code <span className="font-mono font-bold text-ink">{refCode}</span> on Instagram, TikTok, or YouTube to start earning 10% commission on every order!
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-border bg-paper">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted-bg/40 uppercase tracking-widest text-muted">
                <tr>
                  <th className="px-5 py-3.5">Order Number</th>
                  <th className="px-5 py-3.5">Date</th>
                  <th className="px-5 py-3.5">Order Value</th>
                  <th className="px-5 py-3.5">10% Follower Discount</th>
                  <th className="px-5 py-3.5">Your 10% Commission</th>
                  <th className="px-5 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {orders.map((o) => (
                  <tr key={o.id} className="hover:bg-muted-bg/20">
                    <td className="px-5 py-4 font-mono font-bold text-ink">{o.orderNumber}</td>
                    <td className="px-5 py-4 text-muted">
                      {new Date(o.createdAt).toLocaleDateString('en-BD', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </td>
                    <td className="px-5 py-4 font-medium text-ink">{formatPrice(o.subtotal)}</td>
                    <td className="px-5 py-4 text-muted">{formatPrice(o.discount)}</td>
                    <td className="px-5 py-4 font-bold text-primary">{formatPrice(o.commission)}</td>
                    <td className="px-5 py-4">
                      <span className="inline-block bg-muted-bg px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink">
                        {o.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
