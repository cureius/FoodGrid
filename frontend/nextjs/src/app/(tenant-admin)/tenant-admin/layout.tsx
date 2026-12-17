'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import TenantAdminLayout from '@/components/layout/TenantAdminLayout';
import { isTenantAdminToken } from '@/lib/utils/admin';

export default function TenantAdminRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);

  useEffect(() => {
    const token = sessionStorage.getItem('fg_tenant_admin_access_token');
    if (!token) {
      // No token, redirect to login
      window.location.href = '/tenant-admin-login';
      return;
    }

    // Check if user has TENANT_ADMIN role
    if (!isTenantAdminToken(token)) {
      // Clear invalid tokens
      sessionStorage.removeItem('fg_tenant_admin_access_token');
      sessionStorage.removeItem('fg_tenant_admin_refresh_token');
      // Always redirect to tenant-admin login - let user login with correct credentials
      window.location.href = '/tenant-admin-login';
      return;
    }

    setIsAuthorized(true);
  }, [pathname]);

  // Show nothing while checking auth
  if (isAuthorized === null) {
    return null;
  }

  // All pages in this layout get the sidebar layout
  return <TenantAdminLayout>{children}</TenantAdminLayout>;
}
