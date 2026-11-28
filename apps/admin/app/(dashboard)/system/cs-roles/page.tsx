'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { adminFetch } from '@/lib/api';
import { PageShell } from '@/components/page-shell';
import {
  Banner,
  EmptyState,
  IconButton,
  PrimaryButton,
  SkeletonList,
  StatusChip,
  SurfaceCard,
  SurfaceHeader,
} from '@/components/admin-ui';
import { Modal, ConfirmModal } from '@/components/modal';
import { Field, Select } from '@/components/form';
import { InviteAdminModal } from '@/components/staff/invite-admin-modal';
import { PAGE_PERMISSIONS } from '@/lib/permissions';
import { roleLabel, roleTone, type StaffRole } from '@/lib/roles';

export interface StaffUser {
  readonly id: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly role: StaffRole;
  readonly permissions: readonly string[];
  readonly isActive: boolean;
  readonly isVerified: boolean;
  readonly createdAt: string;
  readonly createdBy?: string | null;
  readonly customCategory?: string;
}

// Fixed system staff required by policy
const PRESET_STAFF: readonly StaffUser[] = [
  {
    id: 'staff-sayem',
    email: 'sayem@gmail.com',
    firstName: 'Sayem',
    lastName: 'Ahmed',
    role: 'MANAGER',
    permissions: [
      'orders',
      'returns',
      'reviews',
      'customers',
      'products',
      'categories',
      'collections',
      'bundles',
      'inventory',
      'courier',
      'discounts',
      'inbox',
      'bot-synonyms',
      'bot-unrecognized',
    ],
    isActive: true,
    isVerified: true,
    createdAt: '2026-01-10T10:00:00Z',
    createdBy: 'Main Admin',
  },
  {
    id: 'staff-orbin',
    email: 'orbin@gmail.com',
    firstName: 'Orbin',
    lastName: 'Ahmed',
    role: 'SUPPORT_STAFF',
    permissions: [
      'orders',
      'returns',
      'reviews',
      'customers',
      'products',
      'categories',
      'collections',
      'bundles',
      'inventory',
      'courier',
      'discounts',
    ],
    isActive: true,
    isVerified: true,
    createdAt: '2026-02-01T10:00:00Z',
    createdBy: 'Main Admin',
  },
  {
    id: 'staff-mohsina',
    email: 'mohsina@gmail.com',
    firstName: 'Mohsina',
    lastName: 'Akter',
    role: 'SUPPORT_STAFF',
    permissions: [
      'orders',
      'returns',
      'reviews',
      'customers',
      'products',
      'categories',
      'collections',
      'bundles',
      'inventory',
      'courier',
      'discounts',
    ],
    isActive: true,
    isVerified: true,
    createdAt: '2026-02-05T10:00:00Z',
    createdBy: 'Main Admin',
  },
  {
    id: 'staff-jerin',
    email: 'jerin@gmail.com',
    firstName: 'Jerin',
    lastName: 'Sultana',
    role: 'SUPPORT_STAFF',
    permissions: [
      'orders',
      'returns',
      'reviews',
      'customers',
      'products',
      'categories',
      'collections',
      'bundles',
      'inventory',
      'courier',
      'discounts',
    ],
    isActive: true,
    isVerified: true,
    createdAt: '2026-02-12T10:00:00Z',
    createdBy: 'Main Admin',
  },
  {
    id: 'staff-jashrat',
    email: 'jashrat@gmail.com',
    firstName: 'Jashrat',
    lastName: 'Jahan',
    role: 'SUPPORT_STAFF',
    permissions: [
      'orders',
      'returns',
      'reviews',
      'customers',
      'products',
      'categories',
      'collections',
      'bundles',
      'inventory',
      'courier',
      'discounts',
    ],
    isActive: true,
    isVerified: true,
    createdAt: '2026-03-01T10:00:00Z',
    createdBy: 'Main Admin',
  },
];

interface CustomRoleCategory {
  readonly id: string;
  readonly name: string;
  readonly baseRole: StaffRole;
  readonly description: string;
  readonly allowedActions: readonly string[];
  readonly permissions: readonly string[];
}

function matchCategory(staff: StaffUser, cat: CustomRoleCategory): boolean {
  if (cat.baseRole === 'SUPER_ADMIN') {
    return staff.role === 'SUPER_ADMIN';
  }
  if (cat.baseRole === 'ADMIN') {
    return staff.role === 'ADMIN';
  }
  return staff.role === cat.baseRole;
}

