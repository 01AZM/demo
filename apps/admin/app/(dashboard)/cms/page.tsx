'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { adminFetch } from '@/lib/api';
import { Banner } from '@/components/admin-ui';
import {
  type HomepageSection,
  type HomepageSectionType,
  type GlobalStorefrontStyles,
  type AuditLogEntry,
  SECTION_TYPE_META,
  HAS_CONFIG_FIELDS,
  SLOT_TYPE_INFO,
  slotKeySuggestionsForType,
} from './section-types';
import { InsertSectionModal } from './insert-section-modal';
import { SectionConfigForm } from './section-config-form';
import { GlobalStylesPanel } from './global-styles-panel';
import { RecentHistoryPanel } from './recent-history-panel';

const WEB_ORIGIN = process.env.NEXT_PUBLIC_WEB_ORIGIN ?? 'http://localhost:3000';
const CMS_AUDIT_ACTION_PREFIX = 'cms.';

interface CmsSlotPreview {
  readonly id: string;
  readonly slotKey: string;
  readonly groupKey: string | null;
  readonly label: string;
  readonly heading: string | null;
  readonly ctaHref: string | null;
  readonly position: number;
  readonly isActive: boolean;
  readonly asset: { readonly publicUrl: string; readonly posterUrl: string | null } | null;
}

function slotImageUrl(slot: CmsSlotPreview | undefined): string | null {
  if (!slot?.asset) return null;
  return slot.asset.posterUrl ?? slot.asset.publicUrl ?? null;
}

function getSectionMeta(section: HomepageSection) {
  if (
    section.type === 'PRE_ORDER' ||
    (section.type === 'EDITORIAL_BANNER' && (section.config as Record<string, unknown>)?.isPreorder)
  ) {
    return SECTION_TYPE_META.PRE_ORDER;
  }
  return SECTION_TYPE_META[section.type] ?? SECTION_TYPE_META.HERO;
}

function resolveSectionMedia(
  section: HomepageSection,
  homeSlots: readonly CmsSlotPreview[],
): { thumbUrl: string | null; categoryTiles: readonly CmsSlotPreview[] } {
  const cfg = section.config ?? {};
  if (section.type === 'CATEGORY_CARDS') {
    const groupKey =
      typeof cfg.slotGroupKey === 'string' && cfg.slotGroupKey
        ? cfg.slotGroupKey
        : 'home.category_cards';
    const categoryTiles = homeSlots
      .filter((s) => s.groupKey === groupKey)
      .sort((a, b) => a.position - b.position);
    const thumbUrl = categoryTiles.map(slotImageUrl).find(Boolean) ?? null;
    return { thumbUrl, categoryTiles };
  }
  if (section.type === 'EDITORIAL_BANNER') {
    const groupKey =
      typeof cfg.slotGroupKey === 'string' && cfg.slotGroupKey
        ? cfg.slotGroupKey
        : 'home.editorial';
    const slides = homeSlots
      .filter((s) => s.groupKey === groupKey)
      .sort((a, b) => a.position - b.position);
    return { thumbUrl: slides.map(slotImageUrl).find(Boolean) ?? null, categoryTiles: [] };
  }
  if (section.type === 'HERO' || section.type === 'BRAND_STORY') {
    const defaultKey = section.type === 'HERO' ? 'hero_main' : 'brand_story_backdrop';
    const slotKey =
      typeof cfg.slotKey === 'string' && cfg.slotKey ? cfg.slotKey : defaultKey;
    const match = homeSlots.find((s) => s.slotKey === slotKey);
    return { thumbUrl: slotImageUrl(match), categoryTiles: [] };
  }
  return { thumbUrl: null, categoryTiles: [] };
}

