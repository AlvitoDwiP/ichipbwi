use serde::{Deserialize, Serialize};
use worker::wasm_bindgen::JsValue;
use worker::*;

use crate::domain::codes::{format_order_code, mask_wa};
use crate::domain::pricing::{
    calc_item_subtotal, calc_order_totals, validate_addon_category, AddonSelection,
};
use crate::routes::auth::json_error;
use crate::routes::catalog::{load_ready_open, validate_menu_availability};

#[derive(Debug, Clone, Serialize)]
pub struct PublicTrackingItem {
    pub menu_id: Option<i64>,
    pub menu_name: String,
    pub variant_label: String,
    pub qty: i64,
    pub sauce_choice: String,
    pub addons: serde_json::Value,
    pub subtotal: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct PublicTrackingResponse {
    pub code: String,
    pub order_type: String,
    pub batch_name: Option<String>,
    pub status: String,
    pub payment_status: String,
    pub subtotal_amount: i64,
    pub delivery_fee: i64,
    pub total_amount: i64,
    pub paid_amount: i64,
    pub delivery_type: String,
    pub customer_name: String,
    pub customer_wa_masked: String,
    pub created_at: String,
    pub items: Vec<PublicTrackingItem>,
    pub can_rate: bool,
    pub rated_menu_ids: Vec<i64>,
}

pub fn validate_rating_guard(order_status: &str, stars: i64) -> Result<(), (u16, &'static str)> {
    if order_status != "selesai" {
        return Err((400, "Rating hanya bisa diberikan setelah pesanan selesai"));
    }
    if !(1..=5).contains(&stars) {
        return Err((400, "Rating bintang harus antara 1 sampai 5"));
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct OrderAddonInput {
    pub addon_id: i64,
    pub qty: i64,
    pub note: Option<String>,
}

#[derive(Deserialize)]
pub struct OrderItemInput {
    pub menu_id: i64,
    pub variant_id: i64,
    pub qty: i64,
    pub sauce_choice: Option<String>,
    pub addons: Option<Vec<OrderAddonInput>>,
}

pub struct PricedOrderItem {
    pub menu_id: i64,
    pub menu_name_snapshot: String,
    pub variant_label_snapshot: String,
    pub unit_price_snapshot: i64,
    pub qty: i64,
    pub sauce_choice: String,
    pub addons_json: String,
    pub subtotal: i64,
}

#[derive(Deserialize)]
struct MenuVariantLookup {
    menu_id: i64,
    category_id: i64,
    menu_name: String,
    is_ready_available: i64,
    is_po_available: i64,
    is_active: i64,
    variant_label: String,
    variant_price: i64,
    variant_active: i64,
}

#[derive(Deserialize)]
struct AddonLookup {
    name: String,
    price: i64,
    applicable_category_ids_json: Option<String>,
    is_active: i64,
}

#[derive(Deserialize)]
struct BatchStatusRow {
    status: String,
}

pub async fn price_and_validate_items(
    db: &D1Database,
    order_type: &str,
    batch_id: Option<i64>,
    items: &[OrderItemInput],
    enforce_public_availability: bool,
) -> std::result::Result<(Vec<PricedOrderItem>, i64), (u16, String)> {
    if items.is_empty() {
        return Err((400, "Minimal 1 item pesanan wajib dipilih".to_string()));
    }

    let ready_open = load_ready_open(db).await.unwrap_or(true);
    let batch_open = if order_type == "po" {
        let Some(bid) = batch_id else {
            return Err((400, "Batch PO wajib dipilih untuk pesanan PO".to_string()));
        };
        let row: Option<BatchStatusRow> = db
            .prepare("SELECT status FROM batches WHERE id = ?1 LIMIT 1")
            .bind(&[(bid as f64).into()])
            .map_err(|_| (500, "DB error".to_string()))?
            .first(None)
            .await
            .map_err(|_| (500, "DB error".to_string()))?;
        row.map(|r| r.status == "open").unwrap_or(false)
    } else {
        false
    };

    let mut priced = Vec::with_capacity(items.len());
    let mut sum_subtotal: i64 = 0;

    for item in items {
        let lookup: Option<MenuVariantLookup> = db
            .prepare(
                "SELECT m.id AS menu_id, m.category_id, m.name AS menu_name,
                        m.is_ready_available, m.is_po_available, m.is_active,
                        v.label AS variant_label, v.price AS variant_price, v.is_active AS variant_active
                 FROM menus m
                 JOIN menu_variants v ON v.menu_id = m.id
                 WHERE m.id = ?1 AND v.id = ?2 LIMIT 1",
            )
            .bind(&[(item.menu_id as f64).into(), (item.variant_id as f64).into()])
            .map_err(|_| (500, "DB error".to_string()))?
            .first(None)
            .await
            .map_err(|_| (500, "DB error".to_string()))?;

        let Some(mv) = lookup else {
            return Err((400, "Menu atau varian tidak ditemukan".to_string()));
        };
        if mv.is_active == 0 || mv.variant_active == 0 {
            return Err((400, format!("Menu {} sudah tidak aktif", mv.menu_name)));
        }
        if enforce_public_availability {
            if let Err(msg) = validate_menu_availability(
                order_type,
                ready_open,
                batch_open,
                mv.is_ready_available != 0,
                mv.is_po_available != 0,
            ) {
                return Err((400, format!("{}: {msg}", mv.menu_name)));
            }
        }

        let mut addon_selections = Vec::new();
        if let Some(ref addon_inputs) = item.addons {
            for ai in addon_inputs {
                let al: Option<AddonLookup> = db
                    .prepare(
                        "SELECT name, price, applicable_category_ids_json, is_active
                         FROM addons WHERE id = ?1 LIMIT 1",
                    )
                    .bind(&[(ai.addon_id as f64).into()])
                    .map_err(|_| (500, "DB error".to_string()))?
                    .first(None)
                    .await
                    .map_err(|_| (500, "DB error".to_string()))?;
                let Some(addon) = al else {
                    return Err((400, "Add-on tidak ditemukan".to_string()));
                };
                if addon.is_active == 0 {
                    return Err((400, format!("Add-on {} tidak aktif", addon.name)));
                }
                let allowed = addon
                    .applicable_category_ids_json
                    .and_then(|s| serde_json::from_str::<Vec<i64>>(&s).ok());
                if !validate_addon_category(allowed.as_deref(), mv.category_id) {
                    return Err((
                        400,
                        format!("Add-on {} tidak berlaku untuk menu {}", addon.name, mv.menu_name),
                    ));
                }
                addon_selections.push(AddonSelection {
                    name: addon.name,
                    price: addon.price,
                    qty: ai.qty,
                    note: ai.note.clone().unwrap_or_default().trim().to_string(),
                });
            }
        }

        let subtotal = calc_item_subtotal(mv.variant_price, item.qty, &addon_selections)
            .map_err(|_| (400, "Jumlah item atau harga tidak valid".to_string()))?;
        sum_subtotal = sum_subtotal.saturating_add(subtotal);

        priced.push(PricedOrderItem {
            menu_id: mv.menu_id,
            menu_name_snapshot: mv.menu_name,
            variant_label_snapshot: mv.variant_label,
            unit_price_snapshot: mv.variant_price,
            qty: item.qty,
            sauce_choice: item.sauce_choice.clone().unwrap_or_default().trim().to_string(),
            addons_json: serde_json::to_string(&addon_selections).unwrap_or_else(|_| "[]".to_string()),
            subtotal,
        });
    }

    Ok((priced, sum_subtotal))
}

#[derive(Deserialize)]
struct SeqRow {
    last_seq: i64,
}

#[derive(Deserialize)]
struct DateKeyRow {
    date_key: String,
}

pub async fn generate_next_order_code(db: &D1Database) -> Result<String> {
    let dk_row: Option<DateKeyRow> = db
        .prepare("SELECT substr(strftime('%Y%m%d', 'now', '+7 hours'), 3) AS date_key")
        .first(None)
        .await?;
    let date_key = dk_row.map(|r| r.date_key).unwrap_or_else(|| "270101".to_string());

    let seq_row: Option<SeqRow> = db
        .prepare(
            "INSERT INTO order_counters (date_key, last_seq) VALUES (?1, 1)
             ON CONFLICT(date_key) DO UPDATE SET last_seq = last_seq + 1
             RETURNING last_seq",
        )
        .bind(&[date_key.clone().into()])?
        .first(None)
        .await?;
    let seq = seq_row.map(|r| r.last_seq).unwrap_or(1);

    let mut rand_bytes = [0u8; 2];
    let _ = getrandom::getrandom(&mut rand_bytes);
    let rand4 = hex::encode(rand_bytes);
    Ok(format_order_code(&date_key, seq, &rand4))
}

#[derive(Deserialize)]
struct PublicOrderPayload {
    order_type: String,
    batch_id: Option<i64>,
    customer_name: String,
    customer_wa: String,
    delivery_type: String,
    delivery_address: Option<String>,
    notes: Option<String>,
    items: Vec<OrderItemInput>,
}

#[derive(Deserialize)]
struct IdRow {
    id: i64,
}

pub async fn handle_create_public_order(mut req: Request, db: &D1Database) -> Result<Response> {
    let body: PublicOrderPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format pesanan tidak valid"),
    };
    let name = body.customer_name.trim();
    let wa = body.customer_wa.trim();
    if name.is_empty() || wa.len() < 8 {
        return json_error(400, "Nama dan nomor WhatsApp wajib diisi");
    }
    if body.delivery_type != "pickup" && body.delivery_type != "delivery" {
        return json_error(400, "Metode ambil/antar tidak valid");
    }
    let addr = body.delivery_address.unwrap_or_default().trim().to_string();
    if body.delivery_type == "delivery" && addr.is_empty() {
        return json_error(400, "Alamat pengantaran wajib diisi");
    }

    let (priced_items, subtotal) =
        match price_and_validate_items(db, &body.order_type, body.batch_id, &body.items, true).await {
            Ok(v) => v,
            Err((status, msg)) => return json_error(status, &msg),
        };
    let totals = match calc_order_totals(subtotal, 0, 0) {
        Ok(t) => t,
        Err(_) => return json_error(400, "Gagal menghitung total"),
    };

    let code = generate_next_order_code(db).await?;
    let batch_val = match body.batch_id {
        Some(bid) if body.order_type == "po" => (bid as f64).into(),
        _ => JsValue::NULL,
    };

    let inserted: Option<IdRow> = db
        .prepare(
            "INSERT INTO orders (
                code, source, order_type, batch_id, customer_name, customer_wa,
                delivery_type, delivery_address, delivery_fee, notes, status,
                subtotal_amount, total_amount, paid_amount, payment_status
             ) VALUES (?1, 'public', ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, 'baru', ?9, ?10, 0, 'unpaid')
             RETURNING id",
        )
        .bind(&[
            code.clone().into(),
            body.order_type.into(),
            batch_val,
            name.into(),
            wa.into(),
            body.delivery_type.into(),
            addr.into(),
            body.notes.unwrap_or_default().trim().into(),
            (totals.subtotal_amount as f64).into(),
            (totals.total_amount as f64).into(),
        ])?
        .first(None)
        .await?;

    let Some(order_row) = inserted else {
        return json_error(500, "Gagal menyimpan pesanan");
    };

    for item in priced_items {
        db.prepare(
            "INSERT INTO order_items (
                order_id, menu_id, menu_name_snapshot, variant_label_snapshot,
                unit_price_snapshot, qty, sauce_choice, addons_json, subtotal
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        )
        .bind(&[
            (order_row.id as f64).into(),
            (item.menu_id as f64).into(),
            item.menu_name_snapshot.into(),
            item.variant_label_snapshot.into(),
            (item.unit_price_snapshot as f64).into(),
            (item.qty as f64).into(),
            item.sauce_choice.into(),
            item.addons_json.into(),
            (item.subtotal as f64).into(),
        ])?
        .run()
        .await?;
    }

    Ok(Response::from_json(&serde_json::json!({
        "ok": true,
        "code": code,
        "total_amount": totals.total_amount,
        "tracking_url": format!("/pantau?code={code}")
    }))?
    .with_status(201))
}

#[derive(Deserialize)]
struct TrackingOrderRow {
    id: i64,
    code: String,
    order_type: String,
    batch_name: Option<String>,
    status: String,
    payment_status: String,
    subtotal_amount: i64,
    delivery_fee: i64,
    total_amount: i64,
    paid_amount: i64,
    delivery_type: String,
    customer_name: String,
    customer_wa: String,
    created_at: String,
}

#[derive(Deserialize)]
struct TrackingItemRow {
    menu_id: Option<i64>,
    menu_name_snapshot: String,
    variant_label_snapshot: String,
    qty: i64,
    sauce_choice: String,
    addons_json: String,
    subtotal: i64,
}

#[derive(Deserialize)]
struct RatedMenuRow {
    menu_id: i64,
}

pub async fn handle_public_tracking(db: &D1Database, code: &str) -> Result<Response> {
    let clean_code = code.trim().to_uppercase();
    let order_opt: Option<TrackingOrderRow> = db
        .prepare(
            "SELECT o.id, o.code, o.order_type, b.name AS batch_name, o.status, o.payment_status,
                    o.subtotal_amount, o.delivery_fee, o.total_amount, o.paid_amount,
                    o.delivery_type, o.customer_name, o.customer_wa, o.created_at
             FROM orders o
             LEFT JOIN batches b ON b.id = o.batch_id
             WHERE o.code = ?1 LIMIT 1",
        )
        .bind(&[clean_code.into()])?
        .first(None)
        .await?;

    let Some(order) = order_opt else {
        return json_error(404, "Kode pesanan tidak ditemukan");
    };

    let item_rows = db
        .prepare(
            "SELECT menu_id, menu_name_snapshot, variant_label_snapshot, qty, sauce_choice, addons_json, subtotal
             FROM order_items WHERE order_id = ?1 ORDER BY id ASC",
        )
        .bind(&[(order.id as f64).into()])?
        .all()
        .await?
        .results::<TrackingItemRow>()?;

    let rated_rows = db
        .prepare("SELECT menu_id FROM ratings WHERE order_id = ?1")
        .bind(&[(order.id as f64).into()])?
        .all()
        .await?
        .results::<RatedMenuRow>()?;
    let rated_menu_ids: Vec<i64> = rated_rows.into_iter().map(|r| r.menu_id).collect();

    let items: Vec<PublicTrackingItem> = item_rows
        .into_iter()
        .map(|r| PublicTrackingItem {
            menu_id: r.menu_id,
            menu_name: r.menu_name_snapshot,
            variant_label: r.variant_label_snapshot,
            qty: r.qty,
            sauce_choice: r.sauce_choice,
            addons: serde_json::from_str(&r.addons_json).unwrap_or_else(|_| serde_json::json!([])),
            subtotal: r.subtotal,
        })
        .collect();

    let has_unrated_menu = items
        .iter()
        .filter_map(|i| i.menu_id)
        .any(|mid| !rated_menu_ids.contains(&mid));
    let can_rate = order.status == "selesai" && has_unrated_menu;

    let dto = PublicTrackingResponse {
        code: order.code,
        order_type: order.order_type,
        batch_name: order.batch_name,
        status: order.status,
        payment_status: order.payment_status,
        subtotal_amount: order.subtotal_amount,
        delivery_fee: order.delivery_fee,
        total_amount: order.total_amount,
        paid_amount: order.paid_amount,
        delivery_type: order.delivery_type,
        customer_name: order.customer_name,
        customer_wa_masked: mask_wa(&order.customer_wa),
        created_at: order.created_at,
        items,
        can_rate,
        rated_menu_ids,
    };

    Response::from_json(&dto)
}

#[derive(Deserialize)]
struct SingleRatingInput {
    menu_id: i64,
    stars: i64,
    comment: Option<String>,
}

#[derive(Deserialize)]
struct SubmitRatingsPayload {
    ratings: Vec<SingleRatingInput>,
}

#[derive(Deserialize)]
struct OrderStatusRow {
    id: i64,
    status: String,
}

pub async fn handle_submit_ratings(
    mut req: Request,
    db: &D1Database,
    code: &str,
) -> Result<Response> {
    let body: SubmitRatingsPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format rating tidak valid"),
    };
    if body.ratings.is_empty() {
        return json_error(400, "Minimal 1 rating wajib diisi");
    }

