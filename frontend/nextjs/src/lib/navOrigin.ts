'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const KEY = 'fg:order-entry-origin';

/** Remembers the last page the user was on that isn't the order-entry screen, so leaving it can go back there. */
export function useRememberOrigin() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname || pathname.includes('/orders/new') || pathname.endsWith('/login') || pathname === '/staff-login') return;
    try { sessionStorage.setItem(KEY, pathname); } catch { /* storage unavailable */ }
  }, [pathname]);
}

/** Where to go when leaving order entry: the page the user came from, else the orders list. */
export function orderEntryExitPath(basePath: string): string {
  try {
    const p = sessionStorage.getItem(KEY);
    if (p && p.startsWith('/') && !p.includes('/orders/new')) return p;
  } catch { /* storage unavailable */ }
  return `${basePath}/orders`;
}
