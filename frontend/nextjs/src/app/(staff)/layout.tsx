'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Navbar } from '@/components/ui/Navbar';
import { StaffProvider } from '@/contexts/StaffContext';
import { OutletProvider } from '@/contexts/OutletContext';
import { OfflineProvider } from '@/lib/offline/OfflineProvider';
import { useRememberOrigin } from '@/lib/navOrigin';

export default function StaffRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  useRememberOrigin();
  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);

  // Don't require auth on login page
  const isLoginPage = pathname === '/staff-login';

  useEffect(() => {
    if (isLoginPage) {
      setIsAuthorized(true);
      return;
    }

    // Check for staff access token
    const token = typeof window !== 'undefined' ? sessionStorage.getItem('fg_staff_access_token') : null;
    if (!token) {
      // No token, redirect to login
      if (typeof window !== 'undefined') {
        window.location.href = '/staff-login';
      }
      return;
    }

    // Token exists, allow access
    setIsAuthorized(true);
  }, [pathname, isLoginPage]);

  // Show nothing while checking auth
  if (isAuthorized === null) {
    return (
      <OutletProvider>
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-secondary)',
        }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{
              width: 40,
              height: 40,
              border: '4px solid var(--component-border)',
              borderTopColor: 'var(--primary)',
              borderRadius: '50%',
              animation: 'spin 1s linear infinite',
              margin: '0 auto 16px',
            }} />
            <p style={{ color: 'var(--text-secondary)', fontSize: 14 }}>Loading...</p>
          </div>
          <style jsx>{`
          @keyframes spin {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
          }
        `}</style>
        </div>
      </OutletProvider>
    );
  }

  // Login page doesn't need the navbar layout or context (it still needs the offline layer so
  // changes saved while offline sync as soon as staff sign in again)
  if (isLoginPage) {
    return <OfflineProvider>{children}</OfflineProvider>;
  }

  // All other pages get the navbar layout and staff context
  return (
    <OfflineProvider>
      <OutletProvider>
        <StaffProvider>
          <Navbar />
          {children}
        </StaffProvider>
      </OutletProvider>
    </OfflineProvider>
  );
}
