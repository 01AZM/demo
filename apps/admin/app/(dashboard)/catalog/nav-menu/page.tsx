'use client';

import { PageShell } from '@/components/page-shell';
import { NavMenuPage } from '@/components/nav-menu/nav-menu-page';

export default function NavMenuRoute() {
  return (
    <PageShell
      title="Nav Menu"
      description="Admin sidebar menu items & storefront navigation. Toggle menus on/off and reorder items."
      breadcrumbs={[
        { label: 'Catalog', href: '/catalog/categories' },
        { label: 'Nav Menu' },
      ]}
    >
      <NavMenuPage />
    </PageShell>
  );
}