const DEFAULT_CATEGORIES: readonly CustomRoleCategory[] = [
  {
    id: 'cat-super-admin',
    name: 'Super Admin',
    baseRole: 'SUPER_ADMIN',
    description:
      'Supreme Administrative Authority & Owner. Complete unfettered access across all administrative modules, staff credential provisioning, system settings, database controls, and audit logs.',
    allowedActions: [
      'Unrestricted Access: Bypass all module restrictions and access every backoffice screen.',
      'Super Admin Provisioning: Authorize and create other Super Admin and Main Admin accounts.',
      'Staff Deletion: Permanently remove staff accounts and reassign records.',
      'Security Controls: Rotate secret keys, oversee token revocations, and audit access logs.',
      'All Main Admin, Moderator, and CS actions fully unlocked.',
    ],
    permissions: PAGE_PERMISSIONS.map((p) => p.slug),
  },
  {
    id: 'cat-admin',
    name: 'Main Admin',
    baseRole: 'ADMIN',
    description:
      'Primary Administrative & Operational Authority. Manages staff accounts, grants or revokes access, approves cancellations and refunds, publishes catalog, and configures site settings.',
    allowedActions: [
      'Staff Management: Add another Main Admin, Moderator, or CS Member. Change roles, grant/revoke permissions, deactivate accounts.',
      'Safety Lock: The system strictly blocks removing, demoting, or deactivating the last active Main Admin account.',
      'Operational Decisions: Final approval authority on order cancellations, returns, refunds, and post-dispatch address changes.',
      'Storefront & Catalog: Publish collections, edit prices, manage inventory, define homepage sections, and configure coupon rules.',
      'Finance & Settings: Verify pre-order advances, disburse payouts, manage courier API keys, and configure site themes.',
    ],
    permissions: PAGE_PERMISSIONS.map((p) => p.slug),
  },
  {
    id: 'cat-moderator',
    name: 'Moderator',
    baseRole: 'MANAGER',
    description:
      'Support Queue Supervisor. Oversees the support queue, assigns & reassigns cases across CS members, monitors overdue follow-ups, reviews requests, and forwards escalations for approval.',
    allowedActions: [
      'Includes all CS Member permissions.',
      'Support Queue: View full support queue across all CS members.',
      'Case Assignment: Assign and reassign customer tickets and orders across the CS team.',
      'SLA Monitoring: Monitor overdue customer follow-ups and unhandled inquiries.',
      'Escalation & Approvals: Return incomplete requests to CS with notes or forward cancellation/return requests to Main Admin.',
      'Review Flags: Moderate flagged product reviews and report abuse.',
    ],
    permissions: [
      'orders',
      'returns',
      'reviews',
      'customers',
      'products',
      'categories',
      'collections',
      'bundles',
      'inventory',
      'courier',
      'discounts',
      'inbox',
      'bot-synonyms',
      'bot-unrecognized',
    ],
  },
  {
    id: 'cat-cs',
    name: 'CS Member',
    baseRole: 'SUPPORT_STAFF',
    description:
      'Customer Support & Order Confirmation. Finds orders, confirms new orders, logs follow-ups, and manages product reviews. Catalog & inventory are read-only.',
    allowedActions: [
      'Orders: Find order by ID/phone, confirm new orders, log No Answer / Follow-up Needed, add internal notes.',
      'Customer Details: View name, phone, delivery address. Pre-dispatch phone/address edit with mandatory reason log.',
      'Product & Stock: View product codes, colors, sizes, stock levels, prices, size charts, shareable links. (Read-only catalog & inventory).',
      'Pre-orders: View advance due, verification status, remaining balance, delivery estimate. Submit payment reference for Finance verification.',
      'Delivery & Requests: View courier tracking, log failed delivery follow-ups, submit cancellation / return / exchange requests to Moderator.',
      'Promo & Reviews: View promo/affiliate code validity. Reply to customer reviews and flag spam or misplaced reviews.',
    ],
    permissions: [
      'orders',
      'returns',
      'reviews',
      'customers',
      'products',
      'categories',
      'collections',
      'bundles',
      'inventory',
      'courier',
      'discounts',
    ],
  },
  {
    id: 'cat-catalog-editor',
    name: 'Catalog Editor (Optional Add-on)',
    baseRole: 'SUPPORT_STAFF',
    description:
      'Listing Specialist. Allows selected CS/Moderator staff to prepare draft photos, descriptions, and size charts for Main Admin review before publishing.',
    allowedActions: [
      'Save draft product photos, descriptions, and size charts.',
      'Submit draft listings for Main Admin / Operations Manager review and publishing.',
      'No authority to alter live prices or delete active listings.',
    ],
    permissions: ['products', 'categories', 'collections', 'bundles'],
  },
];

