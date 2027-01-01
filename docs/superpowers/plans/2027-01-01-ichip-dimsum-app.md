# ichip Dimsum App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the `ichip` dimsum PWA cashier, online ordering, tracking, rating, expense ticketing, and AI-assisted WA order entry app with zero operating cost (Rp0).

**Architecture:** Single-origin deployment on Cloudflare Workers Static Assets: a lightweight Vite + TypeScript PWA (`web/`) served alongside a Rust `worker-rs` REST API (`api/`) under `/api/*`, backed by Cloudflare D1 (SQLite) and Gemini 2.5 Flash Free Tier (proxied via Rust using Worker Secrets). Strict RBAC (`admin`, `kasir`, `publik`) is enforced in Rust middleware with `HttpOnly; Secure; SameSite=Lax` session cookies.

**Tech Stack:** Rust (`worker` / `worker-rs`, `serde`, `serde_json`, `sha2`, `hmac`, `pbkdf2`, `getrandom`), Cloudflare D1 (SQLite), Cloudflare Workers Static Assets (`wrangler`), TypeScript + Vite (no React/Vue), Vanilla CSS, `xlsx` (Excel export), Node built-in test runner (`node --test`) + `cargo test`.

**Spec:** [docs/superpowers/specs/2027-01-01-ichip-dimsum-app-design.md](file:///Users/a/Documents/New%20project/helping%20umkm/docs/superpowers/specs/2027-01-01-ichip-dimsum-app-design.md)

## Global Constraints

- **Cost:** Rp0 operating cost — 100% Cloudflare Free Tier (Workers Static Assets + D1) + Gemini API Free Tier; no external paid storage (images compressed to WebP in browser, <60KB, stored in D1).
- **Single-Origin Hosting:** Frontend static assets and Rust API `/api/*` deployed in one Cloudflare Worker (`wrangler.toml` `[assets]`) so `HttpOnly; Secure; SameSite=Lax` cookies work on iOS Safari without a custom domain.
- **Brand & Palette (`ichip`):** Canvas `#F7F1E8`, Card `#FFFDF9` (border `#EADFD2`), Primary Maroon `#8E1F2A`, Secondary Forest Green `#1E5C34`, Fonts `Plus Jakarta Sans` + `JetBrains Mono` (`tabular-nums`). Floating bottom pill tab bar on both Client and Admin/Kasir portals.
- **Order Statuses:** Exactly `baru`, `disiapkan`, `selesai`, `dibatalkan` (no delivery-blocking on unpaid orders).
- **No PNG Receipt (Deferred):** Use formatted WhatsApp chat templates (`wa.me/...`) instead of HTML5 Canvas PNG receipts.
- **Security:** All RBAC enforced server-side in Rust (`401`/`403`); `GEMINI_API_KEY` only in Worker Secrets; public tracking masks WA (`0818-****-3414`) and never returns `delivery_address`; order code format `DSM-YYMMDD-NNN-XXXX`; all user text HTML-escaped (`esc()`) before DOM insertion; async submit buttons locked during flight.
- **Local Toolchain Prerequisite:** Requires `node` (>=20), `npm`, `rustc` + `cargo` with `wasm32-unknown-unknown` target, and `wrangler` CLI (`npm i -D wrangler` in root or `web/`).

## Review Focus

1. **Ready vs. PO Stock Isolation:** Disabling `is_ready_available` on a menu must block `order_type = "ready"` orders for that menu while still allowing `order_type = "po"` orders on open PO batches (pinned in Task 4).
2. **Order Edit Payment Recalculation:** Editing an already `paid` order so `total_amount` increases (via item change or `delivery_fee`) must automatically downgrade `payment_status` to `dp` and log the diff in `activity_logs` (pinned in Task 2 & Task 5).
3. **Kasir RBAC Boundary on Ticketing & Reports:** A `kasir` session calling `PATCH /api/admin/expenses/:id/review` (self-approval) or `GET /api/admin/reports/summary` must receive `403 Forbidden` from Rust middleware (pinned in Task 3 & Task 5).
4. **Public Tracking Privacy & Rating Anti-Spam:** `GET /api/public/tracking/:code` must omit `delivery_address` and mask `customer_wa`; `POST /api/public/tracking/:code/ratings` must reject non-`selesai` orders (`400`) and duplicate `(order_id, menu_id)` submissions (`409`) (pinned in Task 4).
5. **AI Scan WA Graceful Fallback:** When Gemini returns HTTP 429/5xx or times out, `POST /api/staff/ai/scan-order` must still return HTTP `200` with `used_fallback: true` and either rule-parsed items (for chat text) or an empty editable draft (for screenshots) so store operations never stall (pinned in Task 6).

---

## File Structure Overview

```text
helping umkm/
├── wrangler.toml                 # Workers Static Assets + Rust build + D1 binding
├── migrations/
│   ├── 0001_init.sql             # All 15 D1 tables + indexes + UNIQUE constraints
│   └── 0002_seed.sql             # ichip pamphlet menu, variants, addons, settings, initial admin
├── api/                          # Rust worker-rs crate (split: pure domain lib + worker entry)
│   ├── Cargo.toml
│   └── src/
│       ├── lib.rs                # Worker fetch entrypoint, CORS/origin, router dispatch
│       ├── domain/
│       │   ├── mod.rs
│       │   ├── pricing.rs        # Item subtotal, addon calc, delivery_fee, payment_status
│       │   ├── codes.rs          # DSM-YYMMDD-NNN-XXXX, WA masking, Best Seller score
│       │   └── fallback_parser.rs# Rule-based Indonesian WA chat parser fallback
│       ├── auth/
│       │   ├── mod.rs
│       │   ├── password.rs       # PBKDF2-HMAC-SHA256 hash & verify
│       │   ├── session.rs        # Token gen, cookie builder, D1 session CRUD
│       │   └── rbac.rs           # Role enum, middleware guards, simple rate limiter
│       └── routes/
│           ├── mod.rs
│           ├── auth.rs           # Login, logout, /me, admin user management
│           ├── catalog.rs        # Public catalog, admin menu/variant/addon/batch/settings CRUD, staff toggles
│           ├── public_orders.rs  # Public order create, tracking, ratings
│           ├── orders.rs         # Staff order CRUD, edit, status, payment, cancel, rekap-masak
│           ├── expenses.rs       # Kasir expense tickets + admin approval
│           ├── reports.rs        # Cash-basis summary, piutang, best sellers, activity logs
│           └── ai.rs             # Gemini Vision scan-order (+ fallback) & role-aware help chatbot
└── web/                          # Vite + TypeScript PWA
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts            # Builds to ../dist, proxies /api to wrangler dev
    ├── index.html
    ├── public/
    │   ├── manifest.webmanifest
    │   └── sw.js                 # App-shell cache only (no offline write queue)
    ├── src/
    │   ├── main.ts
    │   ├── router.ts             # History API SPA router (/, /menu, /keranjang, /pantau, /admin/*)
    │   ├── styles/
    │   │   ├── tokens.css        # ichip Warm Cream / Maroon / Forest Green tokens
    │   │   └── app.css           # Mobile-first layout, floating bottom pill nav, sheets, cards
    │   ├── lib/
    │   │   ├── api.ts            # Typed fetch wrapper + retry helper
    │   │   ├── format.ts         # Rupiah, dates, esc() XSS sanitizer
    │   │   ├── cart.ts           # Client cart state + subtotal calc
    │   │   ├── wa-templates.ts   # Customer booking WA & staff order reply WA builders
    │   │   ├── image-webp.ts     # Client-side WebP compression (<60KB)
    │   │   └── export-report.ts  # Client-side XLSX + simple PDF export
    │   ├── components/
    │   │   ├── bottom-nav.ts     # Floating bottom pill nav (Client, Admin, Kasir variants)
    │   │   ├── menu-sheet.ts     # Bottom sheet: Ukuran, Saos, Add-on + Huruf Keju note
    │   │   ├── chatbot-fab.ts    # Floating [?] FAQ + AI help panel
    │   │   └── toast.ts
    │   └── views/
    │       ├── public/           # home.ts, menu.ts, cart.ts, tracking.ts
    │       └── staff/            # login.ts, today.ts, orders.ts, finance.ts, tickets.ts, manage.ts, stock.ts
    └── tests/                    # Node test runner unit tests for cart, format, WA templates
```

---

### Task 1: Monorepo Scaffold, D1 SQL Schema & Seed Data

**Files:**
- Create: `wrangler.toml`
- Create: `migrations/0001_init.sql`
- Create: `migrations/0002_seed.sql`
- Create: `api/Cargo.toml`
- Create: `api/src/lib.rs`
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/src/main.ts`
- Test: `api/tests/schema_sql.rs` (verifies `0001_init.sql` + `0002_seed.sql` structure and seed integrity)

**Interfaces:**
- Consumes: Spec Section 7 (15 tables + `ichip` pamphlet seed data) and Section 3 (Cloudflare Workers Static Assets).
- Produces: Buildable Rust crate (`api/`), Vite frontend (`web/`), `wrangler.toml` binding `DB` (D1) and `[assets] directory = "./dist"`, and validated SQL migrations (`0001_init.sql`, `0002_seed.sql`).

- [ ] **Step 1: Initialize git repo and scaffold `wrangler.toml`, `api/Cargo.toml`, and `web/package.json`**

Configure `wrangler.toml` with:
- `name = "ichip-dimsum"`
- `[assets] directory = "./dist"`, `binding = "ASSETS"`, `not_found_handling = "single-page-application"`
- `[[d1_databases]] binding = "DB"`, `database_name = "ichip-db"`, `migrations_dir = "migrations"`
- `[build] command = "cargo install -q worker-build && worker-build --release"` (in `api/`).

Configure `api/Cargo.toml` with `crate-type = ["cdylib", "rlib"]` so `cargo test` runs native unit tests on pure Rust modules without needing wasm32 runtime.

- [ ] **Step 2: Write `migrations/0001_init.sql` with all 15 tables and constraints**

Include exact tables and columns from Spec Section 7:
`users`, `sessions`, `store_settings`, `categories`, `menus` (`is_ready_available`, `is_po_available`, `is_active`), `menu_variants`, `addons` (`requires_note`, `applicable_category_ids_json`), `batches`, `order_counters`, `orders` (`delivery_fee`, `subtotal_amount`, `total_amount`, `paid_amount`, `payment_status`), `order_items`, `order_payments`, `ratings` (`UNIQUE(order_id, menu_id)`), `expenses` (`status IN ('pending','approved','rejected')`), `activity_logs`. Add indexes on `orders(status, order_type, batch_id)`, `order_payments(created_at)`, `expenses(status, expense_date)`, and `ratings(menu_id)`.

- [ ] **Step 3: Write `migrations/0002_seed.sql` with `ichip` pamphlet seed data**

Seed:
- `store_settings`: `store_name = "ichip"`, `tagline = "definitely delicious"`, `wa_number = "6281808123414"`, `ig_handle = "@ichipbwi"`, `address = "Kesilir (Belakang Telkom Pesanggaran)"`, `ready_open = true`.
- `categories`: `Dimsum Kukus`, `Dimsum Goreng`, `Frozen`.
- `menus` + `menu_variants`: `Mentai` (Isi 6: 25000, Isi 16: 65000), `Mix` (Isi 6: 23000, Isi 16: 60000), `Ori` (Isi 6: 20000, Isi 16: 52000) with `has_sauce_option = 1`, `sauce_options_json = '["Chili Oil","Hot Lava"]'`; `Dimgor` (Porsi: 15000), `Dimgor Mentai` (Porsi: 18000), `Dimsum Frozen` (Pack: 30000).
- `addons`: `Extra Saos` (2000, `requires_note = 0`), `Keju Slice` (2000, `requires_note = 0`), `Huruf Keju` (5000, `requires_note = 1`), applicable to `Dimsum Kukus` and `Dimsum Goreng`.
- Initial `admin` user placeholder (password hash generated via documented bootstrap CLI/endpoint or seed script with forced change notice).

- [ ] **Step 4: Write failing test `api/tests/schema_sql.rs` verifying all 15 tables, `UNIQUE(order_id, menu_id)`, and all 6 pamphlet menus in seed SQL**

- [ ] **Step 5: Run test to verify it passes and commit**

Run: `cargo test --manifest-path api/Cargo.toml --test schema_sql`
Expected: PASS (all assertions green).
Commit: `git add -A && git commit -m "chore: scaffold monorepo, D1 schema, and ichip seed data"`

---

### Task 2: Pure Rust Domain Core (Pricing, Codes, Best Seller & Fallback Chat Parser)

**Files:**
- Create: `api/src/domain/mod.rs`
- Create: `api/src/domain/pricing.rs`
- Create: `api/src/domain/codes.rs`
- Create: `api/src/domain/fallback_parser.rs`
- Test: Unit tests inside each module (`#[cfg(test)]`)

**Interfaces:**
- Consumes: Standard Rust + `serde`.
- Produces:
  - `pricing::calc_item_subtotal(unit_price: i64, qty: i64, addons: &[AddonSelection]) -> Result<i64, DomainError>`
  - `pricing::calc_order_totals(items_subtotal: i64, delivery_fee: i64, paid_amount: i64) -> Result<OrderTotals, DomainError>` (returns `subtotal_amount`, `total_amount`, `payment_status: PaymentStatus`)
  - `pricing::validate_addon_category(applicable_category_ids: Option<&[i64]>, menu_category_id: i64) -> bool`
  - `codes::format_order_code(date_key: &str, seq: i64, rand4: &str) -> String` (`DSM-YYMMDD-NNN-XXXX`)
  - `codes::mask_wa(wa: &str) -> String` (`0818-****-3414`)
  - `codes::calc_best_seller_score(avg_rating: Option<f64>, total_qty: i64) -> f64`
  - `fallback_parser::parse_wa_chat_text(text: &str, catalog: &[CatalogMenuRef], addons: &[CatalogAddonRef]) -> ParsedDraftOrder`

- [ ] **Step 1: Write failing unit tests in `pricing.rs`, `codes.rs`, and `fallback_parser.rs`**

Cover:
- `test_item_subtotal_with_multi_qty_addons`: `Mentai Isi 6` (25000 × 2) + `Extra Saos` (2000 × 2) + `Huruf Keju` (5000 × 1) = `59000`.
- `test_addon_blocked_for_frozen_category`: `validate_addon_category(Some(&[1, 2]), 3) == false`.
- `test_edit_paid_order_downgrades_to_dp` *(Review Focus #2)*: `calc_order_totals(65000, 10000, 50000)` → `total_amount = 75000`, `payment_status = PaymentStatus::Dp`.
- `test_order_code_and_wa_masking`: `format_order_code("270101", 7, "K7P2") == "DSM-270101-007-K7P2"`; `mask_wa("081808123414") == "0818-****-3414"`.
- `test_best_seller_score_weights_volume_over_single_five_star`: 50 sold @ 4.8 scores higher than 1 sold @ 5.0.
- `test_fallback_parser_extracts_mentai_and_sauce`: `"kak pesan mentai isi 6 2 box chili oil sama dimgor 1 an budi"` extracts 2 items + customer `"budi"`.

- [ ] **Step 2: Run tests to verify failure**

Run: `cargo test --manifest-path api/Cargo.toml domain::`
Expected: FAIL (functions not implemented).

- [ ] **Step 3: Implement `pricing.rs`, `codes.rs`, and `fallback_parser.rs`**

Use exact Best Seller formula from Spec Section 6C:
`avg_rating * 0.6 + (total_qty as f64 / 50.0).min(1.0) * 5.0 * 0.4` (when `total_qty > 0`, and fallback `total_qty as f64 * 0.01` when `avg_rating` is `None`).

- [ ] **Step 4: Run tests and commit**

Run: `cargo test --manifest-path api/Cargo.toml domain::`
Expected: PASS.
Commit: `git add api/src/domain && git commit -m "feat(api): add pure domain pricing, codes, best-seller, and fallback parser"`

---

### Task 3: Auth, Sessions, Password Hashing & RBAC Middleware (Rust)

**Files:**
- Create: `api/src/auth/mod.rs`
- Create: `api/src/auth/password.rs`
- Create: `api/src/auth/session.rs`
- Create: `api/src/auth/rbac.rs`
- Create: `api/src/routes/auth.rs`
- Modify: `api/src/lib.rs` (wire auth routes)

**Interfaces:**
- Consumes: D1 `users`, `sessions`, `activity_logs` tables.
- Produces:
  - `password::hash_password(plain: &str) -> Result<String, AuthError>` & `password::verify_password(plain: &str, stored: &str) -> bool` (PBKDF2-HMAC-SHA256, 100k iterations, random 16-byte salt).
  - `rbac::Role` (`Admin`, `Kasir`), `rbac::AuthUser { id, username, display_name, role }`.
  - `rbac::authorize(user: Option<&AuthUser>, required: AccessLevel) -> Result<(), (u16, &'static str)>` (`401` if `None`, `403` if `Kasir` requesting `AdminOnly`).
  - `session::build_session_cookie(token: &str, max_age_secs: i64) -> String` (`ichip_sid=...; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`).
  - Routes: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `GET/POST/PATCH /api/admin/users`.

- [ ] **Step 1: Write failing unit tests in `password.rs`, `session.rs`, and `rbac.rs`**

Cover:
- `test_password_hash_verify_roundtrip_and_wrong_password`.
- `test_session_cookie_flags`: asserts `HttpOnly`, `Secure`, `SameSite=Lax`, `Max-Age=2592000`.
- `test_rbac_kasir_denied_admin_only` *(Review Focus #3)*: `authorize(Some(&kasir), AccessLevel::AdminOnly) == Err((403, _))`, `authorize(None, AccessLevel::Staff) == Err((401, _))`, `authorize(Some(&kasir), AccessLevel::Staff) == Ok(())`.

- [ ] **Step 2: Run tests to verify failure**

Run: `cargo test --manifest-path api/Cargo.toml auth::`
Expected: FAIL.

- [ ] **Step 3: Implement `password.rs`, `session.rs`, `rbac.rs`, and `routes/auth.rs`**

Store only `SHA-256(token)` in D1 `sessions.token_hash`. Support `POST /api/admin/users` (admin creates `kasir` accounts) and `PATCH /api/admin/users/:id` (reset password / deactivate).

- [ ] **Step 4: Run tests and commit**

Run: `cargo test --manifest-path api/Cargo.toml auth::`
Expected: PASS.
Commit: `git add api/src/auth api/src/routes/auth.rs api/src/lib.rs && git commit -m "feat(api): add PBKDF2 auth, HttpOnly sessions, and RBAC middleware"`

---

### Task 4: Public Catalog, Dynamic Menu/Batch CRUD & Public Order/Tracking/Rating API

**Files:**
- Create: `api/src/routes/catalog.rs`
- Create: `api/src/routes/public_orders.rs`
- Modify: `api/src/routes/mod.rs`, `api/src/lib.rs`

**Interfaces:**
- Consumes: `domain::pricing`, `domain::codes`, `auth::rbac`, D1 `categories`, `menus`, `menu_variants`, `addons`, `batches`, `store_settings`, `order_counters`, `orders`, `order_items`, `ratings`.
- Produces:
  - Public routes:
    - `GET /api/public/catalog` → `{ store, ready_open, open_batches, categories, menus (with variants, avg_rating, total_qty, is_best_seller), addons }`
    - `POST /api/public/orders` → validates `ready_open` + `is_ready_available` (for `ready`) OR `batch.status == 'open'` + `is_po_available` (for `po`), computes snapshot prices server-side, increments `order_counters` atomically, returns `{ code, total_amount, tracking_url }`
    - `GET /api/public/tracking/:code` → `{ code, order_type, batch_name, status, payment_status, total_amount, paid_amount, delivery_type, customer_name, customer_wa_masked, items, can_rate, rated_menu_ids }` (strictly omits `delivery_address` & raw `customer_wa`)
    - `POST /api/public/tracking/:code/ratings` → inserts ratings (`1..=5`), rejects non-`selesai` (`400`) and duplicates (`409`)
  - Staff routes (`admin` + `kasir`):
    - `PATCH /api/staff/menus/:id/ready` (toggle `is_ready_available`)
    - `PATCH /api/staff/store/ready-open` (toggle `store_settings.ready_open`)
  - Admin-only routes (`admin`):
    - CRUD `/api/admin/categories`, `/api/admin/menus`, `/api/admin/addons`, `/api/admin/batches`, `PATCH /api/admin/store-settings`.

- [ ] **Step 1: Write failing validation unit tests in `catalog.rs` and `public_orders.rs`**

Cover:
- `test_ready_unavailable_blocks_ready_but_allows_po` *(Review Focus #1)*: validation helper rejects `order_type = "ready"` when `is_ready_available = false`, accepts `order_type = "po"` when `is_po_available = true` and `batch.status = "open"`.
- `test_ready_closed_blocks_public_ready_order` *(Review Focus #1)*: rejects `order_type = "ready"` when `ready_open = false`.
- `test_tracking_dto_omits_delivery_address_and_masks_wa` *(Review Focus #4)*: serialized JSON of `PublicTrackingResponse` contains `customer_wa_masked`, does NOT contain `"delivery_address"` or raw phone string.
- `test_rating_guard_requires_selesai_and_valid_stars` *(Review Focus #4)*: rejects `status != "selesai"` and `stars` outside `1..=5`.

- [ ] **Step 2: Run tests to verify failure**

Run: `cargo test --manifest-path api/Cargo.toml routes::`
Expected: FAIL.

- [ ] **Step 3: Implement `routes/catalog.rs` and `routes/public_orders.rs` and register in `lib.rs`**

- [ ] **Step 4: Run tests and commit**

Run: `cargo test --manifest-path api/Cargo.toml`
Expected: PASS.
Commit: `git add api/src/routes api/src/lib.rs && git commit -m "feat(api): add dynamic catalog, public order, tracking, and rating endpoints"`

---

### Task 5: Staff Order Management, Rekap Masak, Expense Ticketing & Financial Reports API

**Files:**
- Create: `api/src/routes/orders.rs`
- Create: `api/src/routes/expenses.rs`
- Create: `api/src/routes/reports.rs`
- Modify: `api/src/routes/mod.rs`, `api/src/lib.rs`

**Interfaces:**
- Consumes: `domain::pricing`, `domain::codes`, `auth::rbac`.
- Produces:
  - Staff Order routes (`admin` + `kasir`):
    - `GET /api/staff/orders` (filters: `status`, `order_type`, `batch_id`, `payment_status`, `q`)
    - `POST /api/staff/orders` (manual / confirmed scan draft)
    - `PATCH /api/staff/orders/:id` (**Edit Order**: updates items/qty/sauce/addons/session/delivery_fee/notes, recalculates `subtotal_amount`, `total_amount`, `payment_status`, logs diff to `activity_logs`)
    - `PATCH /api/staff/orders/:id/status` (`baru` → `disiapkan` → `selesai`, allowed even when unpaid)
    - `POST /api/staff/orders/:id/payments` (records `order_payments`, updates `paid_amount` & `payment_status`)
    - `POST /api/staff/orders/:id/cancel` (sets `dibatalkan` + `cancel_reason` + activity log)
    - `GET /api/staff/rekap-masak` (aggregates `baru` + `disiapkan` items by `order_type`/`batch_id`/`date`, including sauce breakdown & `Huruf Keju` notes)
  - Admin-only Order route: `DELETE /api/admin/orders/:id` (hard delete + activity log).
  - Expense Ticketing routes:
    - `POST /api/staff/expenses` (`admin` auto-`approved`; `kasir` created as `pending`)
    - `GET /api/staff/expenses/mine` (`kasir` sees only own submitted tickets)
    - `GET /api/admin/expenses` (all tickets + filter `status`/`date_from`/`date_to`)
    - `PATCH /api/admin/expenses/:id/review` (`admin` only: sets `approved` or `rejected` + `reject_reason`, logs activity)
  - Admin-only Reports route:
    - `GET /api/admin/reports/summary` (filters: `date_from`, `date_to`, `batch_id`): Cash-basis `omzet_makanan` (from `order_payments.created_at` excluding `delivery_fee` and excluding `dibatalkan`), `total_ongkir`, `pengeluaran_approved`, `laba_bersih`, `piutang_ready`, `piutang_po`, `best_sellers`, `recent_logs`.

- [ ] **Step 1: Write failing unit tests for expense initial status, edit-order recalculation, and report aggregation helpers**

Cover:
- `test_kasir_expense_starts_pending_admin_starts_approved`.
- `test_kasir_cannot_approve_own_ticket` *(Review Focus #3)*: RBAC guard rejects `Kasir` on `review_expense`.
- `test_cash_basis_omzet_excludes_delivery_fee_and_cancelled_orders`: verifies net profit = `omzet_makanan - approved_expenses`.
- `test_edit_order_recalculates_paid_to_dp` *(Review Focus #2)*.

- [ ] **Step 2: Run tests to verify failure**

Run: `cargo test --manifest-path api/Cargo.toml routes::`
Expected: FAIL.

- [ ] **Step 3: Implement `routes/orders.rs`, `routes/expenses.rs`, and `routes/reports.rs`**

- [ ] **Step 4: Run tests and commit**

Run: `cargo test --manifest-path api/Cargo.toml`
Expected: PASS.
Commit: `git add api/src/routes api/src/lib.rs && git commit -m "feat(api): add order management, rekap masak, expense ticketing, and reports"`

---

### Task 6: AI Proxy Endpoints — Scan Chat WA (Gemini Vision + Fallback) & Role-Aware Chatbot Pemandu

**Files:**
- Create: `api/src/routes/ai.rs`
- Modify: `api/src/routes/mod.rs`, `api/src/lib.rs`

**Interfaces:**
- Consumes: `auth::rbac` (`AccessLevel::Staff`), `domain::fallback_parser::parse_wa_chat_text`, Cloudflare Worker Secret `GEMINI_API_KEY`, D1 active catalog & open batches.
- Produces:
  - `POST /api/staff/ai/scan-order` (Body: `{ image_base64?: string, chat_text?: string }`) → `{ used_fallback: bool, notice?: string, draft: ParsedDraftOrder }`
  - `POST /api/staff/ai/help` (Body: `{ question: string }`) → `{ source: "faq" | "ai", answer: string }` (role-aware: `kasir` gets kasir guide without admin-only instructions).

- [ ] **Step 1: Write failing unit tests in `routes/ai.rs`**

Cover:
- `test_scan_order_fallback_on_gemini_429_with_text` *(Review Focus #5)*: returns `used_fallback: true` with locally parsed draft items.
- `test_scan_order_fallback_on_gemini_error_with_image_only` *(Review Focus #5)*: returns `used_fallback: true` with empty editable draft + friendly Indonesian notice (never 500).
- `test_help_instant_faq_matches_without_ai_call`: questions like `"cara scan ss wa"` or `"cara buka po"` return `source: "faq"` immediately; `kasir` asking `"cara lihat laba"` gets role-appropriate explanation.

- [ ] **Step 2: Run tests to verify failure**

Run: `cargo test --manifest-path api/Cargo.toml routes::ai`
Expected: FAIL.

- [ ] **Step 3: Implement `routes/ai.rs`**

Call Gemini 2.5 Flash REST endpoint (`generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`) with `responseMimeType: "application/json"` for `scan-order`, injecting live active menu/variant/addon/batch names from D1.

- [ ] **Step 4: Run tests and commit**

Run: `cargo test --manifest-path api/Cargo.toml`
Expected: PASS.
Commit: `git add api/src/routes/ai.rs api/src/lib.rs && git commit -m "feat(api): add Gemini scan-order with fallback and role-aware help chatbot"`

---

### Task 7: Frontend Core, `ichip` Design System & Public Client Portal (Vite + TS PWA)

**Files:**
- Create: `web/public/manifest.webmanifest`, `web/public/sw.js`
- Create: `web/src/styles/tokens.css`, `web/src/styles/app.css`
- Create: `web/src/lib/format.ts`, `web/src/lib/api.ts`, `web/src/lib/cart.ts`, `web/src/lib/wa-templates.ts`, `web/src/lib/image-webp.ts`, `web/src/router.ts`
- Create: `web/src/components/bottom-nav.ts`, `web/src/components/menu-sheet.ts`, `web/src/components/toast.ts`
- Create: `web/src/views/public/home.ts`, `web/src/views/public/menu.ts`, `web/src/views/public/cart.ts`, `web/src/views/public/tracking.ts`
- Modify: `web/index.html`, `web/src/main.ts`
- Test: `web/tests/client-utils.test.mjs`

**Interfaces:**
- Consumes: Public API endpoints from Task 4 (`/api/public/catalog`, `/api/public/orders`, `/api/public/tracking/:code`, `/api/public/tracking/:code/ratings`).
- Produces: Complete 4-tab Public PWA (`Beranda`, `Menu`, `Keranjang`, `Pesanan`) with `ichip` Warm Cream/Maroon/Forest Green theme, Kustomisasi Bottom Sheet (Ukuran, Saos, Add-on + Huruf Keju note), WA booking redirect (`wa.me/6281808123414`), 3-stage tracking, and post-`Selesai` Rating UI.

- [ ] **Step 1: Write failing unit tests in `web/tests/client-utils.test.mjs`**

Cover:
- `esc()` escapes `<script>&"'` cleanly.
- `calcCartTotal()` sums item variants + multi-qty addons accurately.
- `buildPublicBookingWaUrl()` generates valid `https://wa.me/6281808123414?text=...` containing order code, items, sauce, Huruf Keju note, and tracking link.
- `buildStaffReplyWaUrl()` includes `delivery_fee`, payment status, and `/pantau?code=...`.

- [ ] **Step 2: Run test to verify failure**

Run: `npm --prefix web test`
Expected: FAIL.

- [ ] **Step 3: Implement `tokens.css`, `app.css`, `lib/*`, `components/*`, and the 4 public views + PWA manifest/SW**

Ensure `index.html` loads `Plus Jakarta Sans` & `JetBrains Mono`, registers `sw.js` (app-shell cache only), and all interactive controls meet mobile 44px touch targets with floating bottom pill nav.

- [ ] **Step 4: Run unit tests + Vite production build and commit**

Run: `npm --prefix web test && npm --prefix web run build`
Expected: All tests PASS and `dist/` builds cleanly without TS errors.
Commit: `git add web && git commit -m "feat(web): implement ichip design system and public client portal PWA"`

---

### Task 8: Frontend Internal Portal (Admin & Kasir RBAC UI, Scan Chat WA, Ticketing, Reports & Chatbot)

**Files:**
- Create: `web/src/lib/export-report.ts`
- Create: `web/src/components/chatbot-fab.ts`
- Create: `web/src/views/staff/login.ts`
- Create: `web/src/views/staff/today.ts`
- Create: `web/src/views/staff/orders.ts`
- Create: `web/src/views/staff/finance.ts`
- Create: `web/src/views/staff/tickets.ts`
- Create: `web/src/views/staff/manage.ts`
- Create: `web/src/views/staff/stock.ts`
- Modify: `web/src/router.ts`, `web/src/main.ts`

**Interfaces:**
- Consumes: Auth API (Task 3), Staff/Admin Catalog, Orders, Expenses, Reports, and AI APIs (Tasks 4–6), shared `lib/*` & `components/bottom-nav.ts` (Task 7).
- Produces: Complete RBAC-aware Internal Portal:
  - `admin` 4-tab floating bottom nav: `Hari Ini`, `Pesanan`, `Uang`, `Kelola`.
  - `kasir` 4-tab floating bottom nav: `Hari Ini`, `Pesanan`, `Tiket`, `Stok`.
  - Floating `[?]` Chatbot Pemandu on all internal screens.
  - `📷 Scan Chat WA` flow (WebP screenshot upload or paste chat text → Draft Review modal → 1-tap Save).
  - Order Edit modal, Payment modal, 1-tap status advance (`Baru` → `Disiapkan` → `Selesai`), Template Chat WA button, Cancel/Delete (RBAC).
  - Expense Ticketing (`kasir` submit with optional WebP receipt + own ticket status; `admin` approve/reject queue + direct approved expense).
  - Admin Reports + XLSX/PDF export (`xlsx` + client-side printable/binary PDF).
  - Dynamic Menu/Variant/Add-On/Batch PO/Kasir Account/Store Settings management + quick Ready Open & Menu Ready Stock toggles.

- [ ] **Step 1: Implement `login.ts`, `chatbot-fab.ts`, and role-aware routing guards in `router.ts`**

Redirect unauthenticated `/admin/*` to `/admin/login`; redirect `kasir` away from admin-only routes (`/admin/uang`, `/admin/kelola`) to `/admin/hari-ini`.

- [ ] **Step 2: Implement `today.ts` (Scan Chat WA + Manual + Rekap Masak + Admin KPIs) and `orders.ts` (Queue + Edit + Bayar + WA Template)**

- [ ] **Step 3: Implement `finance.ts` + `export-report.ts` (Admin), `tickets.ts` (Kasir), `manage.ts` (Admin dynamic catalog/PO/users/settings), and `stock.ts` (Kasir quick Ready stock & Ready Open toggles)**

- [ ] **Step 4: Run full verification (Rust tests + Web tests + Vite build + Wrangler dry-run check) and commit**

Run:
```bash
cargo test --manifest-path api/Cargo.toml && npm --prefix web test && npm --prefix web run build
```
Expected: All Rust unit tests PASS, all Web unit tests PASS, and `dist/` builds cleanly.
Commit: `git add web && git commit -m "feat(web): implement admin and kasir RBAC portal, AI scan, ticketing, and chatbot"`
