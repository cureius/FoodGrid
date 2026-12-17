export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8080";

const ADMIN_SESSION_KEYS = [
  "fg_admin_access_token", "fg_admin_refresh_token",
  "fg_client_admin_access_token", "fg_client_admin_refresh_token", "fg_client_admin_user",
  "fg_tenant_admin_access_token", "fg_tenant_admin_refresh_token",
  "fg_staff_access_token", "fg_staff_refresh_token", "fg_staff_user",
];

/**
 * Called when an admin/staff-side API call comes back 401: the token is
 * invalid or expired, so clear the stale session and send the user to the
 * login page for whichever admin section they're in. Not used by the
 * customer /user/* app, which intentionally allows browsing while logged out.
 */
export function handleUnauthorized(): void {
  if (typeof window === "undefined") return;
  const path = window.location.pathname;

  // Already on a login page; avoid a redirect loop.
  if (path.includes("-login") || path === "/client-admin/login") return;

  let loginPath = "/staff-login";
  if (path.startsWith("/client-admin")) {
    loginPath = "/client-admin/login";
  } else if (path.startsWith("/tenant-admin") || path.startsWith("/internal-admin")) {
    loginPath = "/tenant-admin-login";
  }

  ADMIN_SESSION_KEYS.forEach((k) => sessionStorage.removeItem(k));
  window.location.href = loginPath;
}

export type PaginatedResponse<T> = {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
};
