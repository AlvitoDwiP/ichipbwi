# Design Document: ichip — Aplikasi Kasir, Order Online & Manajemen Dimsum

**Tanggal:** 2027-01-01
**Brand UMKM:** `ichip` (*definitely delicious*) · WA `0818-0812-3414` · IG `@ichipbwi` · Kesilir (Belakang Telkom Pesanggaran, Banyuwangi)
**Status:** Siap Review & Persetujuan User (Builder Check Selesai)

---

## 1. Tujuan & Alasan (Intent & Why)

Membangun aplikasi web progresif (**PWA**) kasir, booking online, pelacakan pesanan, dan pencatatan keuangan untuk usaha makanan dimsum **`ichip`**, terinspirasi dari struktur fungsional *Cungking.Shoescleaning – Kasir v2* namun dirombak total pada domain makanan dan antarmukanya.

**Masalah utama yang diselesaikan:**
- Owner adalah orang yang sibuk dan tidak mau ribet membuka banyak aplikasi (Notes, Excel, kalkulator, Canva nota). Sehari-hari ia hanya ingin bolak-balik **WhatsApp ↔ aplikasi ini** di HP.
- Pola jualan campuran (**Ready Harian** + **Open PO per Batch/Event**) membuat rekap jumlah dimsum yang harus dimasak/dikukus rawan salah hitung jika dicatat manual dari chat WA.
- Biaya operasional aplikasi harus **Rp0** (menggunakan layanan gratis yang tahan lama).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Zero-Friction di HP (Mobile-First Satu Tangan):** Floating bottom tab bar konsisten baik di Portal Pelanggan maupun Portal Internal (`admin` / `kasir`).
2. **Input Order Super Cepat dari WA:** Upload screenshot chat WA (atau paste teks chat) → AI otomatis mengekstrak item, ukuran, saos, add-on, dan data pelanggan menjadi **Draft Order** yang tinggal dicek 2 detik dan disimpan.
3. **Dual-Portal + Template WA:** Pelanggan pesan di web (katalog dinamis) → order masuk ke antrean → pelanggan langsung diarahkan ke WA owner dengan template chat pesanan lengkap + kode lacak status.
4. **Status Ringkas 3 Tahap:** `Baru` → `Disiapkan` → `Selesai` (+ `Dibatalkan` untuk arsip audit).
5. **Rating & Best Seller Otomatis:** Pelanggan memberi rating 1–5 bintang setelah order `Selesai` (1x per kode order). Ranking **Best Seller** dihitung dari kombinasi rating dan jumlah terjual.
6. **RBAC 3 Aktor (`admin`, `kasir`, `publik`) + Expense Ticketing:** Kasir fokus operasional & dapat mengajukan tiket pengeluaran belanja harian (`Menunggu` → `Disetujui`/`Ditolak` oleh Admin) tanpa melihat angka omzet/laba.
7. **Chatbot Pemandu Aplikasi:** Asisten bawaan di portal internal agar owner/kasir tidak perlu menghafal alur aplikasi.
8. **Biaya Operasional Rp0.**

### Non-Goals (Tidak Dibangun di Versi Ini)
- Modul payroll/gaji karyawan, bagi hasil owner, cicilan, wishlist investasi, dan HPP per gram bahan (sengaja dipangkas dari referensi app sepatu agar tidak membebani pikiran owner).
- Integrasi payment gateway otomatis (Midtrans/Xendit) dan integrasi API kurir/ojol otomatis (pembayaran tetap dicatat manual: Tunai / Transfer / QRIS; pengiriman: Ambil Sendiri / Diantar dengan ongkir dicatat manual di order).
- **Generator Nota PNG (HTML5 Canvas):** Ditunda sementara sesuai permintaan user; diganti dengan **Template Chat WA rapi** langsung ke nomor tujuan pelanggan.
- Aplikasi native iOS/Android terpisah (cukup PWA yang bisa *Add to Home Screen*).
- Login/akun pelanggan (pelanggan cukup pakai kode order untuk lacak & rating).

