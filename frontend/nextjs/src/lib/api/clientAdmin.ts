import { handleUnauthorized } from "./common";
import type { DefaultStaffPage } from "../staffHome";
const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8080";

/**
 * Converts a relative file path to an absolute URL.
 * If the path is already an absolute URL (http:// or https://), returns it as-is.
 * Otherwise, prepends the API base URL and /uploads/ prefix.
 */
export function getImageUrl(imagePath: string | null | undefined): string | null {
  if (!imagePath) return null;
  
  // If it's already an absolute URL, return as-is
  if (imagePath.startsWith('http://') || imagePath.startsWith('https://') || imagePath.startsWith('data:')) {
    return imagePath;
  }
  
  // If it starts with /, it's already a relative URL from the root
  if (imagePath.startsWith('/')) {
    return `${imagePath}`;
  }
  
  // Otherwise, it's a relative file path - prepend /uploads/
  return `${imagePath}`;
}

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {})
    },
    cache: "no-store"
  });

  if (!res.ok) {


    if (res.status === 401) {


      handleUnauthorized();


    }
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.message) msg = body.message;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const contentType = res.headers.get("content-type");
  if (!contentType || !contentType.includes("application/json")) return null as T;

  const text = await res.text();
  if (!text || text.trim().length === 0) return null as T;

  try {
    return JSON.parse(text) as T;
  } catch {
    return null as T;
  }
}

