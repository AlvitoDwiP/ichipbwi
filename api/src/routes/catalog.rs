use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use worker::wasm_bindgen::JsValue;
use worker::*;

use crate::auth::rbac::AccessLevel;
use crate::domain::codes::calc_best_seller_score;
use crate::routes::auth::{json_error, log_activity, require_access};

pub fn validate_menu_availability(
    order_type: &str,
    ready_open: bool,
    batch_open: bool,
    is_ready_available: bool,
    is_po_available: bool,
) -> Result<(), &'static str> {
    match order_type {
        "ready" => {
            if !ready_open {
                return Err("Sesi Ready Hari Ini sedang tutup");
            }
            if !is_ready_available {
                return Err("Menu sedang habis untuk Ready Hari Ini (bisa dipesan lewat Batch PO)");
            }
            Ok(())
        }
        "po" => {
            if !batch_open {
                return Err("Batch PO tidak tersedia atau sudah ditutup");
            }
            if !is_po_available {
                return Err("Menu tidak tersedia untuk pemesanan PO");
            }
            Ok(())
        }
        _ => Err("Jenis pesanan harus ready atau po"),
    }
}

#[derive(Deserialize)]
struct SettingRow {
    key: String,
    value_json: String,
}

#[derive(Serialize, Deserialize)]
pub struct CategoryRow {
    pub id: i64,
    pub name: String,
    pub sort_order: i64,
    pub is_active: i64,
}

#[derive(Serialize, Deserialize)]
pub struct MenuRow {
    pub id: i64,
    pub category_id: i64,
    pub name: String,
    pub description: String,
    pub image_data: String,
    pub has_sauce_option: i64,
    pub sauce_options_json: String,
    pub is_ready_available: i64,
    pub is_po_available: i64,
    pub is_active: i64,
    pub sort_order: i64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct VariantRow {
    pub id: i64,
    pub menu_id: i64,
    pub label: String,
    pub price: i64,
    pub is_active: i64,
    pub sort_order: i64,
}

#[derive(Serialize, Deserialize)]
pub struct AddonRow {
    pub id: i64,
    pub name: String,
    pub price: i64,
    pub requires_note: i64,
    pub applicable_category_ids_json: Option<String>,
    pub is_active: i64,
    pub sort_order: i64,
}

#[derive(Serialize, Deserialize)]
pub struct BatchRow {
    pub id: i64,
    pub name: String,
    pub batch_date: String,
    pub status: String,
    pub notes: String,
    pub created_at: String,
}

#[derive(Deserialize)]
struct MenuSalesRow {
    menu_id: i64,
    total_qty: i64,
}

#[derive(Deserialize)]
struct MenuRatingRow {
    menu_id: i64,
    avg_stars: f64,
    rating_count: i64,
}

#[derive(Serialize)]
struct MenuCatalogDto {
    id: i64,
    category_id: i64,
    name: String,
    description: String,
    image_data: String,
    has_sauce_option: bool,
    sauce_options: Vec<String>,
    is_ready_available: bool,
    is_po_available: bool,
    is_active: bool,
    sort_order: i64,
    variants: Vec<VariantRow>,
    avg_rating: Option<f64>,
    rating_count: i64,
    total_qty: i64,
    best_seller_score: f64,
    is_best_seller: bool,
}

#[derive(Serialize)]
struct AddonCatalogDto {
    id: i64,
    name: String,
    price: i64,
    requires_note: bool,
    applicable_category_ids: Option<Vec<i64>>,
    is_active: bool,
    sort_order: i64,
}

pub async fn load_ready_open(db: &D1Database) -> Result<bool> {
    let row: Option<SettingRow> = db
        .prepare("SELECT key, value_json FROM store_settings WHERE key = 'ready_open' LIMIT 1")
        .first(None)
        .await?;
    Ok(row
        .and_then(|r| serde_json::from_str::<bool>(&r.value_json).ok())
        .unwrap_or(true))
}

async fn build_catalog_payload(db: &D1Database, include_inactive: bool) -> Result<serde_json::Value> {
    let settings_rows = db
        .prepare("SELECT key, value_json FROM store_settings")
        .all()
        .await?
        .results::<SettingRow>()?;

    let mut store_profile = serde_json::json!({
        "store_name": "ichip",
        "tagline": "definitely delicious",
        "wa_number": "6281808123414",
        "ig_handle": "@ichipbwi",
        "address": "Kesilir (Belakang Telkom Pesanggaran)",
        "bank_info": ""
    });
    let mut ready_open = true;
    for s in settings_rows {
        if s.key == "store_profile" {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s.value_json) {
                store_profile = v;
            }
        } else if s.key == "ready_open" {
            if let Ok(v) = serde_json::from_str::<bool>(&s.value_json) {
                ready_open = v;
            }
        }
    }