### Anti-Goals (Tanda Kegagalan Meski Secara Teknis Jalan)
- Owner masih harus klik lebih dari 3–4 langkah untuk mencatat order dari chat WA.
- Operasional toko macet ketika kuota gratis AI habis atau sinyal sedang lambat.
- Kasir bisa mengintip laporan laba/omzet atau menyetujui pengeluarannya sendiri lewat manipulasi UI/API.
- Warna merah marun pamflet membuat layar terasa gelap, penuh, atau melelahkan mata di HP.

---

## 3. Pendekatan Arsitektur (Approaches Considered)

Tiga pendekatan Rp0 telah dibandingkan:

1. **Opsi 1 — Full Rust (Leptos/Dioxus WASM + Rust Cloudflare Workers + D1):**
   - *Trade-off:* 100% Rust, tapi bundle WASM awal lebih berat di HP dengan sinyal lemah, dan fitur browser-native (Nota PNG HTML5 Canvas, kompresi WebP, ekspor XLSX/PDF, PWA) lebih rumit karena tetap butuh jembatan JS.
2. **Opsi 2 — Hybrid: Frontend PWA Ringan (Vite + TypeScript) + Backend Rust (`worker-rs`) di Cloudflare Workers Static Assets + Cloudflare D1 + Gemini API Free Tier *(DIPILIH)*:**
   - *Alasan dipilih:* Memanfaatkan Rust di tempat kekuatannya (API cepat tanpa cold start, RBAC ketat, validasi data, proxy AI aman), sementara frontend tetap super ringan (<1 detik di HP) dan langsung memanfaatkan ekosistem web untuk kompresi gambar, ekspor Excel/PDF, dan PWA. Semuanya satu atap di Cloudflare dengan biaya **Rp0** (Workers 100k req/hari + Static Assets + D1 5GB / 5M reads/hari + Gemini Free Tier).
   - **Keputusan Topologi Hosting *(Call Saya)*:** Menggunakan **Cloudflare Workers Static Assets** (frontend hasil build Vite + API Rust `/api/*` di-deploy dalam **1 origin yang sama**, misal `ichip-app.workers.dev` atau custom domain nanti). Ini memastikan cookie sesi `HttpOnly; SameSite=Lax` bekerja 100% mulus di **Safari iOS / Android** meski tanpa beli custom domain (menghindari masalah *cross-site cookie* antara `*.pages.dev` dan `*.workers.dev`).
3. **Opsi 3 — Full TypeScript PWA + Firebase Spark + Serverless Function Tipis:**
   - *Trade-off:* Paling cepat dibangun dengan offline cache bawaan Firebase, tetapi tidak memakai Rust sama sekali.

**Keputusan User:** **Opsi 2 (ACC tanpa revisi).**

---

## 4. Aktor & Matriks RBAC (`admin`, `kasir`, `publik`)

Semua aturan RBAC **wajib ditegakkan di Backend Rust** (middleware autentikasi & otorisasi per route), bukan sekadar disembunyikan di frontend. Endpoint yang tidak sesuai role mengembalikan HTTP `403 Forbidden`.

| Kemampuan / Modul | `publik` | `kasir` | `admin` |
|---|:---:|:---:|:---:|
| Baca katalog menu aktif, add-on, batch PO buka, badge Best Seller | ✅ | ✅ | ✅ |
| Buat order publik (`/pesan`) & terima template WA + kode lacak | ✅ | ✅ | ✅ |
| Lacak status order via kode (WA tersamarkan) & kirim rating 1x saat `Selesai` | ✅ | ✅ | ✅ |
| Dashboard `Hari Ini`: Order aktif & **Rekap Masak** (Ready / Batch PO) | ❌ | ✅ | ✅ |
| Dashboard `Hari Ini`: Angka Omzet, Piutang, Ranking Best Seller | ❌ | ❌ | ✅ |
| Input order manual, **Edit Order** (item/qty/saos/ongkir), & **Scan Chat WA (AI + fallback)** | ❌ | ✅ | ✅ |
| Ubah status order (`Baru` → `Disiapkan` → `Selesai`) | ❌ | ✅ | ✅ |
| Catat pembayaran (`Belum Bayar` / `DP` / `Lunas`) & Kirim **Template Chat WA** | ❌ | ✅ | ✅ |
| Batalkan order (`Dibatalkan` + alasan, tercatat di audit log) | ❌ | ✅ | ✅ |
| Hapus permanen order | ❌ | ❌ | ✅ |
| Saklar cepat **Stok Ready Hari Ini** per menu & **Buka/Tutup Sesi Ready Hari Ini** | ❌ | ✅ | ✅ |
| **Tambah / Edit / Hapus** Menu, Varian Ukuran, Saos, Add-On, Stok PO & Batch PO | ❌ | ❌ | ✅ |
| **Tiket Pengeluaran:** Ajukan tiket belanja harian (+ foto struk opsional) & lihat status tiket sendiri | ❌ | ✅ | ✅ (langsung `Disetujui`) |
| **Approval Tiket Pengeluaran:** Setujui / Tolak (+ alasan) tiket kasir | ❌ | ❌ | ✅ |
| **Laporan Keuangan:** Omzet, Pengeluaran, Laba Bersih, Piutang, Ekspor Excel/PDF | ❌ | ❌ | ✅ |
| **Pengaturan:** Kelola akun kasir, info toko/WA/rekening/QRIS nota, Audit Log | ❌ | ❌ | ✅ |
| **Chatbot Pemandu `[?]`** (konteks disesuaikan role) | ❌ | ✅ | ✅ |