function getAuthHeader(): Record<string, string> {
  if (typeof window === "undefined") return {};
  
  // Determine if we are in the client-admin section or staff section
  const isClientAdmin = window.location.pathname.startsWith('/client-admin') || 
                        window.location.pathname.startsWith('/tenant-admin') ||
                        window.location.pathname.startsWith('/internal-admin');
  
  const token = isClientAdmin 
    ? sessionStorage.getItem("fg_client_admin_access_token")
    : sessionStorage.getItem("fg_staff_access_token");
    
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// Rename clientAdminAuthHeader to a more generic name if needed, or keep for compatibility
const clientAdminAuthHeader = getAuthHeader;

// Backend currently exposes these as /api/v1/admin/*; client-admin is a UI separation.
export function adminLogin(input: { email: string; password: string }) {
  return http<any>(`/api/v1/admin/auth/login`, {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export type ServiceMode = 'QSR' | 'CAFE' | 'FINE_DINE';

export const SERVICE_MODES: { value: ServiceMode; label: string; hint: string }[] = [
  { value: 'QSR', label: 'QSR', hint: 'Counter-first: order, pay, token. Tables optional.' },
  { value: 'CAFE', label: 'Cafe', hint: 'Hybrid: counter orders plus table service.' },
  { value: 'FINE_DINE', label: 'Fine dine', hint: 'Table-first: captain, multiple rounds, bill at the end.' },
];

export type OutletUpsertInput = {
  name: string;
  timezone: string;
  ownerId: string;
  status?: string;
  serviceMode?: ServiceMode;
  /** Kitchen order tickets: dine-in orders are sent to the kitchen and a KOT is printed */
  kotEnabled?: boolean;
  /** Page staff land on after signing in at this outlet */
  defaultStaffPage?: DefaultStaffPage;
};

export function listOutlets() {
  return http<any[]>(`/api/v1/admin/outlets`, {
    method: "GET",
    headers: {
      ...clientAdminAuthHeader()
    }
  });
}

export function createOutlet(input: OutletUpsertInput) {
  return http<any>(`/api/v1/admin/outlets`, {
    method: "POST",
    headers: {
      ...clientAdminAuthHeader()
    },
    body: JSON.stringify(input)
  });
}

export function updateOutlet(outletId: string, input: OutletUpsertInput) {
  return http<any>(`/api/v1/admin/outlets/${encodeURIComponent(outletId)}`, {
    method: "PUT",
    headers: {
      ...clientAdminAuthHeader()
    },
    body: JSON.stringify(input)
  });
}

export function deleteOutlet(outletId: string) {
  return http<void>(`/api/v1/admin/outlets/${encodeURIComponent(outletId)}`, {
    method: "DELETE",
    headers: {
      ...clientAdminAuthHeader()
    }
  });
}

export type EmployeeUpsertInput = {
  displayName: string;
  email: string;
  avatarUrl?: string;
  status?: string;
  pin?: string;
};

export function listEmployees(outletId: string) {
  return http<any[]>(`/api/v1/admin/outlets/${encodeURIComponent(outletId)}/employees`, {
    method: "GET",
    headers: {
      ...clientAdminAuthHeader()
    }
  });
}

export function createEmployee(outletId: string, input: EmployeeUpsertInput) {
  return http<any>(`/api/v1/admin/outlets/${encodeURIComponent(outletId)}/employees`, {
    method: "POST",
    headers: {
      ...clientAdminAuthHeader()
    },
    body: JSON.stringify(input)
  });
}

export function updateEmployee(outletId: string, employeeId: string, input: EmployeeUpsertInput) {
  return http<any>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/employees/${encodeURIComponent(employeeId)}`,
    {
      method: "PUT",
      headers: {
        ...clientAdminAuthHeader()
      },
      body: JSON.stringify(input)
    }
  );
}

export function deleteEmployee(outletId: string, employeeId: string) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/employees/${encodeURIComponent(employeeId)}`,
    {
      method: "DELETE",
      headers: {
        ...clientAdminAuthHeader()
      }
    }
  );
}

// ─────────────────────────────────────────────────────────────
// Tables (Dining Tables)
// ─────────────────────────────────────────────────────────────

export type TableUpsertInput = {
  tableCode: string;
  displayName: string;
  capacity?: number;
  status?: string;
};

export function listTables(outletId: string) {
  return http<any[]>(`/api/v1/admin/outlets/${encodeURIComponent(outletId)}/tables`, {
    method: "GET",
    headers: {
      ...clientAdminAuthHeader()
    }
  });
}

export function createTable(outletId: string, input: TableUpsertInput) {
  return http<any>(`/api/v1/admin/outlets/${encodeURIComponent(outletId)}/tables`, {
    method: "POST",
    headers: {
      ...clientAdminAuthHeader()
    },
    body: JSON.stringify(input)
  });
}

export function updateTable(outletId: string, tableId: string, input: TableUpsertInput) {
  return http<any>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/tables/${encodeURIComponent(tableId)}`,
    {
      method: "PUT",
      headers: {
        ...clientAdminAuthHeader()
      },
      body: JSON.stringify(input)
    }
  );
}

export function deleteTable(outletId: string, tableId: string) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/tables/${encodeURIComponent(tableId)}`,
    {
      method: "DELETE",
      headers: {
        ...clientAdminAuthHeader()
      }
    }
  );
}

// ─────────────────────────────────────────────────────────────
// Floors & floor plan
// ─────────────────────────────────────────────────────────────

export type FloorResponse = {
  id: string;
  outletId: string;
  name: string;
  sortOrder: number;
  width: number;
  height: number;
  /** JSON string: {"walls":[{id,x1,y1,x2,y2}]} */
  layoutJson: string | null;
};

export type TableShape = "RECT" | "SQUARE" | "ROUND";

export type TablePlacementInput = {
  tableId: string;
  floorId: string | null;
  x: number | null;
  y: number | null;
  width?: number;
  height?: number;
  rotation?: number;
  shape?: TableShape;
  capacity?: number;
};

const floorsBase = (outletId: string) => `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/floors`;

export function listFloors(outletId: string) {
  return http<FloorResponse[]>(floorsBase(outletId), { method: "GET", headers: { ...clientAdminAuthHeader() } });
}

export function createFloor(outletId: string, input: { name: string; width?: number; height?: number }) {
  return http<FloorResponse>(floorsBase(outletId), {
    method: "POST",
    headers: { ...clientAdminAuthHeader() },
    body: JSON.stringify(input)
  });
}

export function updateFloor(outletId: string, floorId: string, input: { name: string; width?: number; height?: number }) {
  return http<FloorResponse>(`${floorsBase(outletId)}/${encodeURIComponent(floorId)}`, {
    method: "PUT",
    headers: { ...clientAdminAuthHeader() },
    body: JSON.stringify(input)
  });
}

export function deleteFloor(outletId: string, floorId: string) {
  return http<void>(`${floorsBase(outletId)}/${encodeURIComponent(floorId)}`, {
    method: "DELETE",
    headers: { ...clientAdminAuthHeader() }
  });
}

/** Saves the drawn walls and the table placements of one floor atomically; returns every table of the outlet. */
export function saveFloorLayout(
  outletId: string,
  floorId: string,
  input: { layoutJson: string; width?: number; height?: number; tables: TablePlacementInput[] }
) {
  return http<any[]>(`${floorsBase(outletId)}/${encodeURIComponent(floorId)}/layout`, {
    method: "PUT",
    headers: { ...clientAdminAuthHeader() },
    body: JSON.stringify(input)
  });
}

// ─────────────────────────────────────────────────────────────
// Menu Categories
// ─────────────────────────────────────────────────────────────

export type MenuCategoryResponse = {
  id: string;
  outletId: string;
  name: string;
  sortOrder: number;
  status: string;
};

export type MenuCategoryUpsertInput = {
  name: string;
  sortOrder?: number;
  status?: string;
};

export function listMenuCategories(outletId: string) {
  return http<MenuCategoryResponse[]>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/categories`,
    {
      method: "GET",
      headers: {
        ...clientAdminAuthHeader()
      }
    }
  );
}

export function createMenuCategory(outletId: string, input: MenuCategoryUpsertInput) {
  return http<MenuCategoryResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/categories`,
    {
      method: "POST",
      headers: {
        ...clientAdminAuthHeader()
      },
      body: JSON.stringify(input)
    }
  );
}

export function updateMenuCategory(outletId: string, categoryId: string, input: MenuCategoryUpsertInput) {
  return http<MenuCategoryResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/categories/${encodeURIComponent(categoryId)}`,
    {
      method: "PUT",
      headers: {
        ...clientAdminAuthHeader()
      },
      body: JSON.stringify(input)
    }
  );
}

export function deleteMenuCategory(outletId: string, categoryId: string) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/categories/${encodeURIComponent(categoryId)}`,
    {
      method: "DELETE",
      headers: {
        ...clientAdminAuthHeader()
      }
    }
  );
}

