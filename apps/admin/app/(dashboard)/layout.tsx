'use client';

import { useSession, signOut } from 'next-auth/react';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Sidebar } from '@/components/sidebar';
import { TopHeader } from '@/components/top-header';
import { HREF_TO_SLUG, canAccessPage } from '@/lib/permissions';

function getSlugForPath(pathname: string | null): string | null {
  if (!pathname) return null;
  if (pathname === '/') return 'dashboard';
  if (HREF_TO_SLUG[pathname]) return HREF_TO_SLUG[pathname];
  for (const [href, slug] of Object.entries(HREF_TO_SLUG)) {
    if (href !== '/' && (pathname === href || pathname.startsWith(`${href}/`))) {
      return slug;
    }
  }
  return null;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login');
    }
  }, [status, router]);

  // Auto-close mobile sidebar when navigating to a new route
  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  // Lock body scroll on small devices when mobile drawer is open
  useEffect(() => {
    if (sidebarOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [sidebarOpen]);

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="font-body text-xs uppercase tracking-[0.2em] text-secondary">Loading</div>
      </div>
    );
  }

  if (!session) {
    return null;
  }

  const userRole = session.user?.role;
  const userPermissions = session.user?.permissions;
  const pageSlug = getSlugForPath(pathname);
  const isAllowed = !pageSlug || canAccessPage(userRole, userPermissions, pageSlug);

  return (
    <div className="min-h-screen bg-background">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <TopHeader
        userEmail={session.user?.email ?? ''}
        userRole={session.user?.role ?? 'ADMIN'}
        onSignOut={() => signOut({ callbackUrl: '/login' })}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
      />
      <main className="min-h-screen px-4 pb-12 pt-20 transition-all duration-300 ease-editorial sm:px-6 sm:pt-24 lg:ml-64 lg:px-8">
        {!isAllowed ? (
          <div className="mx-auto max-w-xl py-24 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-500/10 text-red-500">
              <span className="material-symbols-outlined text-3xl">lock</span>
            </div>
            <h2 className="font-headline text-2xl font-bold tracking-tight text-on-surface">
              Access Restricted
            </h2>
            <p className="mt-2 font-body text-sm text-secondary">
              You do not have permission to access this module ({pageSlug}). Please contact your system administrator if you require access.
            </p>
            <div className="mt-6">
              <button
                type="button"
                onClick={() => router.push('/')}
                className="inline-flex items-center gap-2 border border-primary bg-primary px-6 py-2.5 text-xs font-bold uppercase tracking-[0.15em] text-on-primary transition-colors hover:bg-primary/90"
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
