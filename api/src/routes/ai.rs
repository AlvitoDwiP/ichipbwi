use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use worker::*;

use crate::auth::rbac::{AccessLevel, Role};
use crate::domain::fallback_parser::{
    parse_wa_chat_text, CatalogAddonRef, CatalogMenuRef, CatalogVariantRef, ParsedDraftOrder,
};
use crate::routes::auth::{json_error, require_access};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanOrderResponse {
    pub used_fallback: bool,
    pub notice: Option<String>,
    pub draft: ParsedDraftOrder,
}

pub fn build_scan_fallback(
    chat_text: Option<&str>,
    catalog: &[CatalogMenuRef],
    addons: &[CatalogAddonRef],
    reason: &str,
) -> ScanOrderResponse {
    let draft = match chat_text.map(str::trim).filter(|s| !s.is_empty()) {
        Some(text) => parse_wa_chat_text(text, catalog, addons),
        None => ParsedDraftOrder {
            customer_name: String::new(),
            customer_wa: String::new(),
            order_type: "ready".to_string(),
            delivery_type: "pickup".to_string(),
            delivery_address: String::new(),
            notes: String::new(),
            items: vec![],
        },
    };
    ScanOrderResponse {
        used_fallback: true,
        notice: Some(format!(
            "{reason}. Silakan cek atau lengkapi draft order di bawah sebelum disimpan."
        )),
        draft,
    }
}

pub fn match_instant_faq(question: &str, role: Role) -> Option<String> {
    let q = question.to_lowercase();

    if q.contains("scan") || q.contains("screenshot") || q.contains("ss ") || q.ends_with("ss") {
        return Some(
            "Cara input order dari Scan Chat WA:\n1. Buka tab Hari Ini lalu tap tombol marun 'Scan Chat WA'.\n2. Pilih screenshot chat pelanggan dari galeri HP (atau pindah ke mode Paste Teks Chat).\n3. Tunggu 1–2 detik, cek hasil Draft Order (menu, ukuran, saos, add-on), edit jika perlu, lalu tap 'Simpan Order'."
                .to_string(),
        );
    }

    if q.contains("buka po") || q.contains("batch po") || q.contains("event") {
        return match role {
            Role::Admin => Some(
                "Cara buka Batch PO baru:\n1. Masuk ke tab Kelola di pojok kanan bawah.\n2. Di bagian 'Batch PO / Event', tap '+ Buka Batch PO'.\n3. Isi nama batch (misal: PO Jumat) dan tanggalnya, lalu simpan. Batch PO langsung muncul di halaman pelanggan."
                    .to_string(),
            ),
            Role::Kasir => Some(
                "Pembuatan atau penutupan Batch PO hanya bisa dilakukan oleh akun Admin (Owner). Kamu bisa tetap memantau dan memproses order PO di tab Hari Ini dan Pesanan."
                    .to_string(),
            ),
        };
    }

    if q.contains("tutup ready") || q.contains("stok") || q.contains("habis") {
        let tab_name = if role == Role::Admin { "Kelola" } else { "Stok" };
        return Some(format!(
            "Cara atur stok Ready Hari Ini:\n1. Buka tab {tab_name}.\n2. Matikan saklar 'Sesi Ready Hari Ini' jika toko hanya buka PO hari ini.\n3. Atau matikan saklar Ready di menu tertentu jika habis hari ini — menu tersebut tetap bisa dipesan pelanggan untuk Batch PO berikutnya."
        ));
    }

    if q.contains("wa") || q.contains("nota") || q.contains("kirim") {
        return Some(
            "Cara kirim rekap pesanan ke WA pelanggan:\n1. Buka tab Pesanan lalu cari kartu order pelanggan.\n2. Tap tombol 'Kirim WA'.\n3. WhatsApp akan otomatis terbuka dengan pesan rekap lengkap (menu, ongkir, status bayar, dan link lacak status) ke nomor pelanggan."
                .to_string(),
        );
    }

    if q.contains("tiket") || q.contains("pengeluaran") || q.contains("belanja") {
        return match role {
            Role::Kasir => Some(
                "Cara ajukan tiket belanja harian (Kasir):\n1. Buka tab Tiket di bar bawah.\n2. Tap '+ Ajukan Belanja', isi nominal, kategori (Bahan/Kemasan/Gas), keterangan, dan foto struk opsional.\n3. Status tiket akan 'Menunggu' sampai disetujui oleh Admin."
                    .to_string(),
            ),
            Role::Admin => Some(
                "Cara kelola pengeluaran & tiket kasir:\n1. Buka tab Uang di bar bawah.\n2. Tiket belanja dari kasir muncul di bagian atas dengan tombol Setujui / Tolak.\n3. Kamu juga bisa tap '+ Catat Belanja' yang langsung berstatus Disetujui dan masuk hitungan laba."
                    .to_string(),
            ),
        };
    }

    if q.contains("laba") || q.contains("omzet") || q.contains("laporan") || q.contains("excel") {
        return match role {
            Role::Admin => Some(
                "Cara lihat laporan omzet & laba bersih:\n1. Buka tab Uang di bar bawah.\n2. Pilih rentang tanggal atau Batch PO.\n3. Sistem menampilkan Omzet Makanan (terpisah dari ongkir), Pengeluaran Disetujui, Laba Bersih, dan Piutang. Tap 'Ekspor Excel' untuk unduh rekap."
                    .to_string(),
            ),
            Role::Kasir => Some(
                "Laporan omzet dan laba bersih hanya bisa diakses oleh akun Admin (Owner). Sebagai Kasir, kamu bisa fokus di Rekap Masak (tab Hari Ini), antrean Pesanan, Tiket Belanja, dan Stok Ready."
                    .to_string(),
            ),
        };
    }

    None
}