export function deleteMenuCategoriesBatch(outletId: string, categoryIds: string[]) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/categories/delete-batch`,
    {
      method: "POST",
      headers: {
        ...clientAdminAuthHeader()
      },
      body: JSON.stringify(categoryIds)
    }
  );
}

// ─────────────────────────────────────────────────────────────
// Menu Items
// ─────────────────────────────────────────────────────────────

export type MenuItemImageResponse = {
  id: string;
  imageUrl: string;
  sortOrder: number;
  isPrimary: boolean;
};

export type MenuItemImageUpsertInput = {
  imageUrl: string;
  sortOrder?: number;
  isPrimary?: boolean;
};

export type MenuItemRecipeResponse = {
  id: string;
  menuItemId: string;
  ingredientId: string;
  ingredientName: string | null;
  unitId: string;
  unitName: string | null;
  unitAbbreviation: string | null;
  quantity: number;
  notes: string | null;
  isOptional: boolean;
  sortOrder: number;
};

export type MenuItemRecipeUpsertInput = {
  ingredientId: string;
  quantity: number;
  unitId: string;
  notes?: string | null;
  isOptional?: boolean;
  sortOrder?: number;
};

export type MenuItemResponse = {
  id: string;
  outletId: string;
  categoryId: string | null;
  categoryName: string | null;
  name: string;
  description: string | null;
  isVeg: boolean;
  basePrice: number;
  status: 'ACTIVE' | 'INACTIVE';
  images: MenuItemImageResponse[];
  primaryImageUrl: string | null;
  recipes: MenuItemRecipeResponse[];
};

export type MenuItemUpsertInput = {
  categoryId?: string | null;
  name: string;
  description?: string | null;
  isVeg?: boolean;
  basePrice: number;
  status?: 'ACTIVE' | 'INACTIVE';
  images?: MenuItemImageUpsertInput[];
};

export function listMenuItems(outletId: string, params?: { categoryId?: string; status?: string }) {
  const searchParams = new URLSearchParams();
  if (params?.categoryId) searchParams.set('categoryId', params.categoryId);
  if (params?.status) searchParams.set('status', params.status);
  const query = searchParams.toString();
  
  return http<MenuItemResponse[]>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items${query ? `?${query}` : ''}`,
    {
      method: "GET",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function getMenuItem(outletId: string, itemId: string) {
  return http<MenuItemResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items/${encodeURIComponent(itemId)}`,
    {
      method: "GET",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function createMenuItem(outletId: string, input: MenuItemUpsertInput) {
  return http<MenuItemResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function updateMenuItem(outletId: string, itemId: string, input: MenuItemUpsertInput) {
  return http<MenuItemResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items/${encodeURIComponent(itemId)}`,
    {
      method: "PUT",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function deleteMenuItem(outletId: string, itemId: string) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items/${encodeURIComponent(itemId)}`,
    {
      method: "DELETE",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function deleteMenuItemsBatch(outletId: string, itemIds: string[]) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items/delete-batch`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(itemIds)
    }
  );
}