    let clean_code = code.trim().to_uppercase();
    let order_opt: Option<OrderStatusRow> = db
        .prepare("SELECT id, status FROM orders WHERE code = ?1 LIMIT 1")
        .bind(&[clean_code.into()])?
        .first(None)
        .await?;
    let Some(order) = order_opt else {
        return json_error(404, "Kode pesanan tidak ditemukan");
    };

    for r in &body.ratings {
        if let Err((status, msg)) = validate_rating_guard(&order.status, r.stars) {
            return json_error(status, msg);
        }
    }

    let valid_menus = db
        .prepare("SELECT DISTINCT menu_id FROM order_items WHERE order_id = ?1 AND menu_id IS NOT NULL")
        .bind(&[(order.id as f64).into()])?
        .all()
        .await?
        .results::<RatedMenuRow>()?;
    let order_menu_ids: Vec<i64> = valid_menus.into_iter().map(|m| m.menu_id).collect();

    for r in body.ratings {
        if !order_menu_ids.contains(&r.menu_id) {
            return json_error(400, "Menu tidak ada dalam pesanan ini");
        }
        let comment = r.comment.unwrap_or_default().trim().chars().take(240).collect::<String>();
        let res = db
            .prepare("INSERT INTO ratings (order_id, menu_id, stars, comment) VALUES (?1, ?2, ?3, ?4)")
            .bind(&[
                (order.id as f64).into(),
                (r.menu_id as f64).into(),
                (r.stars as f64).into(),
                comment.into(),
            ])?
            .run()
            .await;
        if res.is_err() {
            return json_error(409, "Rating untuk menu ini pada pesanan tersebut sudah pernah dikirim");
        }
    }