#[derive(Deserialize)]
struct MenuSqlRow {
    id: i64,
    category_id: i64,
    name: String,
}

#[derive(Deserialize)]
struct VariantSqlRow {
    id: i64,
    menu_id: i64,
    label: String,
    price: i64,
}

#[derive(Deserialize)]
struct AddonSqlRow {
    id: i64,
    name: String,
    price: i64,
    requires_note: i64,
}

async fn load_catalog_refs(db: &D1Database) -> Result<(Vec<CatalogMenuRef>, Vec<CatalogAddonRef>)> {
    let menus_raw = db
        .prepare("SELECT id, category_id, name FROM menus WHERE is_active = 1 ORDER BY sort_order ASC, id ASC")
        .all()
        .await?
        .results::<MenuSqlRow>()?;

    let vars_raw = db
        .prepare("SELECT id, menu_id, label, price FROM menu_variants WHERE is_active = 1 ORDER BY sort_order ASC, id ASC")
        .all()
        .await?
        .results::<VariantSqlRow>()?;

    let mut by_menu: HashMap<i64, Vec<CatalogVariantRef>> = HashMap::new();
    for v in vars_raw {
        by_menu.entry(v.menu_id).or_default().push(CatalogVariantRef {
            id: v.id,
            label: v.label,
            price: v.price,
        });
    }

    let menus = menus_raw
        .into_iter()
        .map(|m| CatalogMenuRef {
            id: m.id,
            name: m.name,
            category_id: m.category_id,
            variants: by_menu.remove(&m.id).unwrap_or_default(),
        })
        .collect();

    let addons_raw = db
        .prepare("SELECT id, name, price, requires_note FROM addons WHERE is_active = 1 ORDER BY sort_order ASC, id ASC")
        .all()
        .await?
        .results::<AddonSqlRow>()?;
    let addons = addons_raw
        .into_iter()
        .map(|a| CatalogAddonRef {
            id: a.id,
            name: a.name,
            price: a.price,
            requires_note: a.requires_note != 0,
        })
        .collect();

    Ok((menus, addons))
}

async fn call_gemini_json(
    api_key: &str,
    parts: Vec<serde_json::Value>,
    json_mode: bool,
) -> std::result::Result<String, String> {
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}"
    );
    let mut gen_cfg = serde_json::json!({ "temperature": 0.1 });
    if json_mode {
        gen_cfg["responseMimeType"] = serde_json::json!("application/json");
    }
    let payload = serde_json::json!({
        "contents": [{ "role": "user", "parts": parts }],
        "generationConfig": gen_cfg
    });

    let headers = Headers::new();
    let _ = headers.set("Content-Type", "application/json");
    let mut init = RequestInit::new();
    init.with_method(Method::Post)
        .with_headers(headers)
        .with_body(Some(payload.to_string().into()));

    let req = Request::new_with_init(&url, &init).map_err(|e| format!("Req error: {e}"))?;
    let mut resp = Fetch::Request(req)
        .send()
        .await
        .map_err(|e| format!("Network error: {e}"))?;

    let status = resp.status_code();
    if status == 429 {
        return Err("Kuota gratis AI sedang penuh (429)".to_string());
    }
    if !(200..300).contains(&status) {
        return Err(format!("Layanan AI sementara gangguan (HTTP {status})"));
    }

    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|_| "Respons AI tidak valid".to_string())?;
    let text = body["candidates"][0]["content"]["parts"][0]["text"]
        .as_str()
        .ok_or_else(|| "Respons AI kosong".to_string())?;
    Ok(text.to_string())
}