    let cat_sql = if include_inactive {
        "SELECT id, name, sort_order, is_active FROM categories ORDER BY sort_order ASC, id ASC"
    } else {
        "SELECT id, name, sort_order, is_active FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
    };
    let categories = db.prepare(cat_sql).all().await?.results::<CategoryRow>()?;

    let menu_sql = if include_inactive {
        "SELECT id, category_id, name, description, image_data, has_sauce_option, sauce_options_json, is_ready_available, is_po_available, is_active, sort_order FROM menus ORDER BY sort_order ASC, id ASC"
    } else {
        "SELECT id, category_id, name, description, image_data, has_sauce_option, sauce_options_json, is_ready_available, is_po_available, is_active, sort_order FROM menus WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
    };
    let menus_raw = db.prepare(menu_sql).all().await?.results::<MenuRow>()?;

    let var_sql = if include_inactive {
        "SELECT id, menu_id, label, price, is_active, sort_order FROM menu_variants ORDER BY sort_order ASC, id ASC"
    } else {
        "SELECT id, menu_id, label, price, is_active, sort_order FROM menu_variants WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
    };
    let variants_raw = db.prepare(var_sql).all().await?.results::<VariantRow>()?;
    let mut variants_by_menu: HashMap<i64, Vec<VariantRow>> = HashMap::new();
    for v in variants_raw {
        variants_by_menu.entry(v.menu_id).or_default().push(v);
    }

    let sales_rows = db
        .prepare(
            "SELECT oi.menu_id AS menu_id, COALESCE(SUM(oi.qty), 0) AS total_qty
             FROM order_items oi
             JOIN orders o ON o.id = oi.order_id
             WHERE o.status != 'dibatalkan' AND oi.menu_id IS NOT NULL
             GROUP BY oi.menu_id",
        )
        .all()
        .await?
        .results::<MenuSalesRow>()?;
    let sales_map: HashMap<i64, i64> = sales_rows
        .into_iter()
        .map(|r| (r.menu_id, r.total_qty))
        .collect();

    let rating_rows = db
        .prepare(
            "SELECT menu_id, AVG(stars * 1.0) AS avg_stars, COUNT(*) AS rating_count
             FROM ratings GROUP BY menu_id",
        )
        .all()
        .await?
        .results::<MenuRatingRow>()?;
    let rating_map: HashMap<i64, (f64, i64)> = rating_rows
        .into_iter()
        .map(|r| (r.menu_id, (r.avg_stars, r.rating_count)))
        .collect();

