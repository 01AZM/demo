import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { noindexRobots } from '@/lib/seo/metadata';
import { AccountNav, AccountHeaderLogout } from './account-nav';

export const metadata: Metadata = {
  title: 'Account',
  robots: noindexRobots,
};

// Account pages are auth-gated; never statically prerender.
export const dynamic = 'force-dynamic';

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session) redirect('/login');

  return (
    <div className="mx-auto max-w-[1440px] px-6 pb-20 pt-28 lg:px-12">
      <div className="mb-8 flex flex-row items-center justify-between border-b border-border pb-6">
        <div>
          <h1 className="text-2xl font-medium uppercase tracking-[0.2em] text-ink md:text-3xl">
            My Account
          </h1>
          <p className="mt-1 text-xs text-muted">
            Signed in as <strong className="text-ink">{session.user?.email}</strong>
          </p>
        </div>
        <AccountHeaderLogout />
      </div>
      <div className="grid gap-10 lg:grid-cols-[200px_1fr]">
        <AccountNav />
        <div>{children}</div>
      </div>
    </div>
  );
}