#[derive(Deserialize)]
struct ScanOrderPayload {
    image_base64: Option<String>,
    image_mime: Option<String>,
    chat_text: Option<String>,
}

pub async fn handle_scan_order(mut req: Request, db: &D1Database, env: &Env) -> Result<Response> {
    if let Err(resp) = require_access(&req, db, AccessLevel::Staff).await {
        return Ok(resp);
    }
    let body: ScanOrderPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format permintaan scan tidak valid"),
    };
    if body.image_base64.as_deref().unwrap_or("").trim().is_empty()
        && body.chat_text.as_deref().unwrap_or("").trim().is_empty()
    {
        return json_error(400, "Masukkan screenshot chat atau teks chat WA terlebih dahulu");
    }

    let (menus, addons) = load_catalog_refs(db).await?;
    let api_key = env.secret("GEMINI_API_KEY").ok().map(|s| s.to_string());

    let Some(key) = api_key.filter(|k| !k.trim().is_empty()) else {
        let fb = build_scan_fallback(
            body.chat_text.as_deref(),
            &menus,
            &addons,
            "GEMINI_API_KEY belum dipasang, menggunakan parser lokal",
        );
        return Response::from_json(&fb);
    };

    let catalog_json = serde_json::json!({ "menus": menus, "addons": addons });
    let prompt = format!(
        "Kamu adalah asisten kasir UMKM dimsum 'ichip'. Ekstrak pesanan pelanggan dari chat/screenshot berikut ke JSON persis dengan format:\n\
        {{\"customer_name\":\"\",\"customer_wa\":\"\",\"order_type\":\"ready|po\",\"delivery_type\":\"pickup|delivery\",\"delivery_address\":\"\",\"notes\":\"\",\"items\":[{{\"menu_id\":1,\"menu_name\":\"Mentai\",\"variant_id\":1,\"variant_label\":\"Isi 6\",\"qty\":1,\"sauce_choice\":\"Chili Oil\",\"addons\":[{{\"addon_id\":1,\"name\":\"Extra Saos\",\"qty\":1,\"note\":\"\"}}]}}]}}\n\
        Gunakan HANYA menu_id, variant_id, dan addon_id dari katalog resmi ini:\n{catalog_json}\n\
        Jika ada ucapan untuk Huruf Keju, tulis di field note pada addon tersebut. Jika informasi tidak ada, isi string kosong."
    );

    let mut parts = vec![serde_json::json!({ "text": prompt })];
    if let Some(ref txt) = body.chat_text {
        if !txt.trim().is_empty() {
            parts.push(serde_json::json!({ "text": format!("Teks chat pelanggan:\n{}", txt.trim()) }));
        }
    }
    if let Some(ref img) = body.image_base64 {
        let clean_b64 = img
            .split_once(',')
            .map(|(_, b)| b)
            .unwrap_or(img.as_str())
            .trim();
        if !clean_b64.is_empty() {
            let mime = body.image_mime.as_deref().unwrap_or("image/webp");
            parts.push(serde_json::json!({
                "inline_data": { "mime_type": mime, "data": clean_b64 }
            }));
        }
    }

    match call_gemini_json(&key, parts, true).await {
        Ok(raw_json) => match serde_json::from_str::<ParsedDraftOrder>(&raw_json) {
            Ok(draft) => Response::from_json(&ScanOrderResponse {
                used_fallback: false,
                notice: None,
                draft,
            }),
            Err(_) => {
                let fb = build_scan_fallback(
                    body.chat_text.as_deref(),
                    &menus,
                    &addons,
                    "Hasil AI tidak bisa dibaca otomatis",
                );
                Response::from_json(&fb)
            }
        },
        Err(err_reason) => {
            let fb = build_scan_fallback(body.chat_text.as_deref(), &menus, &addons, &err_reason);
            Response::from_json(&fb)
        }
    }
}

#[derive(Deserialize)]
struct HelpPayload {
    question: String,
}