    let mut menus: Vec<MenuCatalogDto> = menus_raw
        .into_iter()
        .map(|m| {
            let sauce_options =
                serde_json::from_str::<Vec<String>>(&m.sauce_options_json).unwrap_or_default();
            let total_qty = *sales_map.get(&m.id).unwrap_or(&0);
            let (avg_rating, rating_count) = match rating_map.get(&m.id) {
                Some(&(avg, cnt)) => (Some((avg * 10.0).round() / 10.0), cnt),
                None => (None, 0),
            };
            let best_seller_score = calc_best_seller_score(avg_rating, total_qty);
            let variants = variants_by_menu.remove(&m.id).unwrap_or_default();
            MenuCatalogDto {
                id: m.id,
                category_id: m.category_id,
                name: m.name,
                description: m.description,
                image_data: m.image_data,
                has_sauce_option: m.has_sauce_option != 0,
                sauce_options,
                is_ready_available: m.is_ready_available != 0,
                is_po_available: m.is_po_available != 0,
                is_active: m.is_active != 0,
                sort_order: m.sort_order,
                variants,
                avg_rating,
                rating_count,
                total_qty,
                best_seller_score,
                is_best_seller: false,
            }
        })
        .collect();

    // Mark top 3 active menus with total_qty > 0 as Best Seller.
    let mut ranked: Vec<(usize, f64)> = menus
        .iter()
        .enumerate()
        .filter(|(_, m)| m.is_active && m.total_qty > 0)
        .map(|(i, m)| (i, m.best_seller_score))
        .collect();
    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    for (idx, _) in ranked.into_iter().take(3) {
        menus[idx].is_best_seller = true;
    }

    let addon_sql = if include_inactive {
        "SELECT id, name, price, requires_note, applicable_category_ids_json, is_active, sort_order FROM addons ORDER BY sort_order ASC, id ASC"
    } else {
        "SELECT id, name, price, requires_note, applicable_category_ids_json, is_active, sort_order FROM addons WHERE is_active = 1 ORDER BY sort_order ASC, id ASC"
    };
    let addons_raw = db.prepare(addon_sql).all().await?.results::<AddonRow>()?;
    let addons: Vec<AddonCatalogDto> = addons_raw
        .into_iter()
        .map(|a| AddonCatalogDto {
            id: a.id,
            name: a.name,
            price: a.price,
            requires_note: a.requires_note != 0,
            applicable_category_ids: a
                .applicable_category_ids_json
                .and_then(|s| serde_json::from_str::<Vec<i64>>(&s).ok()),
            is_active: a.is_active != 0,
            sort_order: a.sort_order,
        })
        .collect();

    let batch_sql = if include_inactive {
        "SELECT id, name, batch_date, status, notes, created_at FROM batches ORDER BY batch_date DESC, id DESC"
    } else {
        "SELECT id, name, batch_date, status, notes, created_at FROM batches WHERE status = 'open' ORDER BY batch_date ASC, id ASC"
    };
    let batches = db.prepare(batch_sql).all().await?.results::<BatchRow>()?;

    Ok(serde_json::json!({
        "store": store_profile,
        "ready_open": ready_open,
        "open_batches": batches,
        "categories": categories,
        "menus": menus,
        "addons": addons
    }))
}

pub async fn handle_public_catalog(db: &D1Database) -> Result<Response> {
    let payload = build_catalog_payload(db, false).await?;
    Response::from_json(&payload)
}

pub async fn handle_admin_catalog(req: Request, db: &D1Database) -> Result<Response> {
    if let Err(resp) = require_access(&req, db, AccessLevel::Staff).await {
        return Ok(resp);
    }
    let payload = build_catalog_payload(db, true).await?;
    Response::from_json(&payload)
}

#[derive(Deserialize)]
struct ToggleBoolPayload {
    value: bool,
}

pub async fn handle_toggle_menu_ready(
    mut req: Request,
    db: &D1Database,
    menu_id: i64,
) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::Staff).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: ToggleBoolPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format data tidak valid"),
    };
    let val = if body.value { 1.0 } else { 0.0 };
    db.prepare("UPDATE menus SET is_ready_available = ?1 WHERE id = ?2")
        .bind(&[val.into(), (menu_id as f64).into()])?
        .run()
        .await?;
    log_activity(
        db,
        &actor,
        "toggle_menu_ready",
        "menu",
        &menu_id.to_string(),
        serde_json::json!({ "is_ready_available": body.value }),
    )
    .await;
    Response::from_json(&serde_json::json!({ "ok": true, "is_ready_available": body.value }))
}

