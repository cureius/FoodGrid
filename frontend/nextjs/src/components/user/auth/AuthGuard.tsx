'use client';

// Browsing the customer app (menu, cart, etc.) no longer requires login up
// front. Login is asked for only at the point an action actually needs a
// customer identity (e.g. placing an order in checkout, or viewing
// account/order history), via LoginSheet at that call site.
//
// This component is kept as a passthrough (rather than removed) so the
// layout doesn't need to change, and so a future page-level guard has an
// obvious place to live.
export default function AuthGuard({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