pub async fn handle_ai_help(mut req: Request, db: &D1Database, env: &Env) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::Staff).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: HelpPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Pertanyaan tidak valid"),
    };
    let question = body.question.trim();
    if question.is_empty() {
        return json_error(400, "Ketik pertanyaan terlebih dahulu");
    }

    if let Some(faq_ans) = match_instant_faq(question, actor.role) {
        return Response::from_json(&serde_json::json!({
            "source": "faq",
            "answer": faq_ans
        }));
    }

    let api_key = env.secret("GEMINI_API_KEY").ok().map(|s| s.to_string());
    let Some(key) = api_key.filter(|k| !k.trim().is_empty()) else {
        return Response::from_json(&serde_json::json!({
            "source": "faq",
            "answer": "Kamu bisa gunakan tombol pertanyaan cepat di atas, atau coba tanyakan tentang: Scan SS WA, Buka PO, Stok Ready, Kirim WA, Tiket Pengeluaran, atau Laporan."
        }));
    };

    let role_guide = match actor.role {
        Role::Admin => "Pengguna adalah ADMIN (Owner). Punya 4 tab bawah: Hari Ini (Scan Chat WA, Rekap Masak, Omzet, Piutang, Best Seller), Pesanan (antrean, edit order, bayar, kirim WA, status Baru->Disiapkan->Selesai), Uang (setujui/tolak tiket belanja kasir, catat belanja, laporan laba bersih, ekspor Excel), Kelola (tambah/edit menu & add-on, buka/tutup Batch PO, saklar Ready Hari Ini, kelola akun kasir, info toko).",
        Role::Kasir => "Pengguna adalah KASIR. Punya 4 tab bawah: Hari Ini (Scan Chat WA, input manual, Rekap Masak), Pesanan (ubah status Baru->Disiapkan->Selesai, edit order, catat bayar, kirim WA, batalkan order), Tiket (ajukan tiket belanja harian + foto struk menunggu persetujuan Admin), Stok (saklar stok Ready per menu & buka/tutup Ready Hari Ini). Kasir TIDAK punya akses ke laporan laba, pengaturan menu master, atau approval tiket.",
    };
    let prompt = format!(
        "Kamu adalah pemandu aplikasi kasir dimsum 'ichip' yang ramah, singkat, dan langkah-per-langkah dalam Bahasa Indonesia santai.\n\
        Konteks peran: {role_guide}\n\
        Jawab maksimal 4 langkah pendek dan jangan mengarang fitur yang tidak ada.\n\
        Pertanyaan pengguna: {question}"
    );

    match call_gemini_json(&key, vec![serde_json::json!({ "text": prompt })], false).await {
        Ok(answer) => Response::from_json(&serde_json::json!({
            "source": "ai",
            "answer": answer.trim()
        })),
        Err(_) => Response::from_json(&serde_json::json!({
            "source": "faq",
            "answer": "Asisten AI sedang sibuk sebentar. Coba tap salah satu tombol pertanyaan cepat di atas (Scan SS WA, Stok Ready, Kirim WA, atau Tiket Belanja)."
        })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_catalog() -> (Vec<CatalogMenuRef>, Vec<CatalogAddonRef>) {
        (
            vec![CatalogMenuRef {
                id: 1,
                name: "Mentai".to_string(),
                category_id: 1,
                variants: vec![CatalogVariantRef {
                    id: 1,
                    label: "Isi 6".to_string(),
                    price: 25000,
                }],
            }],
            vec![],
        )
    }

    #[test]
    fn test_scan_order_fallback_on_gemini_429_with_text() {
        let (menus, addons) = sample_catalog();
        let res = build_scan_fallback(
            Some("pesan mentai isi 6 2 chili oil an sari"),
            &menus,
            &addons,
            "Kuota AI sedang penuh (429)",
        );
        assert!(res.used_fallback);
        assert!(res.notice.is_some());
        assert_eq!(res.draft.customer_name, "Sari");
        assert_eq!(res.draft.items.len(), 1);
        assert_eq!(res.draft.items[0].qty, 2);
    }

    #[test]
    fn test_scan_order_fallback_on_gemini_error_with_image_only() {
        let (menus, addons) = sample_catalog();
        let res = build_scan_fallback(None, &menus, &addons, "AI sedang tidak tersedia");
        assert!(res.used_fallback);
        assert!(res.notice.is_some());
        assert!(res.draft.items.is_empty());
    }

    #[test]
    fn test_help_instant_faq_matches_without_ai_call() {
        let scan_ans = match_instant_faq("gimana cara scan ss wa?", Role::Admin).unwrap();
        assert!(scan_ans.to_lowercase().contains("scan"));

        let kasir_laba = match_instant_faq("cara lihat laporan laba bersih", Role::Kasir).unwrap();
        assert!(kasir_laba.to_lowercase().contains("admin"));

        let admin_laba = match_instant_faq("cara lihat laporan laba bersih", Role::Admin).unwrap();
        assert!(admin_laba.to_lowercase().contains("uang"));
    }
}
