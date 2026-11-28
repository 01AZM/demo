import type { Metadata } from 'next';
import { buildMetadata, noindexRobots } from '@/lib/seo/metadata';

export const metadata: Metadata = buildMetadata({
  title: 'Search',
  description: 'Search the Denimisia catalogue.',
  pathname: '/search',
  robots: noindexRobots,
});

export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