---

## 5. Arsitektur UI/UX & Identitas Visual (`ichip`)

Mengadopsi tata letak mobile-first bersih dari referensi *Mado Coffee* (kartu lembut, pill selector, **floating bottom pill navigation** konsisten di Client & Admin/Kasir) yang dipadukan dengan **palet warna asli pamflet `ichip`**:

### Palet Warna & Tipografi (Keputusan Bersama + Proposal Builder)
- **Canvas Background:** Warm Cream `#F7F1E8` (ringan di mata, tidak gelap seperti poster cetak).
- **Card Surface:** Warm White `#FFFDF9` dengan border tipis `#EADFD2`, radius kartu `20px–24px`.
- **Primary Brand & CTA:** Maroon `ichip` `#8E1F2A` (tombol utama, pill aktif di bottom nav, tombol `+`, highlight terpilih).
- **Secondary Accent:** Forest Green `ichip` `#1E5C34` (harga, badge `Ready`, badge `Best Seller`, status `Selesai` / `Lunas`).
- **Status Semantic:** `Baru` (Amber `#B45309` bg `#FEF3C7`), `Disiapkan` (Terracotta `#C2410C` bg `#FFEDD5`), `Selesai` (Forest Green `#1E5C34` bg `#DCFCE7`), `Dibatalkan` (Muted Slate `#64748B` bg `#F1F5F9`).
- **Aksen Khas `ichip`:** Strip kotak-kotak (*checkered*) marun-krem tipis digunakan secara hemat pada banner info sesi/PO di halaman publik.
- **Tipografi (Call Saya):** `Plus Jakarta Sans` untuk UI/judul, `JetBrains Mono` (*tabular-nums*) untuk kode order dan nominal Rupiah agar angka sejajar rapi.
- **Responsivitas Desktop (Call Saya):** Portal Publik tampil terpusat bergaya mobile app (`max-width: 480px`), Portal Admin/Kasir adaptif (`max-width: 720px` di desktop) dengan floating bottom tab bar tetap konsisten di bawah.

### Struktur Layar Portal Publik (4 Tab Bawah)
1. **Tab `Beranda` (`/`):** Header logo `ichip` + ikon keranjang (badge qty), headline *"Mau dimsum apa hari ini?"*, selector/badge sesi aktif (**Ready Hari Ini** / **Batch PO** yang buka), kartu geser horizontal **Best Seller** (foto + rating bintang + harga), filter kategori dinamis (`Semua`, `Dimsum`, `Dimgor`, `Frozen`, dll.), dan daftar menu cepat.
2. **Tab `Menu` (`/menu`):** Daftar lengkap menu aktif + tombol `+` bulat. Klik menu membuka **Bottom Sheet Kustomisasi** dengan *pill selector*:
   - **Varian/Ukuran** (jika menu punya >1 varian, misal `Isi 6` | `Isi 16`),
   - **Pilihan Saos/Opsi Gratis** (dikonfigurasi dari admin, default `Chili Oil` | `Hot Lava`),
   - **Add-On Berbayar** (multi-select, misal `Extra Saos +2K`, `Keju Slice +2K`, `Huruf Keju +5K` — jika add-on bertanda `requires_note = true`, muncul 1 kolom teks singkat untuk menulis huruf/ucapan),
   - Tombol CTA Marun: `Tambah ke Keranjang · RpXX.XXX`.
