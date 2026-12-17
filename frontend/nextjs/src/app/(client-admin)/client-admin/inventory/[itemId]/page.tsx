'use client';

import MenuItemDetailsPage from '@/components/pos/MenuItemDetailsPage';

export default function Page({ params }: { params: { itemId: string } }) {
  return <MenuItemDetailsPage itemId={params.itemId} basePath="/client-admin" />;
}