// ─────────────────────────────────────────────────────────────
// Menu Item Recipes
// ─────────────────────────────────────────────────────────────

export function getMenuItemRecipes(outletId: string, menuItemId: string) {
  return http<MenuItemRecipeResponse[]>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items/${encodeURIComponent(menuItemId)}/recipes`,
    {
      method: "GET",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function createMenuItemRecipe(outletId: string, menuItemId: string, input: MenuItemRecipeUpsertInput) {
  return http<MenuItemRecipeResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items/${encodeURIComponent(menuItemId)}/recipes`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function updateMenuItemRecipe(outletId: string, menuItemId: string, recipeId: string, input: MenuItemRecipeUpsertInput) {
  return http<MenuItemRecipeResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items/${encodeURIComponent(menuItemId)}/recipes/${encodeURIComponent(recipeId)}`,
    {
      method: "PUT",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function deleteMenuItemRecipe(outletId: string, menuItemId: string, recipeId: string) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items/${encodeURIComponent(menuItemId)}/recipes/${encodeURIComponent(recipeId)}`,
    {
      method: "DELETE",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function upsertMenuItemRecipes(outletId: string, menuItemId: string, recipes: MenuItemRecipeUpsertInput[]) {
  return http<MenuItemRecipeResponse[]>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/items/${encodeURIComponent(menuItemId)}/recipes`,
    {
      method: "PUT",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(recipes)
    }
  );
}

// ─────────────────────────────────────────────────────────────
// Image Upload
// ─────────────────────────────────────────────────────────────

export type ImageUploadResponse = {
  id: string;
  filePath: string;
  imageUrl: string;
  fileName: string | null;
  contentType: string | null;
};

async function httpMultipart<T>(path: string, formData: FormData): Promise<T> {
  const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8080";
  const token = typeof window !== "undefined" ? sessionStorage.getItem("fg_client_admin_access_token") : null;
  
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      // Don't set content-type for FormData - browser will set it with boundary
    },
    body: formData,
    cache: "no-store"
  });

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.message) msg = body.message;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const contentType = res.headers.get("content-type");
  if (!contentType || !contentType.includes("application/json")) return null as T;

  const text = await res.text();
  if (!text || text.trim().length === 0) return null as T;

  try {
    return JSON.parse(text) as T;
  } catch {
    return null as T;
  }
}

export function uploadMenuItemImage(
  outletId: string,
  menuItemId: string,
  file: File,
  options?: { isPrimary?: boolean; sortOrder?: number }
): Promise<ImageUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  if (options?.isPrimary !== undefined) {
    formData.append("isPrimary", String(options.isPrimary));
  }
  if (options?.sortOrder !== undefined) {
    formData.append("sortOrder", String(options.sortOrder));
  }

  return httpMultipart<ImageUploadResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/images/menu-items/${encodeURIComponent(menuItemId)}`,
    formData
  );
}

// ─────────────────────────────────────────────────────────────
// Ingredient Categories
// ─────────────────────────────────────────────────────────────

export type IngredientCategoryResponse = {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  sortOrder: number;
  status: 'ACTIVE' | 'INACTIVE';
};

export type IngredientCategoryUpsertInput = {
  name: string;
  description?: string;
  icon?: string;
  sortOrder?: number;
  status?: 'ACTIVE' | 'INACTIVE';
};

export function listIngredientCategories(outletId: string) {
  return http<IngredientCategoryResponse[]>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/categories`,
    {
      method: "GET",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function createIngredientCategory(outletId: string, input: IngredientCategoryUpsertInput) {
  return http<IngredientCategoryResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/categories`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function updateIngredientCategory(outletId: string, categoryId: string, input: IngredientCategoryUpsertInput) {
  return http<IngredientCategoryResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/categories/${encodeURIComponent(categoryId)}`,
    {
      method: "PUT",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function deleteIngredientCategory(outletId: string, categoryId: string) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/categories/${encodeURIComponent(categoryId)}`,
    {
      method: "DELETE",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function deleteIngredientCategoriesBatch(outletId: string, categoryIds: string[]) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/categories/delete-batch`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(categoryIds)
    }
  );
}

// ─────────────────────────────────────────────────────────────
// Units of Measure
// ─────────────────────────────────────────────────────────────

export type UnitOfMeasureResponse = {
  id: string;
  name: string;
  abbreviation: string;
  unitType: 'WEIGHT' | 'VOLUME' | 'COUNT' | 'LENGTH';
  baseUnitId: string | null;
  conversionFactor: number | null;
  status: 'ACTIVE' | 'INACTIVE';
};

export type UnitOfMeasureUpsertInput = {
  name: string;
  abbreviation: string;
  unitType: 'WEIGHT' | 'VOLUME' | 'COUNT' | 'LENGTH';
  baseUnitId?: string;
  conversionFactor?: number;
  status?: 'ACTIVE' | 'INACTIVE';
};

export function listUnitsOfMeasure(outletId: string) {
  return http<UnitOfMeasureResponse[]>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/units`,
    {
      method: "GET",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function createUnitOfMeasure(outletId: string, input: UnitOfMeasureUpsertInput) {
  return http<UnitOfMeasureResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/units`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function updateUnitOfMeasure(outletId: string, unitId: string, input: UnitOfMeasureUpsertInput) {
  return http<UnitOfMeasureResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/units/${encodeURIComponent(unitId)}`,
    {
      method: "PUT",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function deleteUnitOfMeasure(outletId: string, unitId: string) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/units/${encodeURIComponent(unitId)}`,
    {
      method: "DELETE",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function deleteUnitsOfMeasureBatch(outletId: string, unitIds: string[]) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/units/delete-batch`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(unitIds)
    }
  );
}

// ─────────────────────────────────────────────────────────────
// Suppliers
// ─────────────────────────────────────────────────────────────

export type SupplierResponse = {
  id: string;
  name: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  status: 'ACTIVE' | 'INACTIVE';
};

export type SupplierUpsertInput = {
  name: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  address?: string;
  notes?: string;
  status?: 'ACTIVE' | 'INACTIVE';
};

export function listSuppliers(outletId: string) {
  return http<SupplierResponse[]>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/suppliers`,
    {
      method: "GET",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function createSupplier(outletId: string, input: SupplierUpsertInput) {
  return http<SupplierResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/suppliers`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function updateSupplier(outletId: string, supplierId: string, input: SupplierUpsertInput) {
  return http<SupplierResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/suppliers/${encodeURIComponent(supplierId)}`,
    {
      method: "PUT",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function deleteSupplier(outletId: string, supplierId: string) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/suppliers/${encodeURIComponent(supplierId)}`,
    {
      method: "DELETE",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function deleteSuppliersBatch(outletId: string, supplierIds: string[]) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/suppliers/delete-batch`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(supplierIds)
    }
  );
}

// ─────────────────────────────────────────────────────────────
// Ingredients
// ─────────────────────────────────────────────────────────────

export type IngredientResponse = {
  id: string;
  categoryId: string | null;
  categoryName: string | null;
  sku: string | null;
  name: string;
  description: string | null;
  imageUrl: string | null;
  unitId: string;
  unitName: string | null;
  unitAbbreviation: string | null;
  costPrice: number;
  isSellable: boolean;
  sellingPrice: number | null;
  linkedMenuItemId: string | null;
  trackInventory: boolean;
  currentStock: number;
  reorderLevel: number | null;
  reorderQuantity: number | null;
  maxStockLevel: number | null;
  shelfLifeDays: number | null;
  storageInstructions: string | null;
  defaultSupplierId: string | null;
  defaultSupplierName: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  stockStatus: 'HIGH' | 'MEDIUM' | 'LOW' | 'OUT_OF_STOCK' | 'OVERSTOCKED' | 'NOT_TRACKED';
};

export type IngredientUpsertInput = {
  categoryId?: string;
  sku?: string;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  unitId: string;
  costPrice: number;
  isSellable?: boolean | null;
  sellingPrice?: number | null;
  linkedMenuItemId?: string | null;
  trackInventory?: boolean | null;
  currentStock?: number | null;
  reorderLevel?: number | null;
  reorderQuantity?: number | null;
  maxStockLevel?: number | null;
  shelfLifeDays?: number | null;
  storageInstructions?: string | null;
  defaultSupplierId?: string | null;
  status?: 'ACTIVE' | 'INACTIVE';
};

export function listIngredients(outletId: string, params?: { categoryId?: string; lowStock?: boolean }) {
  const searchParams = new URLSearchParams();
  if (params?.categoryId) searchParams.set('categoryId', params.categoryId);
  if (params?.lowStock) searchParams.set('lowStock', 'true');
  const query = searchParams.toString();
  
  return http<IngredientResponse[]>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/ingredients${query ? `?${query}` : ''}`,
    {
      method: "GET",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function getIngredient(outletId: string, ingredientId: string) {
  return http<IngredientResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/ingredients/${encodeURIComponent(ingredientId)}`,
    {
      method: "GET",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function createIngredient(outletId: string, input: IngredientUpsertInput) {
  return http<IngredientResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/ingredients`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function updateIngredient(outletId: string, ingredientId: string, input: IngredientUpsertInput) {
  return http<IngredientResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/ingredients/${encodeURIComponent(ingredientId)}`,
    {
      method: "PUT",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

export function deleteIngredient(outletId: string, ingredientId: string) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/ingredients/${encodeURIComponent(ingredientId)}`,
    {
      method: "DELETE",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function deleteIngredientsBatch(outletId: string, ingredientIds: string[]) {
  return http<void>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/ingredients/delete-batch`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(ingredientIds)
    }
  );
}

// ─────────────────────────────────────────────────────────────
// Stock Movements
// ─────────────────────────────────────────────────────────────

export type StockMovementType = 'PURCHASE' | 'USAGE' | 'WASTAGE' | 'ADJUSTMENT' | 'TRANSFER_IN' | 'TRANSFER_OUT' | 'RETURN' | 'OPENING_STOCK';

export type StockMovementResponse = {
  id: string;
  ingredientId: string;
  ingredientName: string | null;
  movementType: StockMovementType;
  quantity: number;
  unitId: string;
  unitAbbreviation: string | null;
  unitCost: number | null;
  totalCost: number | null;
  referenceType: string | null;
  referenceId: string | null;
  supplierId: string | null;
  supplierName: string | null;
  purchaseOrderNumber: string | null;
  invoiceNumber: string | null;
  wastageReason: string | null;
  stockBefore: number;
  stockAfter: number;
  notes: string | null;
  recordedByEmployeeId: string | null;
  recordedByEmployeeName: string | null;
  recordedAt: string;
};

export type StockMovementCreateInput = {
  ingredientId: string;
  movementType: StockMovementType;
  quantity: number;
  unitId: string;
  unitCost?: number;
  supplierId?: string;
  purchaseOrderNumber?: string;
  invoiceNumber?: string;
  wastageReason?: string;
  notes?: string;
};

export function listStockMovements(outletId: string, ingredientId?: string) {
  const query = ingredientId ? `?ingredientId=${encodeURIComponent(ingredientId)}` : '';
  return http<StockMovementResponse[]>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/stock-movements${query}`,
    {
      method: "GET",
      headers: { ...clientAdminAuthHeader() }
    }
  );
}

export function createStockMovement(outletId: string, input: StockMovementCreateInput) {
  return http<StockMovementResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/inventory/stock-movements`,
    {
      method: "POST",
      headers: { ...clientAdminAuthHeader() },
      body: JSON.stringify(input)
    }
  );
}

// Order Management APIs
export type OrderResponse = {
  id: string;
  outletId: string;
  deviceId: string;
  shiftId: string;
  employeeId: string;
  tableId: string | null;
  tableName: string | null;
  outletName?: string;
  orderType: string; // "DINE_IN" | "TAKEAWAY" | "DELIVERY"
  status: string; // "OPEN" | "KOT_SENT" | "SERVED" | "BILLED" | "PAID" | "CANCELLED"
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  grandTotal: number;
  notes: string | null;
  createdAt: string; // ISO date string
  sourceChannel?: string; // "FOODGRID" | "SWIGGY" | "ZOMATO"
  externalOrderId?: string;
  items: OrderItemResponse[];
};

export type OrderItemResponse = {
  id: string;
  itemId: string;
  itemName: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  status: string; // "OPEN" | "CANCELLED"
  imageUrl?: string | null;
};

export type OrderCreateInput = {
  orderType: string; // "DINE_IN" | "TAKEAWAY" | "DELIVERY"
  tableId?: string;
  customerName?: string;
  notes?: string;
};

export type OrderAddItemInput = {
  itemId: string;
  qty: number;
};

export function listOrders(limit?: number, outletId?: string, startDate?: string, endDate?: string) {
  const params = new URLSearchParams();
  if (limit) params.append('limit', limit.toString());
  if (outletId) params.append('outletId', outletId);
  if (startDate) params.append('startDate', startDate);
  if (endDate) params.append('endDate', endDate);
  const queryString = params.toString();
  return http<OrderResponse[]>(`/api/v1/pos/orders${queryString ? `?${queryString}` : ''}`, {
    method: "GET",
    headers: { ...clientAdminAuthHeader() }
  });
}

export function getOrder(orderId: string) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}`, {
    method: "GET",
    headers: { ...clientAdminAuthHeader() }
  });
}

export function createOrder(input: OrderCreateInput, outletId?: string) {
  return http<OrderResponse>(`/api/v1/pos/orders?outletId=${encodeURIComponent(outletId || '')}`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() },
    body: JSON.stringify(input)
  });
}

export function addOrderItem(orderId: string, input: OrderAddItemInput) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/items`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() },
    body: JSON.stringify(input)
  });
}

export function cancelOrderItem(orderId: string, orderItemId: string) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(orderItemId)}`, {
    method: "DELETE",
    headers: { ...clientAdminAuthHeader() }
  });
}

export function billOrder(orderId: string) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/bill`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() }
  });
}

export function markOrderServed(orderId: string) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/serve`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() }
  });
}

export function updateOrderStatus(orderId: string, status: string) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/status/${encodeURIComponent(status)}`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() }
  });
}

export function updateOrderItemStatus(orderId: string, itemId: string, status: string) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/status/${encodeURIComponent(status)}`, {
    method: "PATCH",
    headers: { ...clientAdminAuthHeader() }
  });
}