3. **Tab `Keranjang` (`/keranjang`):** Daftar item beserta pilihan varian/saos/add-on, ubah qty/hapus, pilih sesi (**Ready Hari Ini** jika sedang buka, atau **Batch PO** yang sedang buka), form ringkas (Nama, No WA, `Ambil Sendiri` di Kesilir atau `Diantar` + alamat/catatan). Tombol **`Pesan & Lanjut ke WA`** → simpan order ke D1 → tampilkan kode lacak (`DSM-YYMMDD-NNN-XXXX`) + tombol buka `wa.me/6281808123414` berisi template pesanan rapi.
4. **Tab `Pesanan` (`/pantau`):** Input/simpan otomatis kode order terakhir di `localStorage` HP pelanggan → tampilkan kartu progress 3 tahap (`Baru` → `Disiapkan` → `Selesai`). Jika status `Selesai` dan belum pernah dinilai, tampilkan kartu **Beri Rating ⭐ 1–5** (+ komentar singkat opsional) untuk menu yang dibeli + tombol **Pesan Lagi**.

### Struktur Layar Portal Internal (Floating Bottom Tab Bar)
- **`admin` (4 Tab Bawah):** `Hari Ini` · `Pesanan` · `Uang` · `Kelola`
- **`kasir` (4 Tab Bawah):** `Hari Ini` · `Pesanan` · `Tiket` (pengajuan pengeluaran kasir) · `Stok` (toggle menu tersedia/habis + akun/logout)
- **Tombol Mengambang `[?]` (Chatbot Pemandu):** Muncul di semua layar internal (pojok kanan bawah, di atas bottom nav). Berisi tombol pertanyaan cepat (*instant FAQ*, 0 kuota AI) + kolom tanya bebas via Gemini dengan konteks dokumentasi aplikasi sesuai role (`admin` vs `kasir`).

---

## 6. Alur Fitur Kunci

### A. Auto-Input Order dari Screenshot Chat WA (+ Fallback)
1. User (`admin`/`kasir`) tap **`📷 Scan Chat WA`** di Tab `Hari Ini`.
2. Pilih gambar screenshot dari galeri HP (dikompres ke WebP max 1024px di browser) **atau** pilih tab **Paste Teks Chat**.
3. Backend Rust mengambil katalog menu aktif (beserta varian, saos, add-on) + daftar Batch PO aktif dari D1, lalu memanggil **Gemini 2.5 Flash (Free Tier)** dengan *structured JSON output* untuk memetakan chat ke format draft order.
4. **Fallback Anti-Macet:** Jika Gemini error / timeout / kuota habis (HTTP 429/5xx), Backend Rust menjalankan parser teks lokal berbasis aturan (untuk input paste teks) atau mengembalikan form manual kosong dengan pesan ramah tanpa memblokir input.
5. Frontend menampilkan **Draft Order** yang sudah terisi penuh (nama, WA jika ada, sesi Ready/PO, item + varian + saos + add-on + catatan, estimasi total). User cek sekilas & tap **Simpan Order**.

### B. Rekap Masak (Ready Harian & Batch PO)
- Query SQL di D1 mengelompokkan seluruh `order_items` dari order berstatus `Baru` dan `Disiapkan`, difilter berdasarkan `batch_id` (atau `order_type = 'ready'` pada tanggal tertentu).
- Menampilkan agregat per `(menu_name, variant_name)`, breakdown saos (`Chili Oil` vs `Hot Lava`), serta daftar catatan khusus (misal teks *Huruf Keju*) agar dapur tidak terlewat satu pun detail.

### C. Rating & Rumus Best Seller
- Pelanggan hanya dapat mengirim rating jika `order.status == 'selesai'` dan belum ada record di tabel `ratings` untuk `order_id` tersebut (`UNIQUE(order_id, menu_id)`).
- Skor Best Seller dihitung di SQL D1 dengan pendekatan *weighted score* sederhana:
  `best_seller_score = (avg_rating * 0.6 + min(total_qty / 50.0, 1.0) * 5.0 * 0.4)` (untuk menu dengan `total_qty > 0`, diurutkan menurun; jika belum ada rating, diurutkan berdasarkan `total_qty`). Top 3 menu aktif otomatis mendapat badge **Best Seller** di portal pelanggan.

