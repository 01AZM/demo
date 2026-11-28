'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { LogOut } from 'lucide-react';

const ACCOUNT_NAV = [
  { label: 'Profile', href: '/account' },
  { label: 'Orders', href: '/account/orders' },
  { label: 'Returns', href: '/account/returns' },
  { label: 'Wishlist', href: '/account/wishlist' },
  { label: 'Addresses', href: '/account/addresses' },
];

export function AccountNav() {
  const pathname = usePathname();

  const handleLogout = async () => {
    await signOut({ callbackUrl: '/login' });
  };

  return (
    <nav className="flex flex-wrap items-center gap-3 border-b border-border pb-4 lg:flex-col lg:items-stretch lg:gap-1.5 lg:border-b-0 lg:border-r lg:border-border lg:pb-0 lg:pr-8">
      {ACCOUNT_NAV.map((item) => {
        const isActive = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`whitespace-nowrap px-2.5 py-1.5 text-sm transition-colors rounded-sm ${
              isActive
                ? 'bg-ink text-paper font-medium'
                : 'text-muted hover:text-ink hover:bg-muted-bg/30'
            }`}
          >
            {item.label}
          </Link>
        );
      })}

      <div className="pt-2 mt-2 border-t border-border/60 lg:block hidden" />

      <button
        type="button"
        onClick={handleLogout}
        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-error border border-error/30 bg-error/5 hover:bg-error/15 rounded-sm transition-colors"
      >
        <LogOut className="h-3.5 w-3.5" />
        <span>Logout</span>
      </button>
    </nav>
  );
}

export function AccountHeaderLogout() {
  const handleLogout = async () => {
    await signOut({ callbackUrl: '/login' });
  };

  return (
    <button
      type="button"
      onClick={handleLogout}
      className="inline-flex items-center gap-2 border border-red-600/40 bg-red-50 text-red-700 px-4 py-2 text-xs font-bold uppercase tracking-widest hover:bg-red-100 transition-colors"
    >
      <LogOut className="h-3.5 w-3.5" />
      <span>Logout</span>
    </button>
  );
}
