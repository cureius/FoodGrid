# FoodGrid vs Petpooja: feature comparison

This file is the living record of how FoodGrid compares with Petpooja POS. **Update it whenever a feature is added, changed or fixed** (see `CLAUDE.md`).

- **Last updated:** 2026-12-20 (RawBT Android printing)
- **Evidence:** Petpooja's side comes from vendor pages, review sites and blogs (not hands-on). FoodGrid's side comes from the code (`frontend/nextjs`, `backend/quarkus`).
- **Status key:** ✅ at parity or better · 🟡 partial · ❌ missing

## Side-by-side matrix

| # | Area | Petpooja | FoodGrid today | Status |
|---|---|---|---|---|
| 1 | Order types | Dine-in, takeaway, delivery, aggregator; separate menus and prices per type | Dine-in, takeaway, delivery, aggregator badges. **Per-order-type price and availability overrides** (flag-gated, see notes). Quick Takeaway/Delivery buttons on `/pos`; running takeaway/delivery strip | 🟡 Customer-app and aggregator orders still use base price |
| 2 | Home screen | Live table view with status and turnaround time | `/pos` grid: Vacant / Running / Billed, elapsed time, amount, floor tabs built from real tables plus "All", 15 s polling, refresh on tab focus, in-place refresh | 🟡 Polling only; floors are guessed from table code |
| 3 | Table management | Merge tables, split by table, captain handheld | **Transfer** a running order to a vacant table and **merge** two running tables (API plus picker on `/pos`). Table CRUD in admin | 🟡 No split-by-table, no captain handheld mode, no real section field Floor-plan editor: draw floors and walls, drag tables onto them, set seats, shape and rotation (Tables page, read-only Plan view). |
| 4 | Order entry | Item tap, modifiers, notes, repeat rounds | 4-step wizard, quick-add, quantity/note modal, auto-focused search, mobile cart. Items are removed from the cart once the server has them (no duplicates when going back), and a failed add stops the wizard with a message; items already on the order can be removed (✕) and the discount shows on the menu step; the URL follows the step so a refresh stays put | 🟡 Still one API call per item; order is created before items are chosen; item notes are not sent |
| 5 | KOT | Per-station digital KOTs, multi-round, reprint, KDS | "KOT sent" status only; kitchen display exists only in the demo | ❌ |
| 6 | Billing | Discounts and coupons on the bill screen, split bill, merge | One order, one bill. **Flat or percent discount with a mandatory reason** on the order summary step, audited, before billing | 🟡 No coupons, no split bill, no approval limits |
| 7 | Payments | Split across modes; unpaid bills cannot close | CASH, CARD, UPI, GATEWAY with idempotency keys and status polling. Amount must be > 0 and ≤ amount due; paying an already-paid order is rejected; the wizard's key is stable per order and amount so retries replay instead of double-charging | 🟡 No split tender in the UI |
| 8 | Aggregators | Direct Zomato/Swiggy integration, menu sync | Channel adapters, webhooks, channel mappings, channel filter on `/orders` | 🟡 Unproven in production |
| 9 | Customer ordering | QR "Scan & Order" feeding the POS | Customer app: menu, cart, checkout, order tracking, login | ✅ (stronger) |
| 10 | Voids and refunds | Reason-recorded void; credit note after day close | **Void with a mandatory reason** (kept as CANCELLED, audited; manager/admin once the kitchen has it). Hard delete only for empty OPEN/CANCELLED orders without payments. No refund or credit note | 🟡 No refunds of paid orders |
| 11 | Day end and shifts | Day-end summary, close and reconcile | Shift close endpoint under a `_debug` path | ❌ |
| 12 | Inventory | Item-wise auto-deduct, low-stock alerts (usability criticised) | Ingredients, suppliers, units, recipes, images; stock deducted on serve. Menu items open a **details page** (images, prices per order type, description, recipe) from staff and client-admin Inventory | 🟡 |
| 13 | Reports | 80 to 100 named reports | Dashboard, history, payments, tenant analytics | ❌ Far fewer |
| 14 | Roles and tenancy | Staff, captain, manager | Staff PIN with device binding, client admin, tenant admin, employee roles, multi-tenant hierarchy | ✅ (stronger) |
| 15 | Real-time updates | Live KDS and online order screen | Polling only; no websockets or SSE | ❌ |
| 16 | Visual design | Dated, dense (reviewers) | CSS variables, dark mode in progress, responsive | 🟡 Room to lead |
| 17 | Outlet service mode | Separate products per format: QSR, Cafe, Fine-dine (Petpooja's own site lists them as separate POS variants) | Per-outlet `service_mode` flag: `QSR`, `CAFE` (default), `FINE_DINE`. Set in the Outlets editor; drives `/pos` home, default order type and post-payment route | 🟡 First flows only; see notes |
| 18 | Migration from Petpooja | Own onboarding and data import | **Menu CSV import** in Inventory → Menu → Import CSV: flexible column names, preview before saving, idempotent re-import (prices update, no duplicates) | 🟡 Menu only; no direct Excel (.xlsx), no customer, stock or order-history import |
| 19 | Offline operation | Not covered by the original research (not verified) | **Staff POS keeps working without internet** (single device): menu, tables and orders are cached; new orders, add/cancel item, KOT status, serve, bill and CASH/CARD/UPI payments are saved on the device and replayed in order when the connection returns (idempotent client ids, no duplicates). App shell cached by a service worker. Status pill shows offline / syncing / needs attention. See notes | 🟡 Staff POS only; one device (no LAN sharing); admin, online payments, discounts, transfer/merge and void need internet; staff login needs internet |
| 20 | Staff landing page | Not covered by the original research (not verified) | **Per-outlet "Staff landing page"** set by the owner in the Outlets editor (client admin and staff `/outlets`): Dashboard (default), POS home, Orders, New order, Tables, Order history or Inventory. Staff land there right after signing in to that outlet | 🟡 One page per outlet; not per role or per user; takes effect at the next sign-in |

## Implementation notes

### Per-order-type pricing (row 1)
- Table `menu_item_order_type_prices` (Liquibase changeset 18, **applied to the cloud database on 2026-12-17**). One optional row per item and order type: a price override, an availability flag, or both. No row means base price and available.
- Backend: `OrderTypePricingService`, `OrderTypePricingResource`. `OrderPosService.addItem` uses the effective price and rejects items hidden for the order's type.
- Feature switch: `foodgrid.order-type-pricing.enabled` (env `FOODGRID_ORDER_TYPE_PRICING_ENABLED`), default `false`. The local backend was restarted with it set to `true`.
- UI: "Price by order type" section in the Inventory item editor; `NewOrderPage` applies overrides for the chosen order type.
- Not covered: customer-app orders (`OrderCustomerService`) and aggregator orders still use `basePrice`.

### Table transfer and merge (row 3)
- `POST /api/v1/pos/orders/{id}/transfer-table` (target must be an active table with no running order).
- `POST /api/v1/pos/orders/{id}/merge` (moves the source order's items in, cancels the source; billed orders are rejected). Both write audit entries.
- UI: a move/merge button on running table cards on `/pos`.

### Outlet service mode (row 17)
- Column `outlets.service_mode` (changeset 19, **applied to the cloud database on 2026-12-17**), values `QSR`, `CAFE`, `FINE_DINE`; existing outlets became `CAFE`. Exposed on the admin outlet API, the customer outlet API and the staff login outlet.
- Frontend: `useOutlet().serviceMode` (defaults to `CAFE`); selector in the Outlets editor.
- Current behaviour by mode:
  - **QSR:** `/pos` is a counter view (running orders plus a prominent "+ New order"; no floor tabs or table grid). New orders default to takeaway; after payment the app opens a fresh order.
  - **CAFE:** table grid plus quick Takeaway/Delivery buttons and the running takeaway strip (the previous behaviour). New orders default to takeaway.
  - **FINE_DINE:** same table-first `/pos`; new orders default to dine-in.
- Not yet mode-aware: token numbers and a ready-to-collect display (QSR), captain handheld mode and multi-round KOT (fine dine), customer-app flow, order-board tabs, reports.
- Research note: no public data was found on whether Kolkata cafes on Petpooja run counter or table service. Petpooja's own material describes cafes as counter, table-side or hybrid, which is why `CAFE` is a separate hybrid mode and the default.

### Menu import (row 18)
- `POST /api/v1/admin/outlets/{outletId}/menu/import?dryRun=true|false` (`MenuImportService`). Rows: category, name, price, veg, description, active. Categories are matched by name, items by name within the category. Max 5000 rows; invalid rows are skipped and reported.
- UI: `components/ui/MenuImportModal.tsx`, opened from Inventory → Menu → **Import CSV**. Parses CSV in the browser, accepts common header names (Category, Item Name, Price, Veg/Non-Veg, Description, Status and similar), shows a preview, then imports. A sample CSV can be downloaded from the dialog.
- Assumption: the exact column names in Petpooja's own export have not been verified; the header matcher is deliberately tolerant. Excel files must be saved as CSV first.

### Bill discounts (row 6)
- `POST /api/v1/pos/orders/{id}/discount` with `type` (`FLAT` or `PERCENT`), `value`, `reason`. Value 0 removes the discount. Rejected after the order is billed, or if it exceeds the subtotal. Writes an `ORDER_DISCOUNT` audit entry with the reason.
- UI: "Discount" box on the order summary step (wizard step 3).
- Limits: stored as an amount (a percent discount is not recalculated if items are added afterwards; the amount is capped at the subtotal if items are cancelled). Any POS role can apply it; there is no per-role limit yet.

### Order lifecycle (review of 2026-12-17)
Lifecycle: dine-in `OPEN → KOT_SENT → SERVED → BILLED → PAID`; takeaway/delivery `OPEN → BILLED → PAID → KOT_SENT → SERVED`; `CANCELLED` via void.
Fixed:
- **Status endpoint is a transition table.** `POST /orders/{id}/status/{x}` only accepts `KOT_SENT`, `SERVED`, `CANCELLED` (each with its own precondition). `BILLED`/`PAID`/`OPEN` can only be reached through bill, payments and (for reopening) nothing. Drag-and-drop on the Kanban to Billed/Paid now shows the backend error.
- **Delete vs void.** `DELETE /orders/{id}` is refused unless the order is OPEN/CANCELLED and has no payments. `POST /orders/{id}/void {reason}` cancels with a reason (see row 10).
- **Payments**: reject on PAID, require BILLED, amount in (0, due]; idempotent replay is checked first.
- **Stock**: items are marked SERVED when their stock is deducted (no double deduction); dine-in billed from OPEN/KOT_SENT now deducts at billing.
- **Creation**: the table must belong to the outlet, be active, and have no running order.
- **`/pos` running orders**: `GET /orders?active=true` returns every running order (no 200-order window, which could hide busy tables).
- **QSR**: takeaway/delivery orders are sent to the kitchen automatically after payment, and the wizard then opens the next takeaway order straight on the menu. The `/pos` counter header shows order counts (running, in kitchen, ready, waiting payment) instead of table counts.
- **Discounts** are cleared when items are added or removed (they are stored as an amount, so a percent discount would otherwise go stale); staff re-apply it on the new total.
- **Offline mode (staff POS).** `src/lib/offline/*` wraps `window.fetch` for `/api/v1/*`: GETs are network-first and cached in IndexedDB (served from cache when offline, slow >6 s, or the server answers 5xx/429, which also covers Render cold starts and Cloudflare challenges). Whitelisted order mutations are applied to a local copy of the order, stored in an outbox and replayed in order (`sync.ts`) on `online`, tab focus and every 20 s. Order and order-item ids are generated on the client (`OrderCreateRequest.id` / `OrderAddItemRequest.id`, optional and validated as UUIDs) so a replay returns the existing record instead of duplicating; payments reuse the existing `Idempotency-Key`. A replay the server rejects is accepted if the server already shows the result (bill/serve/status/cancel item), otherwise it moves to "needs attention" with Retry/Discard and only blocks that order. 401 pauses sync and keeps the queue until staff sign in again; 5xx/429 retries with backoff. `public/sw.js` (production only) caches the build assets and the staff pages. Offline totals use the cached base price or order-type override and are provisional: the server recomputes on sync. Known limits: no sharing between devices while offline, so two devices can both open the same table (the second is rejected on sync); the staff token lives in `sessionStorage`, so closing the tab/browser while offline needs a login that is not possible offline; there are no order numbers for any order today.
- **Staff landing page.** `outlets.default_staff_page` (migration 23, VARCHAR(30), default `DASHBOARD`, so existing outlets behave as before). The backend stores an enum key (`DASHBOARD, POS, ORDERS, NEW_ORDER, TABLES, HISTORY, INVENTORY`), validated on create/update, and returns it in the login response (`outlet.defaultStaffPage`), the outlet list and the login context. The frontend maps key to route in `src/lib/staffHome.ts` (unknown values fall back to `/dashboard`, so a stored value can never redirect off-site); `/staff-login` uses it after sign-in and when a session already exists (value saved in `fg_staff_outlet`).
Still open: GST (tax is always 0), order/token numbers, empty orders created before items are chosen, items can still be added/cancelled on a BILLED order, items added after SERVED get no new kitchen ticket, per-order query cost in the list endpoints, external aggregator calls inside the DB transaction, no optimistic locking, no POS refunds.

## Migration friction: what a Petpooja customer needs
| Need | Status |
|---|---|
| Bring the menu over | ✅ CSV import (this file, row 18) |
| Bring customers (CRM, loyalty) | ❌ no import |
| Bring opening stock and ingredients | ❌ no import (recipes and ingredients are manual) |
| Same daily operations without retraining | 🟡 discounts, table move/merge, takeaway/delivery quick start done; KOT, split bill, void with reason still missing |
| Reports they already rely on | ❌ far fewer reports |
| Keep aggregators working on day one | 🟡 adapters exist; unproven |
| Run both systems in parallel during the switch | ❌ no guidance or tooling |

## Backlog (from the comparison)
**P0:** GST on bills (new, blocker for Indian outlets), order/token numbers, customer and opening-stock import (18), multi-round KOT with station routing and a real kitchen display (5), coupons, split bill and split payments (6, 7), refund and credit note (10), batch add-items and create-order-on-first-send (4).
**P1:** shift open/close and day-end summary (11), push updates (15), reprint KOT/bill, quick hold and resume, keyboard shortcuts, real table sections (2).
**P1 (offline):** keep the staff session across a browser restart while offline, share orders between devices on the same LAN, offline KDS, extend offline to discounts, transfer/merge and void (19).
**P2:** broader reports (13), split large page files, captain handheld mode, customer-app and aggregator order-type pricing (1).

## Change log
| Date | Change | Rows touched |
|---|---|---|
| 2026-12-17 | Initial matrix from Petpooja research and FoodGrid code review | all |
| 2026-12-17 | Table transfer and merge; `/pos` quick takeaway/delivery, running-orders strip, dynamic floors, in-place refresh and focus refresh | 1, 2, 3 |
| 2026-12-17 | Per-order-type pricing and availability (migration 18 applied; feature enabled locally) | 1 |
| 2026-12-17 | Outlet service mode flag (QSR / CAFE / FINE_DINE), migration 19 applied; `/pos`, default order type and post-payment route follow it | 17, 1, 2 |
| 2026-12-17 | Menu CSV import (preview, idempotent) and bill discounts with reason; migration-friction checklist added | 6, 18 |
| 2026-12-17 | Order lifecycle hardening: status transition table, void with reason, delete restricted, payment guards, stock double-deduction fix, table checks at creation, active-orders query, wizard duplicate/partial-failure fixes, QSR auto-KOT | 4, 7, 10 |
| 2026-12-17 | Frontend flow review: QSR next order opens on the menu, counter header shows order stats, remove existing items in the wizard, discount line and URL step sync, discount cleared on item change | 4 |
| 2026-12-17 | Orders board remembers its state across refresh/navigation: status tab, time range and custom dates, search, channel, open order, bulk selection (per tab) and sort, grid/kanban view, auto-refresh (kept on this device) | 15 |
| 2026-12-17 | Menu item details page in Inventory (staff and client-admin) | 12 |
| 2026-12-17 | Floor-plan editor on the Tables page: floors table + table placement columns (migration 20, applied), `/floors` API with atomic layout save, full-screen editor (walls, drag/resize/rotate tables, seats, undo) and read-only Plan view. Not yet used by the `/pos` live view, which still derives floors from table codes | 3 |
| 2026-12-17 | Fix: Add/Edit Table dialogs in dark mode (no matrix status change) | none |
| 2026-12-17 | `/pos` restyled to the app's design tokens and page pattern (page title, stat cards, surface cards, primary buttons, theme-aware status colours and modals); works in light and dark. Removed three non-functional toolbar buttons (settings, filter, more) | 16, 2 |
| 2026-12-17 | Floor-plan canvas navigation (Figma/Canva style): scroll to pan, Ctrl/⌘+scroll or pinch to zoom at the cursor, drag empty space / Space+drag / middle-drag / Hand tool to move around, Fit, 100%, zoom keys; same navigation in the read-only Plan view | 3 |
| 2026-12-17 | Fix: `/pos` floor filter uses the outlet's real floors (was guessed from table code and position); All by default, Unassigned for unplaced tables | none |
| 2026-12-17 | `/pos` Grid / Floor layout toggle (shown when a single floor is selected): Floor mode draws the saved walls and tables in their placed positions with live status, amount and elapsed time, tap to open the order, move/merge badge, search dims non-matches, pan/zoom; choice remembered per device | 2, 3 |
| 2026-12-17 | Order creation is lazy: tapping a table / New order / Takeaway / Delivery opens the menu directly as a draft (`?orderType=&tableId=`), and the order is only created when items are sent. No empty orders left behind; the wizard shows a loader instead of flashing the order-type step while an existing order loads; QSR next-order uses the same draft | 2, 3, 16 |
| 2026-12-17 | Per-outlet `kotEnabled` flag (migration 21, Outlets form checkbox). Menu-step button now reads "Create order" for a new order, "Print KOT" for dine-in when KOT is on: creates the order, moves it to KOT_SENT and prints a kitchen ticket (table, items, time); later rounds on the same order print only the new items. Takeaway/delivery still send KOT after payment (not printed yet) | 5, 4 |
| 2026-12-17 | KOT printing to a USB/Bluetooth thermal printer straight from the browser (Web Serial + ESC/POS, 58/80 mm, chunked for Bluetooth buffers), Printer settings dialog (choose printer, paper width, test print, browser-print fallback) and a Reprint KOT button on the order summary. Hardware test inconclusive so far (see notes) | 5 |
| 2026-12-17 | Printer reliability: new local print agent (`tools/printer-agent`, Swift/IOBluetooth) that holds the Bluetooth link to the thermal printer, keeps it awake and auto-reconnects; web app gets a "Print agent" mode in Printer settings with live connection status. Fixes the printer silently dropping between prints | 5 |
| 2026-12-20 | Android Bluetooth printing: new "Android (RawBT)" print mode hands KOT/bill ESC/POS bytes to the RawBT app via an intent link; RawBT holds the Bluetooth link, so it survives drops and works offline. iPhone still unsupported (needs BLE printer + native wrapper) | 5 |
| 2026-12-17 | Order entry (menu step) speed-up: tap-anywhere-to-add cards with in-cart quantity badge and +/- stepper, 2x denser grid, Enter-adds-top-match search with Esc to clear and `/` to focus, compact cart rows with inline stepper (minus at 1 removes), editable per-line kitchen notes, lines merge by item + note; fixed the "..." custom-quantity button that never opened the modal | order entry |
| 2026-12-17 | Order flow redesign end to end: numbered step header (done steps show choices, clickable back), cart footer/Create-order always in view, Review as items + sticky bill (collapsible discount, add-more-items), Payment with method tiles, cash received with quick amounts and change due (short-by guard), full-width collect button | order entry |
| 2026-12-17 | Orders board fix: dragging/selecting Billed now calls the bill action (was rejected by the kitchen-only status endpoint), Paid opens the payment step for billed orders, moving back to Incoming is refused with a message | orders board |
| 2026-12-18 | KOT outlets: every order type runs Open -> Kitchen -> Served -> Billed -> Paid (backend `usesKitchenFlow`); Print KOT on create for all types; Review button is Print KOT, then Bill & Print; orders page Kitchen prints the KOT and Bill generates and prints the bill (also from the board), Reprint KOT / Print bill in order details; tabs, progress and cards follow the kitchen flow; new ESC/POS bill ticket | order entry, orders board, KOT/printing |
| 2026-12-18 | Printing: BT-583 measured at 32 columns (58 mm class), so the default and stale 48 setting now resolve to 32; long outlet names, order type lines and rows wrap/truncate to the paper width instead of overflowing | KOT/printing |
| 2026-12-18 | Menu step: square-image tall cards; Quick add is now a labelled on/off switch (state remembered) with a +1 flash on the card when an item is added | order entry |
| 2026-12-18 | Orders kanban: columns share the full width equally (scroll only below a minimum) and are full-height drop zones; cards move instantly on drop and only return if the server refuses; removed the animation layer and CSS transform easing that made card text lag behind the card while dragging | orders board |
| 2026-12-19 | Offline mode for the staff POS: fetch layer with IndexedDB cache and outbox, idempotent client-generated order/item ids on the backend, service worker app shell, sync status pill with retry/discard | 19 |
| 2026-12-19 | Per-outlet staff landing page: migration 23, outlet API/login response field, selector in the Outlets editor, staff login redirect | 20 |
| 2026-12-19 | Order entry: on an existing order with no new cart items, the step-2 button is now an enabled "Continue to Review" (was a disabled "Print KOT"), so staff can go on to billing; KOT reprint stays available | order entry |
| 2026-12-19 | Order entry: closing/backing out of /orders/new (and post-payment exit) now returns to the page the user came from (e.g. /pos, dashboard) instead of always /orders; origin tracked per session in staff and client-admin layouts | order entry |
| 2026-12-20 | Order entry on dine-in (FINE_DINE) outlets: step 1 is now the POS-style table grid with floor tabs; a vacant table starts a draft and jumps to the menu, a running table resumes its order. Customer name/notes form is skipped there | order entry |
| 2026-12-20 | Order entry table picker: added the Grid/Floor layout toggle (same saved preference as /pos) using the live floor map | order entry |