### D. Tiket Pengeluaran Kasir (`expense_tickets`)
- `kasir` input pengeluaran: nominal, kategori (`Bahan`, `Kemasan`, `Gas/Listrik`, `Lainnya`), keterangan, dan foto struk opsional (dikompres WebP kecil, disimpan sebagai base64/R2/blob sesuai limit D1 — *lihat keputusan penyimpanan gambar di bawah*). Status awal: `pending`.
- `admin` melihat daftar tiket `pending` di Tab `Uang`, lalu klik **Setujui (`approved`)** atau **Tolak (`rejected` + alasan)**.
- Input pengeluaran langsung oleh `admin` otomatis berstatus `approved`.
- Laporan Laba Bersih (`Omzet Diterima - Pengeluaran Approved`) **hanya** menghitung record berstatus `approved`.

### E. Pembayaran, Edit Order, Ongkir & Template Chat WA
- **Status Bayar:** `unpaid` (`Belum Bayar`), `dp` (`DP`), `paid` (`Lunas`), dengan metode `Tunai`, `Transfer`, atau `QRIS`.
- **Aturan Bisnis Makanan:** Order tetap boleh dipindah ke status `Selesai` meski belum lunas (mendukung COD / bayar saat ambil), namun tetap masuk daftar **Belum Lunas** sampai dilunasi.
- **Edit Order:** `admin` dan `kasir` dapat mengedit item, jumlah, saos, add-on, sesi Ready/PO, maupun ongkir pada order yang belum `Dibatalkan`. Backend Rust otomatis menghitung ulang `subtotal_amount`, `total_amount` (`subtotal_amount + delivery_fee`), dan menyinkronkan ulang `payment_status` (serta mencatat diff di `activity_logs`).
- **Ongkir (`delivery_fee`):** Dicatat pada order saat pengiriman = `Diantar` (default `0`). Ongkir ikut dijumlahkan pada **Total Tagihan Pelanggan** di template chat WA, namun **dipisahkan dari Omzet Makanan** pada laporan laba bersih agar tidak menggelembungkan profit dimsum.
- **Template Chat WA (Pengganti Nota PNG Sementara):** Tombol 1-tap untuk membuka WhatsApp langsung ke nomor pelanggan dengan teks rekap rapi (kode order, rincian item/saos/add-on, ongkir jika ada, total & status bayar, serta link pantau `/pantau?code=...`).

### F. Pemisahan Stok `Ready Hari Ini` vs `Batch PO` & Aturan Add-On
- **Saklar Sesi Ready Hari Ini:** `store_settings.ready_open` (boolean, dapat di-toggle oleh `admin` dan `kasir`). Jika dimatikan, pelanggan di portal publik hanya bisa memesan untuk **Batch PO** yang sedang buka.
- **Stok Menu Terpisah:** Setiap menu punya `is_ready_available` (stok Ready hari ini — bisa dimatikan cepat oleh kasir/admin saat habis) dan `is_po_available` (ketersediaan untuk PO — diatur admin). Mematikan `is_ready_available` **tidak** menutup pemesanan menu tersebut untuk Batch PO berikutnya.
- **Lingkup & Harga Add-On *(Call Saya)*:** Setiap add-on dapat dikaitkan ke kategori tertentu (misal `Extra Saos`, `Keju Slice`, `Huruf Keju` aktif untuk kategori *Dimsum Kukus* & *Dimsum Goreng*, tidak untuk *Frozen*). Add-on memiliki kuantitas sendiri (`qty`, misal 2x Extra Saos) sehingga biaya add-on = `addon.price × addon.qty`, bukan dikali porsi secara paksa.