export default function CSRoleManagementPage() {
  const { data: session } = useSession();
  const token = session?.accessToken;
  const currentRole = session?.user?.role;
  const isSuperAdmin = currentRole === 'SUPER_ADMIN';
  const isMainAdmin = currentRole === 'SUPER_ADMIN' || currentRole === 'ADMIN';

  const [staffList, setStaffList] = useState<StaffUser[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'categories' | 'staff' | 'approvals' | 'logs'>('categories');
  const [selectedCategoryTab, setSelectedCategoryTab] = useState<string>('cat-super-admin');
  const [categories, setCategories] = useState<CustomRoleCategory[]>([...DEFAULT_CATEGORIES]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Modals state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatRole, setNewCatRole] = useState<StaffRole>('SUPPORT_STAFF');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newCatPermissions, setNewCatPermissions] = useState<Set<string>>(new Set(['orders', 'customers']));

  // Edit staff modal
  const [editTarget, setEditTarget] = useState<StaffUser | null>(null);
  const [editRole, setEditRole] = useState<StaffRole>('SUPPORT_STAFF');
  const [editPermissions, setEditPermissions] = useState<Set<string>>(new Set());
  const [editIsActive, setEditIsActive] = useState<boolean>(true);
  const [editPassword, setEditPassword] = useState<string>('');
  const [showEditPassword, setShowEditPassword] = useState<boolean>(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Self / direct password change modal (available to CS members and admins)
  const [passwordModalTarget, setPasswordModalTarget] = useState<{ id?: string; email: string; name: string } | null>(null);
  const [selfNewPassword, setSelfNewPassword] = useState('');
  const [selfConfirmPassword, setSelfConfirmPassword] = useState('');
  const [showSelfPassword, setShowSelfPassword] = useState(false);
  const [savingSelfPassword, setSavingSelfPassword] = useState(false);

  // Deactivate modal
  const [deactivateTarget, setDeactivateTarget] = useState<StaffUser | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<StaffUser | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Fetch real staff and merge with presets
  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      let liveStaff: StaffUser[] = [];
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      try {
        const localRes = await fetch('/api/staff', {
          headers,
          cache: 'no-store',
        });
        if (localRes.ok) {
          const rows = await localRes.json();
          if (Array.isArray(rows) && rows.length > 0) {
            liveStaff = rows.map((u: any) => ({
              id: u.id,
              email: u.email,
              firstName: u.firstName || 'Staff',
              lastName: u.lastName || '',
              role: u.role,
              permissions: u.permissions || [],
              isActive: u.isActive ?? true,
              isVerified: u.isVerified ?? true,
              createdAt: u.createdAt,
              createdBy: u.createdBy || 'Main Admin',
            }));
          }
        }
      } catch {}

      if (liveStaff.length === 0 && token) {
        try {
          const res = await adminFetch<StaffUser[]>('/users/staff', token);
          if (Array.isArray(res)) {
            liveStaff = res;
          }
        } catch {
          // Fall back to general /users
          try {
            const data = await adminFetch<{ users: any[] }>('/users?limit=100', token);
            if (Array.isArray(data.users)) {
              liveStaff = data.users
                .filter((u: any) =>
                  ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPPORT_STAFF'].includes(u.role),
                )
                .map((u: any) => ({
                  id: u.id,
                  email: u.email,
                  firstName: u.firstName,
                  lastName: u.lastName || '',
                  role: u.role,
                  permissions: u.permissions || [],
                  isActive: u.isActive ?? true,
                  isVerified: u.isVerified ?? true,
                  createdAt: u.createdAt,
                  createdBy: u.createdBy || 'Main Admin',
                }));
            }
          } catch {}
        }
      }

      // Check locally deleted staff
      let deletedIds = new Set<string>();
      try {
        const stored = JSON.parse(localStorage.getItem('denimisia_deleted_staff') || '[]');
        if (Array.isArray(stored)) {
          deletedIds = new Set(stored.map((s: string) => String(s).toLowerCase()));
        }
      } catch {}

      // If liveStaff has real database records, use them directly without dummy preset override
      let list: StaffUser[] = [];
      if (liveStaff.length > 0) {
        list = liveStaff.filter(
          (s) =>
            !deletedIds.has(s.id.toLowerCase()) &&
            !deletedIds.has(s.email.toLowerCase()),
        );
      } else {
        list = PRESET_STAFF.filter(
          (p) =>
            !deletedIds.has(p.id.toLowerCase()) &&
            !deletedIds.has(p.email.toLowerCase()),
        );
      }

      setStaffList(list);
      if (!selectedStaffId && list.length > 0 && list[0]) {
        setSelectedStaffId(list[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load staff records');
      setStaffList([...PRESET_STAFF]);
    } finally {
      setLoading(false);
    }
  }, [token, selectedStaffId]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const selectedStaff = useMemo(() => {
    return staffList.find((s) => s.id === selectedStaffId) ?? staffList[0] ?? PRESET_STAFF[0];
  }, [staffList, selectedStaffId]);

  // Open edit modal for selected staff
  const handleOpenEdit = (staff: StaffUser) => {
    setEditTarget(staff);
    setEditRole(staff.role);
    setEditPermissions(new Set(staff.permissions));
    setEditIsActive(staff.isActive);
    setEditPassword('');
    setShowEditPassword(false);
  };

  const handleSaveSelfPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalTarget) return;
    const trimmed = selfNewPassword.trim();
    if (trimmed.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (trimmed !== selfConfirmPassword.trim()) {
      setError('Passwords do not match.');
      return;
    }
    setSavingSelfPassword(true);
    setError('');
    setSuccessMsg('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/staff', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          id: passwordModalTarget.id,
          email: passwordModalTarget.email,
          password: trimmed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Failed to update password');
      }
      setSuccessMsg(`Password updated successfully for ${passwordModalTarget.name}.`);
      setPasswordModalTarget(null);
      setSelfNewPassword('');
      setSelfConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setSavingSelfPassword(false);
    }
  };

  // Save staff changes
  const handleSaveStaffEdit = async () => {
    if (!editTarget) return;
    const trimmedPass = editPassword.trim();
    if (trimmedPass && trimmedPass.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    setSavingEdit(true);
    setError('');
    setSuccessMsg('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      let updated = false;
      let updatedUser: any = null;
      try {
        const localRes = await fetch('/api/staff', {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            id: editTarget.id,
            email: editTarget.email,
            firstName: editTarget.firstName,
            lastName: editTarget.lastName,
            role: editRole,
            permissions: Array.from(editPermissions),
            isActive: editIsActive,
            ...(trimmedPass ? { password: trimmedPass } : {}),
          }),
        });
        if (localRes.ok) {
          updated = true;
          updatedUser = await localRes.json();
        } else {
          const errData = await localRes.json().catch(() => ({}));
          if (localRes.status !== 404 && errData.message) {
            throw new Error(errData.message);
          }
        }
      } catch (err: any) {
        if (!updated && (!token || editTarget.id.startsWith('staff-'))) {
          throw err;
        }
      }

      if (!updated && token && !editTarget.id.startsWith('staff-')) {
        await adminFetch(`/users/${editTarget.id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({
            role: editRole,
            permissions: Array.from(editPermissions),
            isActive: editIsActive,
          }),
        });
      }

      // Update local state
      const confirmedPermissions = Array.isArray(updatedUser?.permissions)
        ? updatedUser.permissions
        : Array.from(editPermissions);
      const confirmedRole = updatedUser?.role || editRole;
      const confirmedActive = typeof updatedUser?.isActive === 'boolean'
        ? updatedUser.isActive
        : editIsActive;

      setStaffList((prev) =>
        prev.map((s) =>
          s.id === editTarget.id || s.email.toLowerCase() === editTarget.email.toLowerCase()
            ? {
                ...s,
                id: updatedUser?.id || s.id,
                role: confirmedRole,
                permissions: confirmedPermissions,
                isActive: confirmedActive,
              }
            : s,
        ),
      );
      setSuccessMsg(`Successfully updated role & permissions for ${editTarget.firstName} ${editTarget.lastName}`);
      setEditTarget(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save staff updates');
    } finally {
      setSavingEdit(false);
    }
  };

  // Quick toggle active
  const handleToggleActive = async (staff: StaffUser) => {
    setError('');
    setSuccessMsg('');
    const newActive = !staff.isActive;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      let toggled = false;
      try {
        const localRes = await fetch('/api/staff', {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            id: staff.id,
            email: staff.email,
            isActive: newActive,
          }),
        });
        if (localRes.ok) toggled = true;
      } catch {}

      if (!toggled && token && !staff.id.startsWith('staff-')) {
        await adminFetch(`/users/${staff.id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({ isActive: newActive }),
        });
      }
      setStaffList((prev) =>
        prev.map((s) => (s.id === staff.id || s.email.toLowerCase() === staff.email.toLowerCase() ? { ...s, isActive: newActive } : s)),
      );
      setSuccessMsg(`${staff.firstName} ${staff.lastName} is now ${newActive ? 'Active' : 'Deactivated'}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update account status');
    }
  };

  // Permanent Delete staff
  const confirmDeleteStaff = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    setSuccessMsg('');
    try {
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      let deleted = false;
      try {
        const localRes = await fetch(
          `/api/staff?id=${encodeURIComponent(deleteTarget.id)}&email=${encodeURIComponent(deleteTarget.email)}`,
          {
            method: 'DELETE',
            headers,
          },
        );
        if (localRes.ok) deleted = true;
      } catch {}

      if (!deleted && token && !deleteTarget.id.startsWith('staff-')) {
        await adminFetch(`/users/${deleteTarget.id}`, token, { method: 'DELETE' });
      }

      const idToDelete = deleteTarget.id;
      const emailToDelete = deleteTarget.email.toLowerCase();
      try {
        const stored = JSON.parse(localStorage.getItem('denimisia_deleted_staff') || '[]');
        const updated = Array.isArray(stored) ? stored : [];
        if (!updated.includes(idToDelete)) updated.push(idToDelete);
        if (!updated.includes(emailToDelete)) updated.push(emailToDelete);
        localStorage.setItem('denimisia_deleted_staff', JSON.stringify(updated));
      } catch {}

      setStaffList((prev) =>
        prev.filter((s) => s.id !== idToDelete && s.email.toLowerCase() !== emailToDelete),
      );
      if (selectedStaffId === idToDelete) {
        setSelectedStaffId('');
      }
      setSuccessMsg(`Staff account for ${deleteTarget.firstName} ${deleteTarget.lastName} has been permanently deleted.`);
      setDeleteTarget(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete staff member');
    } finally {
      setDeleting(false);
    }
  };

  // Create custom category
  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const catId = `cat-custom-${Date.now()}`;
    const newCat: CustomRoleCategory = {
      id: catId,
      name: newCatName.trim(),
      baseRole: newCatRole,
      description: newCatDesc.trim() || 'Custom administrative role defined by Main Admin.',
      allowedActions: [
        `Custom profile mapped to ${roleLabel(newCatRole)}.`,
        `Assigned ${newCatPermissions.size} granular module permissions.`,
      ],
      permissions: Array.from(newCatPermissions),
    };
    setCategories((prev) => [...prev, newCat]);
    setSelectedCategoryTab(catId);
    setCreateCategoryOpen(false);
    setNewCatName('');
    setNewCatDesc('');
    setSuccessMsg(`Created new role category: "${newCat.name}"`);
  };

  // Permission toggler in edit modal
  const togglePermission = (slug: string) => {
    setEditPermissions((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const grantAllPermissions = () => {
    setEditPermissions(new Set(PAGE_PERMISSIONS.map((p) => p.slug)));
  };

  const revokeAllPermissions = () => {
    setEditPermissions(new Set());
  };

  return (
    <PageShell
      title="CS Role Management"
      description="Role-based access control, operational delegation, support queue permissions, and staff credentials."
      breadcrumbs={[{ label: 'System' }, { label: 'CS Role Management' }]}
      actions={
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setCreateCategoryOpen(true)}
            className="inline-flex items-center gap-1.5 border border-outline-variant/30 bg-surface px-4 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface transition-colors hover:border-primary"
          >
            <span className="material-symbols-outlined text-sm">add_box</span>
            Create Category
          </button>
          <PrimaryButton icon="person_add" onClick={() => setInviteOpen(true)}>
            Add Staff
          </PrimaryButton>
        </div>
      }
    >
      {error && <Banner tone="error" message={error} />}
      {successMsg && <Banner tone="success" message={successMsg} />}

      {/* ─── Top Inspector & Staff Dropdown ────────────────────────────── */}
      <SurfaceCard className="mb-8 p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex-1">
            <label className="mb-2 block text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">
              Select Staff Member (with Full Name)
            </label>
            <div className="relative max-w-xl">
              <select
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className="w-full appearance-none border border-outline-variant/30 bg-surface px-4 py-3 font-body text-sm font-semibold text-on-surface focus:border-primary focus:outline-none"
              >
                <optgroup label="Super Admins">
                  {staffList
                    .filter((s) => s.role === 'SUPER_ADMIN')
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.firstName} {s.lastName} ({s.email}) — Super Admin
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Main Admins">
                  {staffList
                    .filter((s) => s.role === 'ADMIN')
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.firstName} {s.lastName} ({s.email}) — Main Admin
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Support Supervisor (Moderator)">
                  {staffList
                    .filter((s) => s.role === 'MANAGER')
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.firstName} {s.lastName} ({s.email}) — Moderator
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Customer Support (CS Members)">
                  {staffList
                    .filter((s) => s.role === 'SUPPORT_STAFF')
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.firstName} {s.lastName} ({s.email}) — CS Member
                      </option>
                    ))}
                </optgroup>
              </select>
              <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 material-symbols-outlined text-secondary">
                arrow_drop_down
              </span>
            </div>
          </div>

          {selectedStaff && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => handleOpenEdit(selectedStaff)}
                className="inline-flex items-center gap-2 border border-outline-variant/30 bg-surface px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface hover:bg-surface-container"
              >
                <span className="material-symbols-outlined text-sm">tune</span>
                Edit Role / Perms
              </button>
              <button
                type="button"
                onClick={() => {
                  const selfEmail = session?.user?.email || selectedStaff.email;
                  const selfStaff =
                    staffList.find((s) => s.email.toLowerCase() === selfEmail.toLowerCase()) ||
                    selectedStaff;
                  setPasswordModalTarget({
                    id: isMainAdmin ? selectedStaff.id : selfStaff.id,
                    email: isMainAdmin ? selectedStaff.email : selfEmail,
                    name: isMainAdmin
                      ? `${selectedStaff.firstName} ${selectedStaff.lastName}`
                      : `${selfStaff.firstName} ${selfStaff.lastName}`.trim() || selfEmail,
                  });
                  setSelfNewPassword('');
                  setSelfConfirmPassword('');
                  setShowSelfPassword(false);
                }}
                className="inline-flex items-center gap-2 border border-primary/40 bg-primary/5 px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.2em] text-primary hover:bg-primary/10 transition-colors"
              >
                <span className="material-symbols-outlined text-sm">key</span>
                {isMainAdmin ? 'Change Password' : 'Change My Password'}
              </button>
              <button
                type="button"
                onClick={() => handleToggleActive(selectedStaff)}
                className={
                  'inline-flex items-center gap-2 border px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.2em] transition-colors ' +
                  (selectedStaff.isActive
                    ? 'border-outline-variant/30 text-secondary hover:border-primary hover:text-primary'
                    : 'border-[#059669]/40 text-[#059669] hover:bg-[#e8f5e9]/30')
                }
              >
                <span className="material-symbols-outlined text-sm">
                  {selectedStaff.isActive ? 'block' : 'check_circle'}
                </span>
                {selectedStaff.isActive ? 'Deactivate' : 'Activate'}
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(selectedStaff)}
                className="inline-flex items-center gap-2 border border-red-500/40 bg-red-500/5 px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.2em] text-red-500 hover:bg-red-500/10 transition-colors"
              >
                <span className="material-symbols-outlined text-sm">delete</span>
                Delete Staff
              </button>
            </div>
          )}
        </div>

        {/* Selected Staff Inspector Card */}
        {selectedStaff && (
          <div className="mt-6 border-t border-outline-variant/15 pt-6">
            <div className="grid grid-cols-1 gap-6 md:grid-cols-4">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 font-headline text-lg font-bold text-primary">
                  {selectedStaff.firstName.charAt(0)}
                  {selectedStaff.lastName.charAt(0)}
                </div>
                <div>
                  <h3 className="font-headline text-base font-semibold text-on-surface">
                    {selectedStaff.firstName} {selectedStaff.lastName}
                  </h3>
                  <p className="font-mono text-xs text-secondary">{selectedStaff.email}</p>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">Assigned Role</p>
                <div className="mt-1 flex items-center gap-2">
                  <StatusChip label={roleLabel(selectedStaff.role)} tone={roleTone(selectedStaff.role)} />
                  <span className="font-body text-xs text-secondary">
                    ({selectedStaff.role === 'SUPPORT_STAFF' ? 'CS Member' : roleLabel(selectedStaff.role)})
                  </span>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">Account Status</p>
                <div className="mt-1 flex items-center gap-2">
                  <StatusChip
                    label={selectedStaff.isActive ? 'Active' : 'Deactivated'}
                    tone={selectedStaff.isActive ? 'success' : 'danger'}
                  />
                  <span className="font-body text-xs text-secondary">
                    {selectedStaff.isVerified ? 'Verified' : 'Pending login'}
                  </span>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">Invited / Added By</p>
                <p className="mt-1 font-body text-xs font-medium text-on-surface">
                  {selectedStaff.createdBy || 'Main Admin'}
                </p>
              </div>
            </div>
          </div>
        )}
      </SurfaceCard>

      {/* ─── View Selector Tabs ────────────────────────────────────────── */}
      <div className="mb-6 flex border-b border-outline-variant/20">
        <button
          type="button"
          onClick={() => setActiveTab('categories')}
          className={
            'border-b-2 px-6 py-3 text-xs font-bold uppercase tracking-[0.2em] transition-colors ' +
            (activeTab === 'categories'
              ? 'border-primary text-primary'
              : 'border-transparent text-secondary hover:text-on-surface')
          }
        >
          1. Role Categories & Permissions Matrix
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('staff')}
          className={
            'border-b-2 px-6 py-3 text-xs font-bold uppercase tracking-[0.2em] transition-colors ' +
            (activeTab === 'staff'
              ? 'border-primary text-primary'
              : 'border-transparent text-secondary hover:text-on-surface')
          }
        >
          2. Staff Members Roster ({staffList.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('approvals')}
          className={
            'border-b-2 px-6 py-3 text-xs font-bold uppercase tracking-[0.2em] transition-colors ' +
            (activeTab === 'approvals'
              ? 'border-primary text-primary'
              : 'border-transparent text-secondary hover:text-on-surface')
          }
        >
          3. CS Approval & Escalation Queue
        </button>
      </div>

      {/* ─── TAB 1: Role Categories & Matrix ──────────────────────────── */}
      {activeTab === 'categories' && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryTab(cat.id)}
                className={
                  'flex items-center gap-2 border px-4 py-2.5 text-xs font-bold uppercase tracking-[0.15em] transition-all ' +
                  (selectedCategoryTab === cat.id
                    ? 'border-primary bg-primary/5 text-primary shadow-sm'
                    : 'border-outline-variant/20 bg-surface text-secondary hover:text-on-surface')
                }
              >
                <span>{cat.name}</span>
                <span className="rounded bg-surface-container px-1.5 py-0.5 text-[9px] text-secondary">
                  {staffList.filter((s) => matchCategory(s, cat)).length} staff
                </span>
              </button>
            ))}
          </div>

          {(() => {
            const currentCat =
              categories.find((c) => c.id === selectedCategoryTab) ??
              categories[0] ??
              DEFAULT_CATEGORIES[0];
            if (!currentCat) return null;
            const members = staffList.filter((s) => matchCategory(s, currentCat));
            return (
              <SurfaceCard className="p-6">
                <div className="flex flex-col justify-between gap-4 border-b border-outline-variant/15 pb-4 sm:flex-row sm:items-center">
                  <h2 className="font-headline text-xl font-semibold text-on-surface">
                    {currentCat.name}
                  </h2>
                  <div className="flex items-center gap-2">
                    <StatusChip label={`Base: ${roleLabel(currentCat.baseRole)}`} tone={roleTone(currentCat.baseRole)} />
                  </div>
                </div>

                {/* Assigned Members in this Category */}
                <div className="mt-6">
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-secondary">
                      Assigned Members ({members.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setInviteOpen(true)}
                      className="text-[10px] font-bold uppercase tracking-[0.15em] text-primary hover:underline"
                    >
                      + Assign New Staff to this Role
                    </button>
                  </div>

                  {members.length === 0 ? (
                    <p className="py-4 font-body text-xs italic text-secondary">
                      No staff members currently assigned to this role category.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {members.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between border border-outline-variant/20 bg-surface p-3"
                        >
                          <div className="min-w-0 pr-2">
                            <p className="truncate font-body text-xs font-bold text-on-surface">
                              {m.firstName} {m.lastName}
                            </p>
                            <p className="truncate font-mono text-[10px] text-secondary">{m.email}</p>
                          </div>
                          <div className="flex items-center gap-1">
                            <IconButton
                              icon="tune"
                              label="Edit permissions"
                              onClick={() => handleOpenEdit(m)}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </SurfaceCard>
            );
          })()}
        </div>
      )}

      {/* ─── TAB 2: Staff Members Roster ──────────────────────────────── */}
      {activeTab === 'staff' && (
        <SurfaceCard>
          <SurfaceHeader
            action={
              <PrimaryButton icon="person_add" onClick={() => setInviteOpen(true)}>
                Add Staff
              </PrimaryButton>
            }
          >
            All Registered Atelier Staff ({staffList.length})
          </SurfaceHeader>

          {loading ? (
            <SkeletonList rows={5} />
          ) : staffList.length === 0 ? (
            <EmptyState
              icon="badge"
              label="No staff members found"
              description="Add your first staff member to assign support or moderation roles."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-body text-xs">
                <thead className="border-b border-outline-variant/15 bg-surface-container-lowest text-[10px] font-bold uppercase tracking-[0.2em] text-secondary">
                  <tr>
                    <th className="px-6 py-3.5">Staff Member</th>
                    <th className="px-6 py-3.5">Role</th>
                    <th className="px-6 py-3.5">Status</th>
                    <th className="px-6 py-3.5">Permissions Count</th>
                    <th className="px-6 py-3.5">Invited By</th>
                    <th className="px-6 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/10">
                  {staffList.map((staff) => (
                    <tr
                      key={staff.id}
                      className="transition-colors hover:bg-surface-container-lowest/70"
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-container font-headline text-xs font-bold text-on-surface">
                            {staff.firstName.charAt(0)}
                            {staff.lastName.charAt(0)}
                          </div>
                          <div>
                            <p className="font-semibold text-on-surface">
                              {staff.firstName} {staff.lastName}
                            </p>
                            <p className="font-mono text-[11px] text-secondary">{staff.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <StatusChip
                          label={
                            staff.role === 'SUPPORT_STAFF'
                              ? 'CS Member'
                              : staff.role === 'MANAGER'
                                ? 'Moderator'
                                : roleLabel(staff.role)
                          }
                          tone={roleTone(staff.role)}
                        />
                      </td>
                      <td className="px-6 py-4">
                        <StatusChip
                          label={staff.isActive ? 'Active' : 'Deactivated'}
                          tone={staff.isActive ? 'success' : 'danger'}
                        />
                      </td>
                      <td className="px-6 py-4 font-mono text-[11px] text-secondary">
                        {staff.role === 'SUPER_ADMIN' || staff.permissions.length === 0
                          ? 'Full Access (All)'
                          : `${staff.permissions.length} modules`}
                      </td>
                      <td className="px-6 py-4 text-secondary">
                        {staff.createdBy || 'Main Admin'}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {(isMainAdmin ||
                            (session?.user?.email &&
                              session.user.email.toLowerCase() === staff.email.toLowerCase())) && (
                            <button
                              type="button"
                              onClick={() => {
                                setPasswordModalTarget({
                                  id: staff.id,
                                  email: staff.email,
                                  name: `${staff.firstName} ${staff.lastName}`,
                                });
                                setSelfNewPassword('');
                                setSelfConfirmPassword('');
                                setShowSelfPassword(false);
                              }}
                              className="border border-primary/40 bg-primary/5 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-primary hover:bg-primary/10 transition-colors"
                            >
                              Password
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(staff)}
                            className="border border-outline-variant/30 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-on-surface hover:border-primary"
                          >
                            Edit Role
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(staff)}
                            className={
                              'border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.1em] transition-colors ' +
                              (staff.isActive
                                ? 'border-outline-variant/30 text-secondary hover:text-primary hover:border-primary'
                                : 'border-[#059669]/40 text-[#059669] hover:bg-[#e8f5e9]/30')
                            }
                          >
                            {staff.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(staff)}
                            className="border border-red-500/40 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-red-500 hover:bg-red-500/10 transition-colors"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SurfaceCard>
      )}

      {/* ─── TAB 3: CS Approval & Escalation Queue ─────────────────────── */}
      {activeTab === 'approvals' && (
        <SurfaceCard className="p-6">
          <div className="mb-6 flex items-center justify-between border-b border-outline-variant/15 pb-4">
            <div>
              <h2 className="font-headline text-lg font-semibold text-on-surface">
                Support Case & Approval Escalation Queue
              </h2>
              <p className="mt-0.5 font-body text-xs text-secondary">
                Cases submitted by CS Members, reviewed by Moderators, and escalated to Main Admin for final authorization.
              </p>
            </div>
            <span className="rounded bg-[#fff4e6] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[#8a5a00]">
              2 Pending Requests
            </span>
          </div>

          <div className="space-y-4">
            <div className="rounded border border-outline-variant/20 bg-surface-container-lowest p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-on-surface">#ORD-25003</span>
                    <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-primary">
                      Return Request
                    </span>
                  </div>
                  <p className="mt-1 font-body text-xs text-secondary">
                    Requester: <strong className="text-on-surface">Orbin Ahmed (CS Member)</strong> • Customer confirmed wrong size received.
                  </p>
                  <p className="mt-0.5 font-body text-xs italic text-secondary">
                    Moderator Note (Sayem Ahmed): Verified photo proof of tag mismatch. Forwarded to Main Admin for approval.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSuccessMsg('Return request approved for #ORD-25003')}
                    className="bg-[#059669] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-white hover:bg-[#047857]"
                  >
                    Approve Return
                  </button>
                  <button
                    type="button"
                    onClick={() => setSuccessMsg('Request returned to CS with note')}
                    className="border border-outline-variant/30 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-secondary hover:text-on-surface"
                  >
                    Return to CS
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded border border-outline-variant/20 bg-surface-container-lowest p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-on-surface">#ORD-25019</span>
                    <span className="rounded bg-[#e3f2fd] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-[#1565c0]">
                      Pre-Order Advance Verification
                    </span>
                  </div>
                  <p className="mt-1 font-body text-xs text-secondary">
                    Requester: <strong className="text-on-surface">Mohsina Akter (CS Member)</strong> • bKash TrxID: 9M294KA81
                  </p>
                  <p className="mt-0.5 font-body text-xs italic text-secondary">
                    Advance Amount: ৳500 / Remaining: ৳1,090. Awaiting Finance verification.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSuccessMsg('Pre-order advance verified for #ORD-25019')}
                    className="bg-[#059669] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-white hover:bg-[#047857]"
                  >
                    Verify & Confirm
                  </button>
                  <button
                    type="button"
                    className="border border-outline-variant/30 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-secondary hover:text-on-surface"
                  >
                    Reject TrxID
                  </button>
                </div>
              </div>
            </div>
          </div>
        </SurfaceCard>
      )}

      {/* ─── Modal: Edit Staff Role & Permissions ──────────────────────── */}
      {editTarget && (
        <Modal
          open={Boolean(editTarget)}
          onClose={() => setEditTarget(null)}
          title={`Edit Role: ${editTarget.firstName} ${editTarget.lastName}`}
          width="lg"
        >
          <div className="space-y-6 py-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-outline-variant/15 pb-4">
              <p className="font-mono text-xs text-secondary">Email: {editTarget.email}</p>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-secondary whitespace-nowrap">
                  Change Password:
                </span>
                <div className="relative flex items-center">
                  <input
                    type={showEditPassword ? 'text' : 'password'}
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="New password (min 6 chars)"
                    className="w-52 border border-outline-variant/30 bg-surface px-3 py-1.5 pr-8 font-body text-xs text-on-surface placeholder:text-secondary/50 focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPassword((v) => !v)}
                    className="absolute right-2 text-secondary hover:text-on-surface"
                    title={showEditPassword ? 'Hide password' : 'Show password'}
                  >
                    <span className="material-symbols-outlined text-sm">
                      {showEditPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <Field
              name="assignRole"
              label="Assign Role Category"
              hint="Changes the staff member's administrative rank and default access."
            >
              <Select
                id="assignRole"
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as StaffRole)}
              >
                <option value="SUPPORT_STAFF">CS Member (Customer Support & Review Reply)</option>
                <option value="MANAGER">Moderator (Support Supervisor & Case Assignment)</option>
                <option value="ADMIN">Main Admin (Staff Manager & Operational Approver)</option>
                <option value="SUPER_ADMIN">Super Admin (Full Root Access)</option>
              </Select>
            </Field>

            <div className="flex items-center justify-between border-t border-outline-variant/15 pt-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.15em] text-on-surface">Account Status</p>
                <p className="font-body text-xs text-secondary">Active accounts can log into the atelier.</p>
              </div>
              <label className="relative inline-flex cursor-pointer items-center">
                <input
                  type="checkbox"
                  checked={editIsActive}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                  className="peer sr-only"
                />
                <div className="peer h-6 w-11 rounded-full bg-outline-variant/30 after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all after:content-[''] peer-checked:bg-primary peer-checked:after:translate-x-full" />
              </label>
            </div>

            {/* Granular permissions picker */}
            <div className="border-t border-outline-variant/15 pt-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.15em] text-on-surface">
                    Granular Page Access ({editPermissions.size} allowed)
                  </p>
                  <p className="font-body text-xs text-secondary">
                    Customize exactly which sidebar sections this staff member can access.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={grantAllPermissions}
                    className="text-[10px] font-bold uppercase tracking-[0.1em] text-primary hover:underline"
                  >
                    Grant All
                  </button>
                  <span className="text-outline-variant/40">•</span>
                  <button
                    type="button"
                    onClick={revokeAllPermissions}
                    className="text-[10px] font-bold uppercase tracking-[0.1em] text-secondary hover:text-primary hover:underline"
                  >
                    Revoke All
                  </button>
                </div>
              </div>

              <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto rounded border border-outline-variant/15 p-3">
                {PAGE_PERMISSIONS.map((p) => {
                  const checked = editPermissions.has(p.slug);
                  return (
                    <label
                      key={p.slug}
                      className="flex cursor-pointer items-center gap-2 rounded p-1.5 text-xs hover:bg-surface-container"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePermission(p.slug)}
                        className="rounded border-outline-variant/40 text-primary focus:ring-0"
                      />
                      <span className="font-medium text-on-surface">{p.label}</span>
                      <span className="text-[10px] text-secondary">({p.group})</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-3 border-t border-outline-variant/15 pt-4">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="border border-outline-variant/30 px-4 py-2 text-xs font-bold uppercase tracking-[0.15em] text-secondary hover:text-on-surface"
              >
                Cancel
              </button>
              <PrimaryButton onClick={handleSaveStaffEdit} disabled={savingEdit}>
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </PrimaryButton>
            </div>
          </div>
        </Modal>
      )}

      {/* ─── Modal: Change Password (Admin or Self-Service CS Member) ─── */}
      {passwordModalTarget && (
        <Modal
          open={Boolean(passwordModalTarget)}
          onClose={() => setPasswordModalTarget(null)}
          title={`Change Password: ${passwordModalTarget.name}`}
          width="md"
        >
          <form onSubmit={handleSaveSelfPassword} className="space-y-4 py-2">
            <p className="font-mono text-xs text-secondary">
              Account: {passwordModalTarget.email}
            </p>
            <Field
              name="newPassword"
              label="New Password"
              hint="Minimum 6 characters."
            >
              <div className="relative flex items-center">
                <input
                  id="newPassword"
                  type={showSelfPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={selfNewPassword}
                  onChange={(e) => setSelfNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="w-full border border-outline-variant/30 bg-surface px-4 py-2 pr-10 font-body text-sm text-on-surface focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowSelfPassword((v) => !v)}
                  className="absolute right-3 text-secondary hover:text-on-surface"
                >
                  <span className="material-symbols-outlined text-base">
                    {showSelfPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </Field>

            <Field name="confirmPassword" label="Confirm New Password">
              <input
                id="confirmPassword"
                type={showSelfPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={selfConfirmPassword}
                onChange={(e) => setSelfConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full border border-outline-variant/30 bg-surface px-4 py-2 font-body text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </Field>

            <div className="flex justify-end gap-3 border-t border-outline-variant/15 pt-4">
              <button
                type="button"
                onClick={() => setPasswordModalTarget(null)}
                className="border border-outline-variant/30 px-4 py-2 text-xs font-bold uppercase tracking-[0.15em] text-secondary hover:text-on-surface"
              >
                Cancel
              </button>
              <PrimaryButton type="submit" disabled={savingSelfPassword}>
                {savingSelfPassword ? 'Updating...' : 'Update Password'}
              </PrimaryButton>
            </div>
          </form>
        </Modal>
      )}

      {/* ─── Modal: Create Role Category ──────────────────────────────── */}
      {createCategoryOpen && (
        <Modal
          open={createCategoryOpen}
          onClose={() => setCreateCategoryOpen(false)}
          title="Create New Role Category"
          width="md"
        >
          <form onSubmit={handleCreateCategory} className="space-y-4 py-2">
            <Field
              name="catName"
              label="Category Name"
              hint="e.g. Catalog Specialist, Finance Lead, Logistics Coordinator"
            >
              <input
                id="catName"
                type="text"
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="e.g. Catalog Editor"
                className="w-full border border-outline-variant/30 bg-surface px-4 py-2 font-body text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </Field>

            <Field
              name="baseRole"
              label="Base Role"
              hint="Inherits security bounds from base system role."
            >
              <Select
                id="baseRole"
                value={newCatRole}
                onChange={(e) => setNewCatRole(e.target.value as StaffRole)}
              >
                <option value="SUPPORT_STAFF">CS Member (Read-only catalog & pricing)</option>
                <option value="MANAGER">Moderator (Supervisor with case assignment)</option>
                <option value="ADMIN">Main Admin (Operations & approval authority)</option>
              </Select>
            </Field>

            <Field name="catDesc" label="Description & Purpose">
              <textarea
                id="catDesc"
                rows={3}
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Describe responsibilities and workflow scope..."
                className="w-full border border-outline-variant/30 bg-surface px-4 py-2 font-body text-sm text-on-surface focus:border-primary focus:outline-none"
              />
            </Field>

            <div className="flex justify-end gap-3 border-t border-outline-variant/15 pt-4">
              <button
                type="button"
                onClick={() => setCreateCategoryOpen(false)}
                className="border border-outline-variant/30 px-4 py-2 text-xs font-bold uppercase tracking-[0.15em] text-secondary hover:text-on-surface"
              >
                Cancel
              </button>
              <PrimaryButton type="submit">Create Category</PrimaryButton>
            </div>
          </form>
        </Modal>
      )}

      {/* ─── Delete Staff Modal ─────────────────────────────────────── */}
      <ConfirmModal
        open={deleteTarget !== null}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteStaff}
        title="Delete Staff Account?"
        message={
          deleteTarget
            ? `Permanently remove ${deleteTarget.firstName} ${deleteTarget.lastName} (${deleteTarget.email})? They will immediately lose access and this action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Staff"
        tone="danger"
        busy={deleting}
      />

      {/* ─── Invite Admin / Staff Modal ───────────────────────────────── */}
      {token && (
        <InviteAdminModal
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          token={token}
          onCreated={() => {
            void loadStaff();
            setSuccessMsg('New staff member added successfully.');
          }}
        />
      )}
    </PageShell>
  );
}