pub async fn handle_toggle_ready_open(mut req: Request, db: &D1Database) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::Staff).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: ToggleBoolPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format data tidak valid"),
    };
    let val_json = if body.value { "true" } else { "false" };
    db.prepare(
        "INSERT INTO store_settings (key, value_json) VALUES ('ready_open', ?1)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
    )
    .bind(&[val_json.into()])?
    .run()
    .await?;
    log_activity(
        db,
        &actor,
        "toggle_ready_open",
        "store_settings",
        "ready_open",
        serde_json::json!({ "ready_open": body.value }),
    )
    .await;
    Response::from_json(&serde_json::json!({ "ok": true, "ready_open": body.value }))
}

#[derive(Deserialize)]
struct CategoryPayload {
    name: String,
    sort_order: Option<i64>,
}

pub async fn handle_create_category(mut req: Request, db: &D1Database) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: CategoryPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format kategori tidak valid"),
    };
    let name = body.name.trim();
    if name.is_empty() {
        return json_error(400, "Nama kategori wajib diisi");
    }
    let sort_order = body.sort_order.unwrap_or(0);
    let res = db
        .prepare("INSERT INTO categories (name, sort_order, is_active) VALUES (?1, ?2, 1)")
        .bind(&[name.into(), (sort_order as f64).into()])?
        .run()
        .await;
    if res.is_err() {
        return json_error(409, "Kategori sudah ada");
    }
    log_activity(
        db,
        &actor,
        "create_category",
        "category",
        name,
        serde_json::json!({ "name": name }),
    )
    .await;
    Ok(Response::from_json(&serde_json::json!({ "ok": true }))?.with_status(201))
}

#[derive(Deserialize)]
struct VariantInput {
    id: Option<i64>,
    label: String,
    price: i64,
    is_active: Option<bool>,
    sort_order: Option<i64>,
}

#[derive(Deserialize)]
struct MenuUpsertPayload {
    category_id: i64,
    name: String,
    description: Option<String>,
    image_data: Option<String>,
    has_sauce_option: Option<bool>,
    sauce_options: Option<Vec<String>>,
    is_ready_available: Option<bool>,
    is_po_available: Option<bool>,
    is_active: Option<bool>,
    sort_order: Option<i64>,
    variants: Vec<VariantInput>,
}

#[derive(Deserialize)]
struct IdRow {
    id: i64,
}

