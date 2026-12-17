"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Utensils } from "lucide-react";
import { useOutlet } from "@/contexts/OutletContext";
import {
  getImageUrl,
  getMenuItem,
  getOrderTypePricing,
  type MenuItemResponse,
  type OrderTypePricingEntry,
} from "@/lib/api/clientAdmin";

const ORDER_TYPES = [
  { value: "DINE_IN", label: "Dine in" },
  { value: "TAKEAWAY", label: "Takeaway" },
  { value: "DELIVERY", label: "Delivery" },
] as const;

const money = (v: number) => `₹${Number(v).toFixed(2)}`;

export default function MenuItemDetailsPage({ itemId, basePath }: { itemId: string; basePath: string }) {
  const { selectedOutletId, outlets, loading: outletsLoading } = useOutlet();
  const noOutlets = !outletsLoading && outlets.length === 0;
  const [item, setItem] = useState<MenuItemResponse | null>(null);
  const [pricing, setPricing] = useState<OrderTypePricingEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imageIndex, setImageIndex] = useState(0);

  useEffect(() => {
    if (!selectedOutletId) return;
    let cancelled = false;
    setItem(null);
    setError(null);
    setPricing(null);
    setImageIndex(0);

    getMenuItem(selectedOutletId, itemId)
      .then((res) => {
        if (cancelled) return;
        if (res) setItem(res);
        else setError("Menu item not found.");
      })
      .catch((e: Error) => !cancelled && setError(e.message || "Failed to load menu item."));

    // Optional section: the page is still useful if this fails.
    getOrderTypePricing(selectedOutletId)
      .then((res) => {
        if (!cancelled && res?.enabled) setPricing((res.entries ?? []).filter((e) => e.menuItemId === itemId));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [selectedOutletId, itemId]);

  const message = noOutlets ? "No outlet is available for this account." : error;
  const images = [...(item?.images ?? [])].sort(
    (a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder
  );
  const imageUrls = images.length
    ? images.map((i) => getImageUrl(i.imageUrl))
    : item?.primaryImageUrl ? [getImageUrl(item.primaryImageUrl)] : [];
  const recipes = [...(item?.recipes ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div className="mid-root">
      <Link href={`${basePath}/inventory`} className="mid-back">
        <ArrowLeft size={18} /> Back to inventory
      </Link>

      {message ? (
        <div className="mid-card mid-state" role="alert">{message}</div>
      ) : !item ? (
        <div className="mid-card mid-state">
          <Loader2 size={28} className="mid-spin" />
          <span>Loading menu item...</span>
        </div>
      ) : (
        <div className="mid-grid">
          <div>
            <div className="mid-image">
              {imageUrls[imageIndex] ? (
                <img src={imageUrls[imageIndex]!} alt={item.name} />
              ) : (
                <Utensils size={56} />
              )}
            </div>
            {imageUrls.length > 1 && (
              <div className="mid-thumbs">
                {imageUrls.map((url, i) => (
                  <button key={i} type="button" className={i === imageIndex ? "active" : ""} onClick={() => setImageIndex(i)} aria-label={`Show image ${i + 1}`}>
                    <img src={url ?? ""} alt="" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mid-info">
            <div className="mid-card">
              <div className="mid-badges">
                <span className={item.isVeg ? "ok" : "bad"}>{item.isVeg ? "Veg" : "Non-Veg"}</span>
                <span className={item.status === "ACTIVE" ? "ok" : "off"}>{item.status === "ACTIVE" ? "Active" : "Inactive"}</span>
              </div>
              <h1>{item.name}</h1>
              <div className="mid-muted">{item.categoryName || "Uncategorized"}</div>
              <div className="mid-price">{money(item.basePrice)}</div>
            </div>

            <div className="mid-card">
              <h2>Description</h2>
              <p className={item.description ? "" : "mid-muted"}>{item.description || "No description added."}</p>
            </div>

            {pricing && (
              <div className="mid-card">
                <h2>Price by order type</h2>
                {ORDER_TYPES.map((t) => {
                  const e = pricing.find((x) => x.orderType === t.value);
                  return (
                    <div key={t.value} className="mid-row">
                      <span>{t.label}</span>
                      <strong>{e && !e.available ? "Not available" : money(e?.price ?? item.basePrice)}</strong>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mid-card">
              <h2>Ingredients</h2>
              {recipes.length === 0 ? (
                <p className="mid-muted">No recipe added for this item.</p>
              ) : (
                recipes.map((r) => (
                  <div key={r.id} className="mid-row">
                    <div>
                      {r.ingredientName || "Unnamed ingredient"}
                      {r.isOptional && <span className="mid-muted"> (optional)</span>}
                      {r.notes && <div className="mid-note">{r.notes}</div>}
                    </div>
                    <strong>{r.quantity} {r.unitAbbreviation || r.unitName || ""}</strong>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <style jsx global>{`
        .mid-root { padding: 24px 32px; color: var(--text-primary); }
        .mid-back { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; margin-bottom: 16px; font-size: 14px; font-weight: 600; color: var(--text-secondary); }
        .mid-back:hover { color: var(--primary); }
        .mid-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 24px; align-items: start; }
        .mid-info { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
        .mid-card { background: var(--bg-surface); border: 1px solid var(--border-light); border-radius: 20px; padding: 20px; overflow-wrap: anywhere; }
        .mid-card h1 { margin: 12px 0 4px; font-size: 26px; font-weight: 800; }
        .mid-card h2 { margin: 0 0 12px; font-size: 16px; font-weight: 700; }
        .mid-card p { margin: 0; font-size: 14px; line-height: 1.6; white-space: pre-wrap; }
        .mid-muted { color: var(--text-secondary); font-size: 14px; }
        .mid-price { margin-top: 16px; font-size: 28px; font-weight: 800; color: var(--primary); }
        .mid-badges { display: flex; gap: 8px; }
        .mid-badges span { padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }
        .mid-badges .ok { color: var(--success); background: rgba(16, 185, 129, 0.12); }
        .mid-badges .bad { color: var(--danger); background: rgba(239, 68, 68, 0.12); }
        .mid-badges .off { color: var(--text-secondary); background: var(--bg-tertiary); }
        .mid-row { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; font-size: 14px; border-top: 1px solid var(--border-light); }
        .mid-note { margin-top: 2px; font-size: 12px; color: var(--text-secondary); }
        .mid-image { aspect-ratio: 4 / 3; display: flex; align-items: center; justify-content: center; overflow: hidden; border-radius: 20px; background: var(--bg-tertiary); border: 1px solid var(--border-light); color: var(--text-tertiary); }
        .mid-image img, .mid-thumbs img { width: 100%; height: 100%; object-fit: cover; }
        .mid-thumbs { display: flex; gap: 10px; margin-top: 12px; overflow-x: auto; }
        .mid-thumbs button { flex: 0 0 72px; height: 72px; padding: 0; overflow: hidden; border-radius: 12px; border: 2px solid transparent; background: var(--bg-tertiary); cursor: pointer; }
        .mid-thumbs button.active { border-color: var(--primary); }
        .mid-state { display: flex; align-items: center; justify-content: center; gap: 12px; min-height: 160px; color: var(--text-secondary); }
        .mid-spin { animation: mid-spin 1s linear infinite; color: var(--primary); }
        @keyframes mid-spin { to { transform: rotate(360deg); } }
        @media (max-width: 900px) { .mid-grid { grid-template-columns: minmax(0, 1fr); gap: 16px; } }
        @media (max-width: 640px) { .mid-root { padding: 16px; } }
      `}</style>
    </div>
  );
}