    Ok(Response::from_json(&serde_json::json!({ "ok": true }))?.with_status(201))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tracking_dto_omits_delivery_address_and_masks_wa() {
        let dto = PublicTrackingResponse {
            code: "DSM-270101-001-K7P2".to_string(),
            order_type: "ready".to_string(),
            batch_name: None,
            status: "disiapkan".to_string(),
            payment_status: "unpaid".to_string(),
            subtotal_amount: 25000,
            delivery_fee: 5000,
            total_amount: 30000,
            paid_amount: 0,
            delivery_type: "delivery".to_string(),
            customer_name: "Budi".to_string(),
            customer_wa_masked: mask_wa("081808123414"),
            created_at: "2027-01-01T10:00:00Z".to_string(),
            items: vec![],
            can_rate: false,
            rated_menu_ids: vec![],
        };
        let json = serde_json::to_string(&dto).unwrap();
        assert!(!json.contains("delivery_address"));
        assert!(!json.contains("081808123414"));
        assert!(json.contains("0818-****-3414"));
    }

    #[test]
    fn test_rating_guard_requires_selesai_and_valid_stars() {
        assert_eq!(
            validate_rating_guard("disiapkan", 5),
            Err((400, "Rating hanya bisa diberikan setelah pesanan selesai"))
        );
        assert_eq!(
            validate_rating_guard("baru", 5),
            Err((400, "Rating hanya bisa diberikan setelah pesanan selesai"))
        );
        assert_eq!(
            validate_rating_guard("selesai", 0),
            Err((400, "Rating bintang harus antara 1 sampai 5"))
        );
        assert_eq!(
            validate_rating_guard("selesai", 6),
            Err((400, "Rating bintang harus antara 1 sampai 5"))
        );
        assert_eq!(validate_rating_guard("selesai", 5), Ok(()));
    }
}