pub async fn handle_create_menu(mut req: Request, db: &D1Database) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: MenuUpsertPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format menu tidak valid"),
    };
    let name = body.name.trim();
    if name.is_empty() || body.variants.is_empty() {
        return json_error(400, "Nama menu dan minimal 1 varian harga wajib diisi");
    }
    if body.variants.iter().any(|v| v.label.trim().is_empty() || v.price < 0) {
        return json_error(400, "Label varian wajib diisi dan harga tidak boleh negatif");
    }
    let sauces_json = serde_json::to_string(
        &body
            .sauce_options
            .unwrap_or_else(|| vec!["Chili Oil".to_string(), "Hot Lava".to_string()]),
    )
    .unwrap_or_else(|_| "[]".to_string());
    let has_sauce = if body.has_sauce_option.unwrap_or(true) { 1.0 } else { 0.0 };
    let ready_av = if body.is_ready_available.unwrap_or(true) { 1.0 } else { 0.0 };
    let po_av = if body.is_po_available.unwrap_or(true) { 1.0 } else { 0.0 };
    let sort_order = body.sort_order.unwrap_or(0) as f64;

    let inserted: Option<IdRow> = db
        .prepare(
            "INSERT INTO menus (category_id, name, description, image_data, has_sauce_option, sauce_options_json, is_ready_available, is_po_available, is_active, sort_order)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9)
             RETURNING id",
        )
        .bind(&[
            (body.category_id as f64).into(),
            name.into(),
            body.description.unwrap_or_default().into(),
            body.image_data.unwrap_or_default().into(),
            has_sauce.into(),
            sauces_json.into(),
            ready_av.into(),
            po_av.into(),
            sort_order.into(),
        ])?
        .first(None)
        .await?;
    let Some(row) = inserted else {
        return json_error(500, "Gagal menyimpan menu");
    };

    for (idx, v) in body.variants.iter().enumerate() {
        let v_sort = v.sort_order.unwrap_or(idx as i64) as f64;
        db.prepare(
            "INSERT INTO menu_variants (menu_id, label, price, is_active, sort_order)
             VALUES (?1, ?2, ?3, 1, ?4)",
        )
        .bind(&[
            (row.id as f64).into(),
            v.label.trim().into(),
            (v.price as f64).into(),
            v_sort.into(),
        ])?
        .run()
        .await?;
    }

    log_activity(
        db,
        &actor,
        "create_menu",
        "menu",
        &row.id.to_string(),
        serde_json::json!({ "name": name }),
    )
    .await;
    Ok(Response::from_json(&serde_json::json!({ "ok": true, "id": row.id }))?.with_status(201))
}

pub async fn handle_update_menu(
    mut req: Request,
    db: &D1Database,
    menu_id: i64,
) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: MenuUpsertPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format menu tidak valid"),
    };
    let name = body.name.trim();
    if name.is_empty() || body.variants.is_empty() {
        return json_error(400, "Nama menu dan minimal 1 varian harga wajib diisi");
    }
    let sauces_json = serde_json::to_string(&body.sauce_options.unwrap_or_default())
        .unwrap_or_else(|_| "[]".to_string());
    let has_sauce = if body.has_sauce_option.unwrap_or(true) { 1.0 } else { 0.0 };
    let ready_av = if body.is_ready_available.unwrap_or(true) { 1.0 } else { 0.0 };
    let po_av = if body.is_po_available.unwrap_or(true) { 1.0 } else { 0.0 };
    let is_active = if body.is_active.unwrap_or(true) { 1.0 } else { 0.0 };
    let sort_order = body.sort_order.unwrap_or(0) as f64;

    db.prepare(
        "UPDATE menus
         SET category_id = ?1, name = ?2, description = ?3, image_data = ?4,
             has_sauce_option = ?5, sauce_options_json = ?6,
             is_ready_available = ?7, is_po_available = ?8, is_active = ?9, sort_order = ?10
         WHERE id = ?11",
    )
    .bind(&[
        (body.category_id as f64).into(),
        name.into(),
        body.description.unwrap_or_default().into(),
        body.image_data.unwrap_or_default().into(),
        has_sauce.into(),
        sauces_json.into(),
        ready_av.into(),
        po_av.into(),
        is_active.into(),
        sort_order.into(),
        (menu_id as f64).into(),
    ])?
    .run()
    .await?;

    // Soft-deactivate old variants not present, upsert provided variants.
    db.prepare("UPDATE menu_variants SET is_active = 0 WHERE menu_id = ?1")
        .bind(&[(menu_id as f64).into()])?
        .run()
        .await?;

    for (idx, v) in body.variants.iter().enumerate() {
        let v_active = if v.is_active.unwrap_or(true) { 1.0 } else { 0.0 };
        let v_sort = v.sort_order.unwrap_or(idx as i64) as f64;
        if let Some(vid) = v.id {
            db.prepare(
                "UPDATE menu_variants SET label = ?1, price = ?2, is_active = ?3, sort_order = ?4
                 WHERE id = ?5 AND menu_id = ?6",
            )
            .bind(&[
                v.label.trim().into(),
                (v.price as f64).into(),
                v_active.into(),
                v_sort.into(),
                (vid as f64).into(),
                (menu_id as f64).into(),
            ])?
            .run()
            .await?;
        } else {
            db.prepare(
                "INSERT INTO menu_variants (menu_id, label, price, is_active, sort_order)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
            )
            .bind(&[
                (menu_id as f64).into(),
                v.label.trim().into(),
                (v.price as f64).into(),
                v_active.into(),
                v_sort.into(),
            ])?
            .run()
            .await?;
        }
    }

    log_activity(
        db,
        &actor,
        "update_menu",
        "menu",
        &menu_id.to_string(),
        serde_json::json!({ "name": name }),
    )
    .await;
    Response::from_json(&serde_json::json!({ "ok": true }))
}

