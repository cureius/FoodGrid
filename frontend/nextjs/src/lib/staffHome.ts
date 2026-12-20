/**
 * Pages an outlet can choose as the landing page for its staff after sign-in.
 * The backend stores the key (never a path), so a stored value can never redirect off-site.
 */
export type DefaultStaffPage = "DASHBOARD" | "POS" | "ORDERS" | "NEW_ORDER" | "TABLES" | "HISTORY" | "INVENTORY";

export const DEFAULT_STAFF_PAGES: { value: DefaultStaffPage; label: string; path: string; hint: string }[] = [
  { value: "DASHBOARD", label: "Dashboard", path: "/dashboard", hint: "Sales and activity overview (default)." },
  { value: "POS", label: "POS home", path: "/pos", hint: "Live table grid and quick takeaway/delivery." },
  { value: "ORDERS", label: "Orders", path: "/orders", hint: "Running orders board." },
  { value: "NEW_ORDER", label: "New order", path: "/orders/new", hint: "Straight into taking an order." },
  { value: "TABLES", label: "Tables", path: "/tables", hint: "Table management and floor plan." },
  { value: "HISTORY", label: "Order history", path: "/history", hint: "Past orders." },
  { value: "INVENTORY", label: "Inventory", path: "/inventory", hint: "Menu and stock." },
];

/** Route for a stored value; anything unknown or missing falls back to the dashboard. */
export function staffHomePath(value: string | null | undefined): string {
  return DEFAULT_STAFF_PAGES.find((p) => p.value === value)?.path ?? "/dashboard";
}

/** Landing route for the outlet the staff member signed in to (saved in sessionStorage at login). */
export function storedStaffHomePath(): string {
  if (typeof window === "undefined") return "/dashboard";
  try {
    const outlet = JSON.parse(sessionStorage.getItem("fg_staff_outlet") ?? "null");
    return staffHomePath(outlet?.defaultStaffPage);
  } catch {
    return "/dashboard";
  }
}