export type OrderTypePricingEntry = {
  menuItemId: string;
  orderType: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';
  price: number | null;
  available: boolean;
};

export type OrderTypePricingResponse = {
  enabled: boolean;
  entries: OrderTypePricingEntry[];
};

export function getOrderTypePricing(outletId: string) {
  return http<OrderTypePricingResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/order-type-pricing`,
    { method: "GET", headers: { ...clientAdminAuthHeader() } }
  );
}

export function saveItemOrderTypePricing(
  outletId: string,
  itemId: string,
  entries: { orderType: string; price: number | null; available: boolean }[]
) {
  return http<OrderTypePricingResponse>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/order-type-pricing/items/${encodeURIComponent(itemId)}`,
    { method: "PUT", headers: { ...clientAdminAuthHeader() }, body: JSON.stringify({ entries }) }
  );
}

export type MenuImportRow = {
  category: string;
  name: string;
  price: number | null;
  veg: boolean | null;
  description?: string;
  active?: boolean | null;
};

export type MenuImportResult = {
  dryRun: boolean;
  categoriesCreated: number;
  itemsCreated: number;
  itemsUpdated: number;
  itemsUnchanged: number;
  errors: { row: number; name: string; message: string }[];
};

export function importMenu(outletId: string, rows: MenuImportRow[], dryRun: boolean) {
  return http<MenuImportResult>(
    `/api/v1/admin/outlets/${encodeURIComponent(outletId)}/menu/import?dryRun=${dryRun}`,
    { method: "POST", headers: { ...clientAdminAuthHeader() }, body: JSON.stringify({ rows }) }
  );
}