pub async fn handle_delete_menu(req: Request, db: &D1Database, menu_id: i64) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    db.prepare("UPDATE menus SET is_active = 0 WHERE id = ?1")
        .bind(&[(menu_id as f64).into()])?
        .run()
        .await?;
    log_activity(
        db,
        &actor,
        "archive_menu",
        "menu",
        &menu_id.to_string(),
        serde_json::json!({}),
    )
    .await;
    Response::from_json(&serde_json::json!({ "ok": true }))
}

#[derive(Deserialize)]
struct AddonPayload {
    name: String,
    price: i64,
    requires_note: Option<bool>,
    applicable_category_ids: Option<Vec<i64>>,
    is_active: Option<bool>,
    sort_order: Option<i64>,
}

pub async fn handle_create_addon(mut req: Request, db: &D1Database) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: AddonPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format add-on tidak valid"),
    };
    let name = body.name.trim();
    if name.is_empty() || body.price < 0 {
        return json_error(400, "Nama add-on wajib diisi dan harga >= 0");
    }
    let req_note = if body.requires_note.unwrap_or(false) { 1.0 } else { 0.0 };
    let cats_json = body
        .applicable_category_ids
        .map(|v| serde_json::to_string(&v).unwrap_or_else(|_| "[]".to_string()));
    let sort_order = body.sort_order.unwrap_or(0) as f64;
    let res = db
        .prepare(
            "INSERT INTO addons (name, price, requires_note, applicable_category_ids_json, is_active, sort_order)
             VALUES (?1, ?2, ?3, ?4, 1, ?5)",
        )
        .bind(&[
            name.into(),
            (body.price as f64).into(),
            req_note.into(),
            match cats_json {
                Some(s) => s.into(),
                None => JsValue::NULL,
            },
            sort_order.into(),
        ])?
        .run()
        .await;
    if res.is_err() {
        return json_error(409, "Nama add-on sudah ada");
    }
    log_activity(
        db,
        &actor,
        "create_addon",
        "addon",
        name,
        serde_json::json!({ "price": body.price }),
    )
    .await;
    Ok(Response::from_json(&serde_json::json!({ "ok": true }))?.with_status(201))
}

pub async fn handle_update_addon(
    mut req: Request,
    db: &D1Database,
    addon_id: i64,
) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: AddonPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format add-on tidak valid"),
    };
    let name = body.name.trim();
    if name.is_empty() || body.price < 0 {
        return json_error(400, "Nama add-on wajib diisi dan harga >= 0");
    }
    let req_note = if body.requires_note.unwrap_or(false) { 1.0 } else { 0.0 };
    let is_active = if body.is_active.unwrap_or(true) { 1.0 } else { 0.0 };
    let cats_json = body
        .applicable_category_ids
        .map(|v| serde_json::to_string(&v).unwrap_or_else(|_| "[]".to_string()));
    let sort_order = body.sort_order.unwrap_or(0) as f64;

    db.prepare(
        "UPDATE addons
         SET name = ?1, price = ?2, requires_note = ?3, applicable_category_ids_json = ?4, is_active = ?5, sort_order = ?6
         WHERE id = ?7",
    )
    .bind(&[
        name.into(),
        (body.price as f64).into(),
        req_note.into(),
        match cats_json {
            Some(s) => s.into(),
            None => JsValue::NULL,
        },
        is_active.into(),
        sort_order.into(),
        (addon_id as f64).into(),
    ])?
    .run()
    .await?;
    log_activity(
        db,
        &actor,
        "update_addon",
        "addon",
        &addon_id.to_string(),
        serde_json::json!({ "name": name }),
    )
    .await;
    Response::from_json(&serde_json::json!({ "ok": true }))
}