### G. Basis Akuntansi Laporan Keuangan *(Call Saya)*
- **Omzet Diterima (Cash Basis):** Dihitung berdasarkan tanggal pembayaran diterima (`order_payments.created_at`) pada order yang **tidak** berstatus `Dibatalkan`, tidak termasuk komponen ongkir (`delivery_fee`).
- **Piutang (Belum Lunas):** Total sisa tagihan (`total_amount - paid_amount`) dari seluruh order non-`Dibatalkan` dengan `paid_amount < total_amount` (bisa difilter *Ready* vs *PO* di dashboard agar owner mudah membedakan piutang harian vs PO mendatang).
- **Order Dibatalkan:** Riwayat order & pembayaran tetap tersimpan untuk audit, tetapi otomatis dikecualikan dari Omzet, Piutang, dan Rekap Masak (dianggap batal/refund).
- **Laba Bersih:** `Omzet Diterima (non-ongkir) - Total Pengeluaran Approved`.

### H. Cakupan Offline PWA *(Call Saya)*
- PWA men-cache *app shell* (HTML/CSS/JS) agar buka aplikasi cepat saat sinyal toko lemah, plus *retry* otomatis/manual yang jelas saat request gagal. Aplikasi **tidak** membuat *offline write queue* lokal (IndexedDB sync) untuk menjaga arsitektur D1 tetap sederhana dan bebas konflik nomor order.

---

## 7. Skema Data (Cloudflare D1 — SQLite)

Semua harga item disimpan sebagai **snapshot** pada `order_items` saat transaksi dibuat, sehingga perubahan harga menu di masa depan tidak merusak laporan historis.

Tabel utama:
1. `users`: `id`, `username` (UNIQUE), `display_name`, `role` (`admin` | `kasir`), `password_hash` (PBKDF2/Argon2), `is_active`, `created_at`.
2. `sessions`: `token_hash` (PK), `user_id` (FK), `role`, `expires_at`, `created_at`.
3. `store_settings`: `key` (PK), `value_json` (nama toko, WA `0818-0812-3414`, alamat Kesilir, `ready_open` boolean saklar Ready Hari Ini, rekening, template WA).
4. `categories`: `id`, `name`, `sort_order`, `is_active`.
5. `menus`: `id`, `category_id` (FK), `name`, `description`, `image_data` (WebP terkompresi), `has_sauce_option` (bool), `sauce_options_json` (misal `["Chili Oil","Hot Lava"]`), `is_ready_available` (bool — stok Ready hari ini, bisa di-toggle kasir/admin), `is_po_available` (bool — ketersediaan untuk Batch PO, diatur admin), `is_active` (bool — soft delete admin), `sort_order`.
6. `menu_variants`: `id`, `menu_id` (FK), `label` (misal `Isi 6`, `Isi 16`, `Regular`), `price` (INTEGER), `is_active`, `sort_order`.
7. `addons`: `id`, `name` (misal `Extra Saos`, `Keju Slice`, `Huruf Keju`), `price` (INTEGER), `requires_note` (bool), `applicable_category_ids_json` (array ID kategori yang boleh memakai add-on ini, null = semua), `is_active`, `sort_order`.
8. `batches`: `id`, `name` (misal `PO Jumat 10 Jan`), `batch_date` (YYYY-MM-DD), `status` (`open` | `closed`), `notes`, `created_at`.
9. `order_counters`: `date_key` (PK, `YYMMDD`), `last_seq` (INTEGER — update atomik di D1 untuk bagian nomor urut kode `DSM-YYMMDD-NNN-XXXX`).
10. `orders`: `id`, `code` (UNIQUE, format `DSM-YYMMDD-NNN-XXXX` dengan 4 karakter acak anti-tebak), `source` (`public` | `admin` | `scan_wa`), `order_type` (`ready` | `po`), `batch_id` (FK nullable), `customer_name`, `customer_wa`, `delivery_type` (`pickup` | `delivery`), `delivery_address`, `delivery_fee` (INTEGER, default 0), `notes`, `status` (`baru` | `disiapkan` | `selesai` | `dibatalkan`), `cancel_reason`, `subtotal_amount` (INTEGER), `total_amount` (INTEGER = `subtotal_amount + delivery_fee`), `paid_amount` (INTEGER), `payment_status` (`unpaid` | `dp` | `paid`), `payment_method` (`tunai` | `transfer` | `qris` | null), `created_by_user_id` (nullable), `created_at`, `updated_at`.
11. `order_items`: `id`, `order_id` (FK), `menu_id`, `menu_name_snapshot`, `variant_label_snapshot`, `unit_price_snapshot`, `qty`, `sauce_choice`, `addons_json` (array snapshot `{name, price, qty, note}`), `subtotal`.
12. `order_payments`: `id`, `order_id` (FK), `amount`, `method`, `recorded_by_user_id`, `created_at`.
13. `ratings`: `id`, `order_id` (FK), `menu_id` (FK), `stars` (1–5), `comment`, `created_at` — `UNIQUE(order_id, menu_id)`.
14. `expenses`: `id`, `amount`, `category`, `description`, `receipt_image` (WebP kecil opsional), `status` (`pending` | `approved` | `rejected`), `reject_reason`, `submitted_by_user_id`, `reviewed_by_user_id`, `expense_date`, `created_at`, `reviewed_at`.
15. `activity_logs`: `id`, `user_id`, `role`, `action`, `target_type`, `target_id`, `detail_json`, `created_at`.

