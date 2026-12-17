'use client';

import { useMemo, useRef, useState } from 'react';
import { importMenu, type MenuImportResult, type MenuImportRow } from '@/lib/api/clientAdmin';

/** Minimal RFC-4180 style CSV parser (quoted fields, escaped quotes, CRLF). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const SYNONYMS: Record<string, string[]> = {
  category: ['category', 'category name', 'categories', 'menu category', 'group', 'item category'],
  name: ['name', 'item name', 'item', 'product', 'product name', 'dish', 'dish name'],
  price: ['price', 'item price', 'base price', 'rate', 'mrp', 'selling price', 'amount'],
  veg: ['veg', 'veg/non-veg', 'veg / non veg', 'veg non veg', 'type', 'item type', 'food type', 'is veg', 'attribute'],
  description: ['description', 'item description', 'details'],
  active: ['active', 'status', 'is active', 'available', 'in stock', 'enabled'],
};

function mapHeaders(header: string[]): Record<string, number> {
  const norm = header.map((h) => h.trim().toLowerCase().replace(/\s+/g, ' '));
  const out: Record<string, number> = {};
  for (const [field, names] of Object.entries(SYNONYMS)) {
    const idx = norm.findIndex((h) => names.includes(h));
    if (idx >= 0) out[field] = idx;
  }
  return out;
}

function parseVeg(v: string | undefined): boolean | null {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  if (['veg', 'v', 'vegetarian', 'yes', 'true', '1', 'pure veg'].includes(s)) return true;
  if (['non-veg', 'non veg', 'nonveg', 'nv', 'n', 'egg', 'no', 'false', '0', 'non vegetarian'].includes(s)) return false;
  return null;
}

function parseActive(v: string | undefined): boolean | null {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  if (['active', 'yes', 'true', '1', 'enabled', 'available', 'in stock'].includes(s)) return true;
  if (['inactive', 'no', 'false', '0', 'disabled', 'unavailable', 'out of stock'].includes(s)) return false;
  return null;
}

function parsePrice(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v.replace(/[₹,\s]|rs\.?/gi, ''));
  return Number.isFinite(n) ? n : null;
}

export default function MenuImportModal({
  outletId,
  onClose,
  onImported,
}: {
  outletId: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<MenuImportRow[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [preview, setPreview] = useState<MenuImportResult | null>(null);
  const [done, setDone] = useState<MenuImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sample = useMemo(
    () => 'Category,Item Name,Price,Veg/Non-Veg,Description\nHot Coffee,Cappuccino,160,Veg,Classic espresso with steamed milk\nSnacks,Chicken Puff,90,Non-Veg,\n',
    []
  );

  async function onFile(file: File) {
    setError(null); setPreview(null); setDone(null); setRows([]); setMissing([]);
    setFileName(file.name);
    if (/\.xlsx?$/i.test(file.name)) {
      setError('Excel files are not read directly. In Excel use File → Save As → CSV (UTF-8), then upload the CSV.');
      return;
    }
    const text = await file.text();
    const table = parseCsv(text);
    if (table.length < 2) { setError('The file has no data rows.'); return; }
    const cols = mapHeaders(table[0]);
    const miss = ['name', 'price'].filter((f) => cols[f] === undefined);
    if (miss.length) { setMissing(miss); setError(`Could not find a column for: ${miss.join(', ')}. Check the header row.`); return; }
    const parsed: MenuImportRow[] = table.slice(1).map((r) => ({
      category: cols.category !== undefined ? (r[cols.category] ?? '').trim() : '',
      name: (r[cols.name] ?? '').trim(),
      price: parsePrice(r[cols.price]),
      veg: cols.veg !== undefined ? parseVeg(r[cols.veg]) : null,
      description: cols.description !== undefined ? (r[cols.description] ?? '').trim() : '',
      active: cols.active !== undefined ? parseActive(r[cols.active]) : null,
    }));
    setRows(parsed);
    await run(parsed, true);
  }

  async function run(data: MenuImportRow[], dryRun: boolean) {
    try {
      setBusy(true); setError(null);
      const res = await importMenu(outletId, data, dryRun);
      if (dryRun) setPreview(res); else { setDone(res); onImported(); }
    } catch (e: any) {
      setError(e?.message ?? 'Import failed');
    } finally {
      setBusy(false);
    }
  }

  function downloadSample() {
    const url = URL.createObjectURL(new Blob([sample], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'foodgrid-menu-sample.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  const result = done ?? preview;
  const card: React.CSSProperties = { background: 'var(--bg-surface, #fff)', color: 'var(--text-primary, #222)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 560, maxHeight: '88dvh', overflowY: 'auto' };
  const btn: React.CSSProperties = { padding: '10px 16px', borderRadius: 10, border: '1px solid var(--component-border, #ddd)', background: 'var(--component-bg, #f7f7f7)', color: 'inherit', fontWeight: 600, cursor: 'pointer' };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={card} role="dialog" aria-label="Import menu">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>Import menu from CSV</h2>
          <button onClick={onClose} style={{ ...btn, padding: '4px 10px' }} aria-label="Close">✕</button>
        </div>
        <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-secondary, #666)' }}>
          Moving from another POS (for example Petpooja)? Export your menu as CSV and upload it. Categories are created as needed,
          and items already in FoodGrid are matched by name so re-importing updates prices instead of duplicating.
          Expected columns: <b>Category, Item Name, Price</b>, optionally Veg/Non-Veg, Description, Status.
        </p>

        <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          <button style={btn} onClick={() => fileRef.current?.click()} disabled={busy}>Choose CSV file</button>
          <button style={btn} onClick={downloadSample}>Download sample</button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          {fileName && <span style={{ alignSelf: 'center', fontSize: 13 }}>{fileName} · {rows.length} rows</span>}
        </div>

        {error && <div role="alert" style={{ padding: '10px 12px', borderRadius: 10, background: '#fdecea', color: '#c0392b', fontSize: 13, marginBottom: 12 }}>{error}</div>}

        {result && (
          <div style={{ border: '1px solid var(--component-border, #ddd)', borderRadius: 12, padding: 14, marginBottom: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>{done ? 'Import complete' : 'Preview (nothing saved yet)'}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6, fontSize: 14 }}>
              <span>New categories: <b>{result.categoriesCreated}</b></span>
              <span>New items: <b>{result.itemsCreated}</b></span>
              <span>Updated items: <b>{result.itemsUpdated}</b></span>
              <span>Unchanged: <b>{result.itemsUnchanged}</b></span>
            </div>
            {result.errors.length > 0 && (
              <div style={{ marginTop: 10, fontSize: 12.5, color: '#c0392b' }}>
                <b>{result.errors.length} row(s) will be skipped:</b>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18, maxHeight: 120, overflowY: 'auto' }}>
                  {result.errors.slice(0, 50).map((e, i) => <li key={i}>Row {e.row}{e.name ? ` (${e.name})` : ''}: {e.message}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button style={btn} onClick={onClose}>{done ? 'Close' : 'Cancel'}</button>
          {!done && (
            <button
              style={{ ...btn, background: 'var(--primary, #2c7)', color: '#fff', borderColor: 'transparent', opacity: !preview || busy || (preview.itemsCreated + preview.itemsUpdated === 0) ? 0.5 : 1 }}
              disabled={!preview || busy || preview.itemsCreated + preview.itemsUpdated === 0}
              onClick={() => run(rows, false)}
            >
              {busy ? 'Working…' : 'Import'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