export function applyOrderDiscount(orderId: string, type: 'FLAT' | 'PERCENT', value: number, reason: string) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/discount`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() },
    body: JSON.stringify({ type, value, reason })
  });
}

export function voidOrder(orderId: string, reason: string) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/void`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() },
    body: JSON.stringify({ reason })
  });
}

export function listActiveOrders(outletId: string) {
  return http<OrderResponse[]>(`/api/v1/pos/orders?active=true&outletId=${encodeURIComponent(outletId)}`, {
    method: "GET",
    headers: { ...clientAdminAuthHeader() }
  });
}

export function transferOrderTable(orderId: string, tableId: string) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/transfer-table`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() },
    body: JSON.stringify({ tableId })
  });
}

export function mergeOrders(targetOrderId: string, sourceOrderId: string) {
  return http<OrderResponse>(`/api/v1/pos/orders/${encodeURIComponent(targetOrderId)}/merge`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() },
    body: JSON.stringify({ sourceOrderId })
  });
}

export function deleteOrder(orderId: string) {
  return http<void>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}`, {
    method: "DELETE",
    headers: { ...clientAdminAuthHeader() }
  });
}

export type DashboardAnalytics = {
  summary: {
    totalOrders: number;
    totalRevenue: number;
    averageOrderValue: number;
    growthRate: number;
  };
  channelSplit: { label: string; count: number; revenue: number }[];
  topItemsByQuantity: { label: string; count: number; revenue: number }[];
  topItemsByRevenue: { label: string; count: number; revenue: number }[];
  topOutletsByRevenue: { label: string; count: number; revenue: number }[];
  categorySplit: { label: string; count: number; revenue: number }[];
  hourlyTrend: { hour: number; count: number; revenue: number }[];
  insights: string[];
};