#[derive(Deserialize)]
struct BatchPayload {
    name: String,
    batch_date: String,
    status: Option<String>,
    notes: Option<String>,
}

pub async fn handle_create_batch(mut req: Request, db: &D1Database) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: BatchPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format batch PO tidak valid"),
    };
    let name = body.name.trim();
    let batch_date = body.batch_date.trim();
    if name.is_empty() || batch_date.len() < 8 {
        return json_error(400, "Nama batch dan tanggal PO wajib diisi");
    }
    let inserted: Option<IdRow> = db
        .prepare(
            "INSERT INTO batches (name, batch_date, status, notes)
             VALUES (?1, ?2, 'open', ?3) RETURNING id",
        )
        .bind(&[name.into(), batch_date.into(), body.notes.unwrap_or_default().into()])?
        .first(None)
        .await?;
    let id = inserted.map(|r| r.id).unwrap_or(0);
    log_activity(
        db,
        &actor,
        "create_batch",
        "batch",
        &id.to_string(),
        serde_json::json!({ "name": name, "batch_date": batch_date }),
    )
    .await;
    Ok(Response::from_json(&serde_json::json!({ "ok": true, "id": id }))?.with_status(201))
}

pub async fn handle_update_batch(
    mut req: Request,
    db: &D1Database,
    batch_id: i64,
) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: BatchPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format batch PO tidak valid"),
    };
    let status = body.status.unwrap_or_else(|| "open".to_string());
    if status != "open" && status != "closed" {
        return json_error(400, "Status batch harus open atau closed");
    }
    db.prepare("UPDATE batches SET name = ?1, batch_date = ?2, status = ?3, notes = ?4 WHERE id = ?5")
        .bind(&[
            body.name.trim().into(),
            body.batch_date.trim().into(),
            status.clone().into(),
            body.notes.unwrap_or_default().into(),
            (batch_id as f64).into(),
        ])?
        .run()
        .await?;
    log_activity(
        db,
        &actor,
        "update_batch",
        "batch",
        &batch_id.to_string(),
        serde_json::json!({ "status": status }),
    )
    .await;
    Response::from_json(&serde_json::json!({ "ok": true }))
}

pub async fn handle_update_store_settings(mut req: Request, db: &D1Database) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: serde_json::Value = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format pengaturan toko tidak valid"),
    };
    db.prepare(
        "INSERT INTO store_settings (key, value_json) VALUES ('store_profile', ?1)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
    )
    .bind(&[body.to_string().into()])?
    .run()
    .await?;
    log_activity(
        db,
        &actor,
        "update_store_settings",
        "store_settings",
        "store_profile",
        serde_json::json!({ "updated": true }),
    )
    .await;
    Response::from_json(&serde_json::json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ready_unavailable_blocks_ready_but_allows_po() {
        assert!(validate_menu_availability("ready", true, false, false, true).is_err());
        assert!(validate_menu_availability("po", true, true, false, true).is_ok());
        assert!(validate_menu_availability("po", false, true, false, true).is_ok());
    }

    #[test]
    fn test_ready_closed_blocks_public_ready_order() {
        assert!(validate_menu_availability("ready", false, false, true, true).is_err());
        assert!(validate_menu_availability("po", false, false, true, true).is_err());
        assert!(validate_menu_availability("ready", true, false, true, true).is_ok());
    }
}