export default function CmsHubPage() {
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  const [sections, setSections]   = useState<HomepageSection[]>([]);
  const [homeSlots, setHomeSlots] = useState<CmsSlotPreview[]>([]);
  const [styles, setStyles]       = useState<GlobalStorefrontStyles | null>(null);
  const [history, setHistory]     = useState<AuditLogEntry[]>([]);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState('');
  const [insertOpen, setInsertOpen] = useState(false);
  const [editingId, setEditingId]   = useState<string | null>(null);
  const [popupEnabled, setPopupEnabled] = useState(true);
  const [popupDuration, setPopupDuration] = useState<number>(3);
  const [popupDelay, setPopupDelay] = useState<number>(20);
  const [popupSaving, setPopupSaving] = useState(false);
  const [popupSavedNotice, setPopupSavedNotice] = useState(false);

  const refresh = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const [sectionsRes, stylesRes, auditRes, slotsRes, settingsRes] = await Promise.all([
        adminFetch<HomepageSection[]>('/cms/homepage/sections', token).catch(async (fetchErr) => {
          console.warn('Admin sections endpoint failed, trying active fallback:', fetchErr);
          try {
            const active = await adminFetch<HomepageSection[]>('/cms/homepage/sections/active');
            if (Array.isArray(active) && active.length > 0) return active;
          } catch {}
          return [
            { id: 'cmsb3e5wq000bft63nj95ijtr', type: 'HERO', position: 0, isActive: true, config: { slotKey: 'hero_main' }, createdAt: '', updatedAt: '' },
            { id: 'seed-category-cards-01cb5d49', type: 'CATEGORY_CARDS', position: 1, isActive: false, config: { slotGroupKey: 'home.category_cards' }, createdAt: '', updatedAt: '' },
            { id: 'cmtfrz44904emqgwzcvu9xff0', type: 'TRENDING', position: 2, isActive: true, config: { limit: 4, title: '১১.১১ মেগা ডিল!' }, createdAt: '', updatedAt: '' },
            { id: 'seed-new-arrivals', type: 'NEW_ARRIVALS', position: 3, isActive: true, config: { limit: 8, title: 'New Arrival' }, createdAt: '', updatedAt: '' },
            { id: 'seed-preorder-8af51129', type: 'PRE_ORDER', position: 4, isActive: true, config: { limit: 8, title: 'Pre-Order', subtitle: 'Curated Selection' }, createdAt: '', updatedAt: '' },
            { id: 'cmsbr06th04igwb3s6cpgxctr', type: 'BESTSELLERS', position: 5, isActive: true, config: { title: 'Best Seller', collectionSlug: 'Bestsellers 1' }, createdAt: '', updatedAt: '' },
            { id: 'seed-bundle-deals', type: 'BUNDLE_DEALS', position: 6, isActive: false, config: { limit: 4, title: 'Bundle Deals' }, createdAt: '', updatedAt: '' },
            { id: 'cmsepbyjv03zrv0c0etgreaqz', type: 'BRAND_STORY', position: 7, isActive: true, config: { slotKey: 'brand_story_backdrop' }, createdAt: '', updatedAt: '' },
          ] as HomepageSection[];
        }),
        adminFetch<GlobalStorefrontStyles>('/cms/homepage/styles').catch(() => ({
          id: 'singleton',
          negativeSpace: 1,
          typographyFlow: 1,
        })),
        adminFetch<{ items: AuditLogEntry[] }>(
          '/audit-log?limit=20',
          token,
        ).catch(() => ({ items: [] })),
        adminFetch<{ slots: CmsSlotPreview[] }>('/media/slots?page=home').catch(
          () => ({ slots: [] }),
        ),
        adminFetch<{
          recentOrderPopupConfig?: {
            enabled?: boolean;
            visibleDurationSeconds?: number;
            waitDelaySeconds?: number;
            intervalMs?: number;
          };
        }>('/settings', token).catch(() => null),
      ]);
      setSections(sectionsRes ?? []);
      setStyles(stylesRes);
      setHomeSlots(slotsRes?.slots ?? []);
      if (settingsRes?.recentOrderPopupConfig) {
        const cfg = settingsRes.recentOrderPopupConfig;
        if (typeof cfg.enabled === 'boolean') {
          setPopupEnabled(cfg.enabled);
        }
        if (typeof cfg.visibleDurationSeconds === 'number' && cfg.visibleDurationSeconds > 0) {
          setPopupDuration(cfg.visibleDurationSeconds);
        }
        if (typeof cfg.waitDelaySeconds === 'number' && cfg.waitDelaySeconds > 0) {
          setPopupDelay(cfg.waitDelaySeconds);
        } else if (typeof cfg.intervalMs === 'number' && cfg.intervalMs > 0) {
          setPopupDelay(Math.round(cfg.intervalMs / 1000));
        }
      }
      // Filter to CMS-related events on the client (the audit endpoint
      // doesn't support an action-prefix filter, so we slice client-side).
      const cmsEntries = (auditRes?.items ?? [])
        .filter((e) => e.action.startsWith(CMS_AUDIT_ACTION_PREFIX))
        .slice(0, 5);
      setHistory(cmsEntries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load CMS hub');
    } finally {
      setLoading(false);
    }
  }, [token]);

  const handleTogglePopup = async () => {
    if (!token || popupSaving) return;
    const next = !popupEnabled;
    setPopupEnabled(next);
    setPopupSaving(true);
    try {
      await adminFetch('/settings', token, {
        method: 'PATCH',
        body: JSON.stringify({
          recentOrderPopupConfig: {
            enabled: next,
            visibleDurationSeconds: Number(popupDuration),
            waitDelaySeconds: Number(popupDelay),
            delayMs: Number(popupDelay) * 1000,
            intervalMs: Number(popupDelay) * 1000,
          },
        }),
      });
    } catch (err) {
      setPopupEnabled(!next);
      setError(err instanceof Error ? err.message : 'Failed to toggle recent purchase popup');
    } finally {
      setPopupSaving(false);
    }
  };

  const handleSavePopupTiming = async () => {
    if (!token || popupSaving) return;
    setPopupSaving(true);
    try {
      await adminFetch('/settings', token, {
        method: 'PATCH',
        body: JSON.stringify({
          recentOrderPopupConfig: {
            enabled: popupEnabled,
            visibleDurationSeconds: Math.max(1, Number(popupDuration) || 2),
            waitDelaySeconds: Math.max(1, Number(popupDelay) || 20),
            delayMs: Math.max(1, Number(popupDelay) || 20) * 1000,
            intervalMs: Math.max(1, Number(popupDelay) || 20) * 1000,
          },
        }),
      });
      setPopupSavedNotice(true);
      setTimeout(() => setPopupSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save popup timing');
    } finally {
      setPopupSaving(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleInsert = async (type: HomepageSectionType) => {
    if (!token) return;
    const config = buildInsertConfig(type, sections);
    const created = await adminFetch<HomepageSection>(
      '/cms/homepage/sections',
      token,
      { method: 'POST', body: JSON.stringify({ type, config }) },
    );
    setSections((prev) => [...prev, created]);
    // Make sure the matching PageSlot row(s) exist so /cms/home-banners can
    // edit the new section's content immediately. ensureSlot is idempotent.
    await ensureSlotsForConfig(type, config, token);
    void refreshHistory();
  };

  const refreshHistory = useCallback(async () => {
    if (!token) return;
    try {
      const auditRes = await adminFetch<{ items: AuditLogEntry[] }>(
        '/audit-log?limit=20',
        token,
      );
      const cmsEntries = (auditRes?.items ?? [])
        .filter((e) => e.action.startsWith(CMS_AUDIT_ACTION_PREFIX))
        .slice(0, 5);
      setHistory(cmsEntries);
    } catch {
      // Silent — history is a "nice to have" panel.
    }
  }, [token]);

  const handleToggleActive = async (section: HomepageSection) => {
    if (!token) return;
    const next = { ...section, isActive: !section.isActive };
    setSections((prev) => prev.map((s) => (s.id === section.id ? next : s)));
    try {
      await adminFetch<HomepageSection>(
        `/cms/homepage/sections/${section.id}`,
        token,
        { method: 'PATCH', body: JSON.stringify({ isActive: next.isActive }) },
      );
      void refreshHistory();
    } catch (err) {
      // Roll back optimistic update
      setSections((prev) => prev.map((s) => (s.id === section.id ? section : s)));
      setError(err instanceof Error ? err.message : 'Failed to toggle section');
    }
  };

  const handleDelete = async (section: HomepageSection) => {
    if (!token) return;
    if (!confirm(`Delete this ${SECTION_TYPE_META[section.type].label} section?`)) return;
    const prev = sections;
    setSections((s) => s.filter((row) => row.id !== section.id));
    try {
      await adminFetch(
        `/cms/homepage/sections/${section.id}`,
        token,
        { method: 'DELETE' },
      );
      void refreshHistory();
    } catch (err) {
      setSections(prev);
      setError(err instanceof Error ? err.message : 'Failed to delete section');
    }
  };

  const handleMove = async (section: HomepageSection, direction: -1 | 1) => {
    if (!token) return;
    const sorted = [...sections].sort((a, b) => a.position - b.position);
    const idx = sorted.findIndex((s) => s.id === section.id);
    const newIdx = idx + direction;
    if (idx === -1 || newIdx < 0 || newIdx >= sorted.length) return;
    const a = sorted[idx];
    const b = sorted[newIdx];
    if (!a || !b) return;
    sorted[idx] = b;
    sorted[newIdx] = a;
    const reordered = sorted.map((s, i) => ({ ...s, position: i }));
    setSections(reordered);
    try {
      await adminFetch(
        '/cms/homepage/sections/reorder',
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({
            orders: reordered.map((s) => ({ id: s.id, position: s.position })),
          }),
        },
      );
      void refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reorder');
      void refresh();
    }
  };

  const handleSaveConfig = async (
    sectionId: string,
    nextConfig: Record<string, unknown>,
  ) => {
    if (!token) return;
    const updated = await adminFetch<HomepageSection>(
      `/cms/homepage/sections/${sectionId}`,
      token,
      { method: 'PATCH', body: JSON.stringify({ config: nextConfig }) },
    );
    setSections((prev) => prev.map((s) => (s.id === sectionId ? updated : s)));
    setEditingId(null);
    void refreshHistory();
  };

  const editingSection = useMemo(
    () => sections.find((s) => s.id === editingId) ?? null,
    [sections, editingId],
  );

  const sortedSections = useMemo(
    () => [...sections].sort((a, b) => a.position - b.position),
    [sections],
  );
  const activeCount = sortedSections.filter((s) => s.isActive).length;

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-8 lg:p-12">
      {/* Header */}
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between mb-10 sm:mb-16">
        <div className="space-y-2">
          <span className="text-primary font-semibold tracking-widest text-[10px] uppercase">
            Storefront Management
          </span>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-headline font-semibold tracking-[0.1em] text-on-surface uppercase">
            Homepage Sections &amp; Rearrange
          </h2>
          <p className="text-secondary text-xs sm:text-sm max-w-lg font-light leading-relaxed">
            Turn homepage sections ON or OFF, reorder blocks up/down, or insert
            sections like Category cards. Changes go live immediately.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => void handleTogglePopup()}
            disabled={popupSaving}
            title="Toggle storefront bottom-left recent purchase popup on/off"
            className={`flex items-center gap-2 px-4 py-3 border text-[11px] font-bold tracking-widest uppercase transition-colors ${
              popupEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15'
                : 'border-outline-variant/30 bg-surface-container-low text-secondary hover:text-on-surface'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                popupEnabled ? 'bg-emerald-500 animate-pulse' : 'bg-secondary/40'
              }`}
            />
            <span>Purchase Popup: {popupEnabled ? 'ON' : 'OFF'}</span>
          </button>
          <a
            href={WEB_ORIGIN}
            target="_blank"
            rel="noopener noreferrer"
            className="px-6 py-3 border border-outline-variant/30 text-on-surface text-[11px] font-bold tracking-widest uppercase hover:bg-surface-container transition-colors"
          >
            Preview Store
          </a>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={loading}
            className="px-6 py-3 bg-inverse-surface text-inverse-on-surface text-[11px] font-bold tracking-widest uppercase hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-6">
          <Banner tone="error" message={error} />
        </div>
      )}

      {/* Sections list */}
      <div className="space-y-4 mb-8">
        {loading && sortedSections.length === 0 ? (
          <div className="text-secondary text-xs uppercase tracking-widest py-12 text-center">
            Loading sections…
          </div>
        ) : sortedSections.length === 0 ? (
          <div className="border border-outline-variant/10 p-12 text-center">
            <p className="text-sm text-on-surface">No homepage sections yet.</p>
            <p className="mt-2 text-xs uppercase tracking-widest text-secondary">
              Click &quot;Insert section&quot; below to add one.
            </p>
          </div>
        ) : (
          sortedSections.map((section, i) => {
            const meta = getSectionMeta(section);
            const isFirst = i === 0;
            const isLast = i === sortedSections.length - 1;
            const { thumbUrl, categoryTiles } = resolveSectionMedia(section, homeSlots);
            const tileImages = categoryTiles
              .map((t) => ({ tile: t, url: slotImageUrl(t) }))
              .filter((item): item is { tile: CmsSlotPreview; url: string } => Boolean(item.url));
            return (
              <div
                key={section.id}
                className={`group border p-4 sm:p-6 flex flex-col md:flex-row md:items-center gap-4 sm:gap-6 transition-all duration-300 ${
                  section.isActive
                    ? 'bg-surface-container-lowest border-outline-variant/10 hover:border-outline-variant/40'
                    : 'bg-surface-container-low border-outline-variant/10 opacity-60'
                }`}
              >
                <div className="flex items-center gap-3 sm:gap-4 shrink-0">
                  {/* Reorder buttons */}
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      disabled={isFirst}
                      onClick={() => void handleMove(section, -1)}
                      aria-label="Move up"
                      className="flex h-6 w-6 items-center justify-center border border-outline-variant/30 text-secondary hover:text-on-surface hover:bg-surface-container disabled:opacity-30"
                    >
                      <span className="material-symbols-outlined text-base" aria-hidden>
                        keyboard_arrow_up
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isLast}
                      onClick={() => void handleMove(section, 1)}
                      aria-label="Move down"
                      className="flex h-6 w-6 items-center justify-center border border-outline-variant/30 text-secondary hover:text-on-surface hover:bg-surface-container disabled:opacity-30"
                    >
                      <span className="material-symbols-outlined text-base" aria-hidden>
                        keyboard_arrow_down
                      </span>
                    </button>
                  </div>

                  {/* Thumbnail / Category Collage */}
                  <div className="w-16 h-16 sm:w-20 sm:h-20 bg-surface-container overflow-hidden rounded-sm flex items-center justify-center shrink-0 border border-outline-variant/15">
                    {tileImages.length > 1 ? (
                      <div className="grid grid-cols-3 gap-0.5 w-full h-full">
                        {tileImages.slice(0, 3).map(({ tile, url }) => (
                          <img
                            key={tile.id}
                            src={url}
                            alt={tile.heading || tile.label}
                            className="w-full h-full object-cover"
                          />
                        ))}
                      </div>
                    ) : thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={meta.label}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="material-symbols-outlined text-secondary/60 text-2xl sm:text-3xl">
                        {meta.icon}
                      </span>
                    )}
                  </div>
                </div>

                {/* Label + summary + Category Picture Strip */}
                <div className="flex-1 min-w-0">
                  <h4
                    className={`font-headline text-base sm:text-lg font-semibold tracking-wide uppercase ${
                      section.isActive ? 'text-on-surface' : 'text-secondary'
                    }`}
                  >
                    {i + 1}. {typeof section.config?.title === 'string' && section.config.title.trim() ? section.config.title.trim() : meta.label}
                  </h4>
                  <p className="text-secondary text-xs mt-1 truncate">
                    {sectionSummary(section)}
                  </p>
                  {categoryTiles.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2.5">
                      {categoryTiles.map((tile) => {
                        const imgUrl = slotImageUrl(tile);
                        return (
                          <Link
                            key={tile.id}
                            href="/cms/home-banners"
                            className="flex items-center gap-2 border border-outline-variant/20 bg-surface px-2 py-1 rounded-sm hover:border-primary/50 transition-colors"
                            title={tile.ctaHref || 'Edit category card picture'}
                          >
                            <div className="w-7 h-9 bg-surface-container overflow-hidden rounded-[2px] shrink-0 flex items-center justify-center">
                              {imgUrl ? (
                                <img
                                  src={imgUrl}
                                  alt={tile.heading || tile.label}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="material-symbols-outlined text-[14px] text-secondary/60">
                                  image
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-bold tracking-wider uppercase text-on-surface">
                              {tile.heading || tile.label}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between md:justify-end gap-4 sm:gap-6 shrink-0 w-full md:w-auto pt-3 md:pt-0 border-t md:border-t-0 border-outline-variant/10">
                  <button
                    type="button"
                    onClick={() => void handleToggleActive(section)}
                    aria-pressed={section.isActive}
                    title={`Turn ${meta.label} ${section.isActive ? 'OFF' : 'ON'}`}
                    className="flex items-center gap-3"
                  >
                    <span
                      className={`text-[10px] font-bold tracking-tighter uppercase ${
                        section.isActive ? 'text-primary' : 'text-secondary'
                      }`}
                    >
                      {section.isActive ? 'ON · Visible' : 'OFF · Hidden'}
                    </span>
                    <div
                      aria-hidden
                      className={`w-10 h-5 rounded-full relative flex items-center px-1 transition-colors ${
                        section.isActive ? 'bg-primary' : 'bg-surface-container-high'
                      }`}
                    >
                      <div
                        className={`w-3 h-3 bg-white rounded-full transition-transform duration-300 ${
                          section.isActive ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </div>
                  </button>

                  {meta.contentEditor && (
                    <Link
                      href={meta.contentEditor}
                      className="flex items-center gap-1.5 text-[10px] font-bold tracking-widest uppercase text-secondary hover:text-primary"
                    >
                      <span className="material-symbols-outlined text-sm" aria-hidden>open_in_new</span>
                      Images
                    </Link>
                  )}

                  {HAS_CONFIG_FIELDS.has(section.type) && (
                    <button
                      type="button"
                      onClick={() => setEditingId(section.id)}
                      className="flex items-center gap-1.5 text-[10px] font-bold tracking-widest uppercase text-on-surface hover:text-primary"
                    >
                      <span className="material-symbols-outlined text-sm" aria-hidden>edit</span>
                      Edit
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleDelete(section)}
                    aria-label="Delete section"
                    className="flex h-7 w-7 items-center justify-center text-secondary hover:text-[#c62828]"
                  >
                    <span className="material-symbols-outlined text-base" aria-hidden>
                      delete
                    </span>
                  </button>
                </div>
              </div>
            );
          })
        )}

        {/* Insert placeholder */}
        <button
          type="button"
          onClick={() => setInsertOpen(true)}
          className="w-full border-2 border-dashed border-outline-variant/30 py-12 flex flex-col items-center justify-center gap-4 text-secondary hover:text-primary hover:border-primary/50 transition-all group bg-surface/30"
        >
          <div className="w-12 h-12 rounded-full bg-surface-container flex items-center justify-center group-hover:bg-primary/10 transition-colors">
            <span className="material-symbols-outlined">add</span>
          </div>
          <span className="font-headline text-xs font-bold tracking-widest uppercase">
            Insert Section
          </span>
        </button>
      </div>

      {/* Bottom panels */}
      <div className="mt-20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {styles && (
          <GlobalStylesPanel
            styles={styles}
            token={token}
            onUpdated={setStyles}
          />
        )}
        <RecentHistoryPanel entries={history} />
        <div className="bg-surface-container-low p-8 border border-outline-variant/10">
          <div className="flex items-center gap-3 mb-6">
            <span className="material-symbols-outlined text-primary">visibility</span>
            <h5 className="font-headline text-sm font-bold tracking-widest uppercase">
              Live Status
            </h5>
          </div>
          <p className="text-secondary text-[11px] leading-relaxed">
            {sortedSections.length === 0
              ? 'No sections configured yet.'
              : `${activeCount} of ${sortedSections.length} sections currently visible on the storefront.`}
          </p>
          <p className="mt-3 text-secondary text-[10px] leading-relaxed">
            Changes go live immediately on every save. The storefront caches
            section data for 30 seconds, so refresh the public site if you
            don&apos;t see your edit right away.
          </p>
        </div>

        {/* Recent Purchase Social Proof Popup Panel */}
        <div className="bg-surface-container-low p-8 border border-outline-variant/10 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <span className="material-symbols-outlined text-primary">notifications_active</span>
                <h5 className="font-headline text-sm font-bold tracking-widest uppercase">
                  Purchase Popup
                </h5>
              </div>
              <button
                type="button"
                onClick={() => void handleTogglePopup()}
                disabled={popupSaving}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  popupEnabled ? 'bg-emerald-600' : 'bg-surface-container-highest'
                }`}
                title="Toggle on/off"
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    popupEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
            <p className="text-secondary text-[11px] leading-relaxed mb-4">
              Dynamic purchase notification popup on bottom-left of storefront featuring verified purchases across 20 Bangladesh locations.
            </p>

            {/* Timing controls */}
            <div className="pt-3 border-t border-outline-variant/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-secondary">
                  Stay on screen (sec):
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={popupDuration}
                  onChange={(e) => setPopupDuration(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-16 rounded border border-outline-variant/30 bg-surface px-2 py-1 text-right text-xs font-semibold text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-secondary">
                  Delay next popup (sec):
                </label>
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={popupDelay}
                  onChange={(e) => setPopupDelay(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-16 rounded border border-outline-variant/30 bg-surface px-2 py-1 text-right text-xs font-semibold text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleSavePopupTiming()}
                disabled={popupSaving}
                className="w-full mt-2 rounded bg-primary/10 hover:bg-primary/20 text-primary px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider transition flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {popupSaving ? 'Saving...' : popupSavedNotice ? '✓ Saved!' : 'Save Timing Settings'}
              </button>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-outline-variant/10 flex items-center justify-between text-[10px] uppercase tracking-wider">
            <span className="text-secondary">Storefront Status:</span>
            <span className={`font-bold ${popupEnabled ? 'text-emerald-600' : 'text-secondary'}`}>
              {popupEnabled ? '● Active · Visible' : '○ Disabled'}
            </span>
          </div>
        </div>
      </div>

      <InsertSectionModal
        open={insertOpen}
        onClose={() => setInsertOpen(false)}
        onPick={handleInsert}
      />

      {/* Config editor modal */}
      {editingSection && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-6"
          onClick={() => setEditingId(null)}
        >
          <div
            className="atelier-shadow w-full max-w-xl bg-surface-container-lowest"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="flex items-center justify-between border-b border-outline-variant/15 px-6 py-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-secondary">
                Edit · {SECTION_TYPE_META[editingSection.type].label}
              </div>
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="text-secondary hover:text-on-surface"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </header>
            <div className="p-6">
              <SectionConfigForm
                type={editingSection.type}
                initial={editingSection.config}
                onSubmit={(c) => handleSaveConfig(editingSection.id, c)}
                onCancel={() => setEditingId(null)}
              />
              {SECTION_TYPE_META[editingSection.type].contentEditor && (
                <p className="mt-6 border-t border-outline-variant/15 pt-4 text-[10px] uppercase tracking-[0.18em] text-secondary">
                  Section visuals are managed in{' '}
                  <Link
                    href={SECTION_TYPE_META[editingSection.type].contentEditor!}
                    className="underline hover:text-on-surface"
                  >
                    {SECTION_TYPE_META[editingSection.type].contentEditor!.replace(
                      '/cms/',
                      'CMS → ',
                    )}
                  </Link>
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function sectionSummary(section: HomepageSection): string {
  const meta = getSectionMeta(section);
  const cfg = section.config ?? {};
  if (section.type === 'PRE_ORDER' || (section.type === 'EDITORIAL_BANNER' && (cfg as Record<string, unknown>).isPreorder)) {
    const title = typeof cfg.title === 'string' && cfg.title ? cfg.title : 'Pre-Order';
    const sub = typeof cfg.subtitle === 'string' && cfg.subtitle ? ` · ${cfg.subtitle}` : '';
    return `"${title}"${sub} · exclusive booking`;
  }
  if (!HAS_CONFIG_FIELDS.has(section.type)) {
    return meta.description;
  }
  const parts: string[] = [];
  if (typeof cfg.title === 'string') parts.push(`"${cfg.title}"`);
  if (typeof cfg.limit === 'number') parts.push(`up to ${cfg.limit}`);
  if (typeof cfg.slotGroupKey === 'string') parts.push(`slots: ${cfg.slotGroupKey}`);
  if (typeof cfg.collectionSlug === 'string') parts.push(`collection: ${cfg.collectionSlug}`);
  return parts.length > 0 ? parts.join(' · ') : meta.description;
}

/**
 * Compute the default `config` for a freshly-inserted section. For
 * slot-driven types we generate a unique key per section instance so
 * two HEROs (or two CATEGORY_CARDS, etc.) don't end up pointing at the
 * same slot.
 */
function buildInsertConfig(
  type: HomepageSectionType,
  existingSections: readonly HomepageSection[],
): Record<string, unknown> {
  const defaults = SECTION_TYPE_META[type].defaultConfig;

  if (SLOT_TYPE_INFO[type] === 'product') {
    return { ...defaults };
  }

  // Collect existing slotKey / slotGroupKey strings so we can avoid collisions.
  const usedKeys: string[] = [];
  for (const s of existingSections) {
    if (s.type !== type) continue;
    const cfg = s.config;
    if (typeof cfg.slotKey === 'string') usedKeys.push(cfg.slotKey);
    if (typeof cfg.slotGroupKey === 'string') usedKeys.push(cfg.slotGroupKey);
  }
  const suggestion = slotKeySuggestionsForType(type, usedKeys);

  // For group-slot sections, override the default slotGroupKey with a
  // unique suggestion when the default is already in use.
  if (SLOT_TYPE_INFO[type] === 'group') {
    return { ...defaults, slotGroupKey: suggestion.key };
  }

  // Single-slot (HERO, BRAND_STORY)
  return { ...defaults, slotKey: suggestion.key };
}

/**
 * After a section row is created, ensure the matching PageSlot row(s)
 * exist so the /cms/home-banners editor shows the new section's slots.
 * No-op for product-data sections (NEW_ARRIVALS, TRENDING, etc.).
 */
async function ensureSlotsForConfig(
  type: HomepageSectionType,
  config: Record<string, unknown>,
  token: string | undefined,
): Promise<void> {
  if (!token) return;
  if (SLOT_TYPE_INFO[type] === 'product') return;

  const groupKey =
    typeof config.slotGroupKey === 'string' && config.slotGroupKey
      ? config.slotGroupKey
      : undefined;
  const slotKey =
    typeof config.slotKey === 'string' && config.slotKey
      ? config.slotKey
      : undefined;

  try {
    if (groupKey) {
      const seedKey = `${groupKey.replace(/[^a-z0-9_-]/g, '_')}_seed_1`;
      await adminFetch('/media/admin/slots/ensure', token, {
        method: 'POST',
        body: JSON.stringify({
          pageKey: 'home',
          slotKey: seedKey,
          groupKey,
        }),
      });
    } else if (slotKey) {
      await adminFetch('/media/admin/slots/ensure', token, {
        method: 'POST',
        body: JSON.stringify({ pageKey: 'home', slotKey }),
      });
    }
  } catch {
    // Non-fatal — the user can always add a slot via /cms/home-banners.
  }
}