export function getDashboardAnalytics(outletId: string, start?: string, end?: string) {
  const params = new URLSearchParams({ outletId });
  if (start) params.append("start", start);
  if (end) params.append("end", end);
  return http<DashboardAnalytics>(`/api/v1/admin/analytics?${params.toString()}`, {
    method: "GET",
    headers: { ...clientAdminAuthHeader() }
  });
}

export type PaymentCreateInput = {
  method: string; // "CASH" | "CARD" | "UPI" | "GATEWAY"
  amount: number;
};

export type PaymentResponse = {
  id: string;
  orderId: string;
  method: string;
  amount: number;
  status: string;
};

export function payOrder(orderId: string, input: PaymentCreateInput, idempotencyKey?: string) {
  const headers: Record<string, string> = { ...clientAdminAuthHeader() };
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }
  return http<PaymentResponse>(`/api/v1/pos/orders/${encodeURIComponent(orderId)}/payments`, {
    method: "POST",
    headers,
    body: JSON.stringify(input)
  });
}

export type PaymentLinkResponse = {
  transactionId: string;
  orderId: string;
  gatewayType: string;
  gatewayOrderId: string;
  paymentLink: string | null;
  amount: number;
  currency: string;
  status: string;
};

export function createPaymentLink(orderId: string, idempotencyKey?: string) {
  const headers: Record<string, string> = { ...clientAdminAuthHeader() };
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }
  return http<PaymentLinkResponse>(`/api/v1/payments/order/${encodeURIComponent(orderId)}/link`, {
    method: "POST",
    headers
  });
}