**Seed Data Awal (dari Pamflet `ichip`):**
- Kategori: `Dimsum Kukus`, `Dimsum Goreng`, `Frozen`.
- Menu + Varian:
  - `Mentai` (`Isi 6`: 25.000, `Isi 16`: 65.000, saos: Chili Oil / Hot Lava)
  - `Mix` (`Isi 6`: 23.000, `Isi 16`: 60.000, saos: Chili Oil / Hot Lava)
  - `Ori` (`Isi 6`: 20.000, `Isi 16`: 52.000, saos: Chili Oil / Hot Lava)
  - `Dimgor` (`Porsi`: 15.000)
  - `Dimgor Mentai` (`Porsi`: 18.000)
  - `Dimsum Frozen` (`Pack`: 30.000)
- Add-On: `Extra Saos` (2.000), `Keju Slice` (2.000), `Huruf Keju` (5.000, `requires_note = true`).

---

## 8. Keamanan & Pengendalian Risiko

1. **Autentikasi & Sesi:** Password di-hash di Rust (PBKDF2-HMAC-SHA256 + salt unik). Cookie sesi `HttpOnly`, `Secure`, `SameSite=Lax` berlaku 30 hari (nyaman di HP owner).
2. **Isolasi Publik & Anti-Enumerasi *(Call Saya)*:** Format kode order `DSM-YYMMDD-NNN-XXXX` (4 karakter acak alfanumerik) mencegah orang menebak kode order orang lain. Endpoint publik `/api/public/tracking/:code` selalu menyamarkan nomor WA (`0818-****-3414`) dan **tidak mengembalikan alamat rumah lengkap (`delivery_address`)**—hanya jenis pengiriman (`Ambil Sendiri` / `Diantar`). Rate-limit ringan diterapkan pada booking publik & login.
3. **Proteksi API Key AI:** `GEMINI_API_KEY` disimpan sebagai Cloudflare Worker Secret (tidak pernah dikirim ke frontend). Endpoint `/api/ai/scan-order` dan `/api/ai/help` wajib lolos middleware sesi (`admin` atau `kasir`).
4. **Penyimpanan Gambar (Call Saya):** Foto menu & foto struk tiket kasir dikompres agresif di browser ke WebP (max 400px untuk thumbnail menu, max 800px kualitas 0.65 untuk struk, target <60KB) sehingga aman disimpan langsung di D1 tanpa butuh layanan storage berbayar tambahan (tetap Rp0 dan 1 layanan saja).
5. **Anti-XSS & Double Submit:** Semua teks user di-escape sebelum render DOM; tombol submit dikunci selama request async berjalan.

---

## 9. Yang Diserahkan ke Builder (Left to the Builder)

- Struktur folder detail monorepo (`web/` untuk Vite+TS, `api/` untuk Rust `worker-rs` + migrasi SQL `migrations/`).
- Detail CSS token, animasi transisi bottom sheet, dan layout komponen PWA manifest / service worker.
- Detail prompt engineering Gemini untuk ekstraksi JSON order dan system prompt Chatbot Pemandu.
- Detail implementasi ekspor XLSX/PDF client-side dan format template teks WhatsApp.
- Test suite unit (kalkulasi harga, rumus Best Seller, parser fallback, RBAC rules) dan integrasi API.