export type PaymentStatusResponse = {
  orderId: string;
  transactionId: string | null;
  gatewayType: string | null;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  transactionStatus: string;
  orderStatus: string;
  amount: number;
};

export function getPaymentStatus(orderId: string) {
  return http<PaymentStatusResponse>(`/api/v1/payments/order/${encodeURIComponent(orderId)}/status`, {
    method: "GET",
    headers: { ...clientAdminAuthHeader() }
  });
}

// ─────────────────────────────────────────────────────────────
// Channel Integrations
// ─────────────────────────────────────────────────────────────

export type ChannelIntegration = {
  id: string;
  outletId: string;
  channel: "SWIGGY" | "ZOMATO";
  externalStoreId: string;
  authPayload: string;
  isActive: boolean;
  lastSyncAt: string | null;
};

export function listIntegrations(outletId: string) {
  return http<ChannelIntegration[]>(`/api/v1/outlets/${encodeURIComponent(outletId)}/integrations`, {
    method: "GET",
    headers: { ...clientAdminAuthHeader() }
  });
}

export function saveIntegration(outletId: string, channel: string, data: Partial<ChannelIntegration>) {
  return http<ChannelIntegration>(`/api/v1/outlets/${encodeURIComponent(outletId)}/integrations/${channel}`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() },
    body: JSON.stringify(data)
  });
}

export function testIntegration(outletId: string, channel: string) {
  return http<void>(`/api/v1/outlets/${encodeURIComponent(outletId)}/integrations/${channel}/test`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() }
  });
}

export function syncMenu(outletId: string, channel: string, direction: "PUSH" | "PULL") {
  return http<void>(`/api/v1/outlets/${encodeURIComponent(outletId)}/integrations/${channel}/sync-menu?direction=${direction}`, {
    method: "POST",
    headers: { ...clientAdminAuthHeader() }
  });
}
