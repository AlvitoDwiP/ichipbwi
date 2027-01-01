use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use worker::wasm_bindgen::JsValue;
use worker::*;

use crate::auth::rbac::AccessLevel;
use crate::domain::pricing::{calc_order_totals, AddonSelection};
use crate::routes::auth::{json_error, log_activity, require_access};
use crate::routes::public_orders::{
    generate_next_order_code, price_and_validate_items, OrderItemInput,
};

pub fn is_valid_order_status_transition(current: &str, next: &str) -> bool {
    if current == "dibatalkan" {
        return false;
    }
    matches!(next, "baru" | "disiapkan" | "selesai")
}

#[derive(Deserialize)]
struct OrderDbRow {
    id: i64,
    code: String,
    source: String,
    order_type: String,
    batch_id: Option<i64>,
    batch_name: Option<String>,
    customer_name: String,
    customer_wa: String,
    delivery_type: String,
    delivery_address: String,
    delivery_fee: i64,
    notes: String,
    status: String,
    cancel_reason: String,
    subtotal_amount: i64,
    total_amount: i64,
    paid_amount: i64,
    payment_status: String,
    payment_method: Option<String>,
    created_at: String,
    updated_at: String,
}

#[derive(Deserialize)]
struct OrderItemDbRow {
    id: i64,
    order_id: i64,
    menu_id: Option<i64>,
    menu_name_snapshot: String,
    variant_label_snapshot: String,
    unit_price_snapshot: i64,
    qty: i64,
    sauce_choice: String,
    addons_json: String,
    subtotal: i64,
}

#[derive(Serialize)]
struct StaffOrderItemDto {
    id: i64,
    menu_id: Option<i64>,
    menu_name: String,
    variant_label: String,
    unit_price: i64,
    qty: i64,
    sauce_choice: String,
    addons: serde_json::Value,
    subtotal: i64,
}

#[derive(Serialize)]
struct StaffOrderDto {
    id: i64,
    code: String,
    source: String,
    order_type: String,
    batch_id: Option<i64>,
    batch_name: Option<String>,
    customer_name: String,
    customer_wa: String,
    delivery_type: String,
    delivery_address: String,
    delivery_fee: i64,
    notes: String,
    status: String,
    cancel_reason: String,
    subtotal_amount: i64,
    total_amount: i64,
    paid_amount: i64,
    payment_status: String,
    payment_method: Option<String>,
    created_at: String,
    updated_at: String,
    items: Vec<StaffOrderItemDto>,
}

fn query_param(url: &Url, key: &str) -> Option<String> {
    url.query_pairs()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

pub async fn handle_list_orders(req: Request, db: &D1Database) -> Result<Response> {
    if let Err(resp) = require_access(&req, db, AccessLevel::Staff).await {
        return Ok(resp);
    }
    let url = req.url()?;
    let status_filter = query_param(&url, "status");
    let type_filter = query_param(&url, "order_type");
    let batch_filter = query_param(&url, "batch_id").and_then(|s| s.parse::<i64>().ok());
    let payment_filter = query_param(&url, "payment_status");
    let q_filter = query_param(&url, "q").map(|s| s.to_lowercase());

    let orders_raw = db
        .prepare(
            "SELECT o.id, o.code, o.source, o.order_type, o.batch_id, b.name AS batch_name,
                    o.customer_name, o.customer_wa, o.delivery_type, o.delivery_address,
                    o.delivery_fee, o.notes, o.status, o.cancel_reason,
                    o.subtotal_amount, o.total_amount, o.paid_amount, o.payment_status,
                    o.payment_method, o.created_at, o.updated_at
             FROM orders o
             LEFT JOIN batches b ON b.id = o.batch_id
             ORDER BY o.id DESC
             LIMIT 250",
        )
        .all()
        .await?
        .results::<OrderDbRow>()?;

    let filtered_orders: Vec<OrderDbRow> = orders_raw
        .into_iter()
        .filter(|o| {
            if let Some(ref st) = status_filter {
                if st == "aktif" {
                    if o.status != "baru" && o.status != "disiapkan" {
                        return false;
                    }
                } else if &o.status != st {
                    return false;
                }
            }
            if let Some(ref ot) = type_filter {
                if &o.order_type != ot {
                    return false;
                }
            }
            if let Some(bid) = batch_filter {
                if o.batch_id != Some(bid) {
                    return false;
                }
            }
            if let Some(ref ps) = payment_filter {
                if ps == "belum_lunas" {
                    if o.status == "dibatalkan" || o.payment_status == "paid" {
                        return false;
                    }
                } else if &o.payment_status != ps {
                    return false;
                }
            }
            if let Some(ref q) = q_filter {
                let hay = format!("{} {} {}", o.code, o.customer_name, o.customer_wa).to_lowercase();
                if !hay.contains(q) {
                    return false;
                }
            }
            true
        })
        .collect();

    let item_rows = db
        .prepare(
            "SELECT id, order_id, menu_id, menu_name_snapshot, variant_label_snapshot,
                    unit_price_snapshot, qty, sauce_choice, addons_json, subtotal
             FROM order_items ORDER BY id ASC",
        )
        .all()
        .await?
        .results::<OrderItemDbRow>()?;

    let mut items_by_order: HashMap<i64, Vec<StaffOrderItemDto>> = HashMap::new();
    for item in item_rows {
        items_by_order
            .entry(item.order_id)
            .or_default()
            .push(StaffOrderItemDto {
                id: item.id,
                menu_id: item.menu_id,
                menu_name: item.menu_name_snapshot,
                variant_label: item.variant_label_snapshot,
                unit_price: item.unit_price_snapshot,
                qty: item.qty,
                sauce_choice: item.sauce_choice,
                addons: serde_json::from_str(&item.addons_json)
                    .unwrap_or_else(|_| serde_json::json!([])),
                subtotal: item.subtotal,
            });
    }

    let orders: Vec<StaffOrderDto> = filtered_orders
        .into_iter()
        .map(|o| {
            let items = items_by_order.remove(&o.id).unwrap_or_default();
            StaffOrderDto {
                id: o.id,
                code: o.code,
                source: o.source,
                order_type: o.order_type,
                batch_id: o.batch_id,
                batch_name: o.batch_name,
                customer_name: o.customer_name,
                customer_wa: o.customer_wa,
                delivery_type: o.delivery_type,
                delivery_address: o.delivery_address,
                delivery_fee: o.delivery_fee,
                notes: o.notes,
                status: o.status,
                cancel_reason: o.cancel_reason,
                subtotal_amount: o.subtotal_amount,
                total_amount: o.total_amount,
                paid_amount: o.paid_amount,
                payment_status: o.payment_status,
                payment_method: o.payment_method,
                created_at: o.created_at,
                updated_at: o.updated_at,
                items,
            }
        })
        .collect();

    Response::from_json(&serde_json::json!({ "orders": orders }))
}

#[derive(Deserialize)]
struct StaffCreateOrderPayload {
    source: Option<String>,
    order_type: String,
    batch_id: Option<i64>,
    customer_name: String,
    customer_wa: Option<String>,
    delivery_type: String,
    delivery_address: Option<String>,
    delivery_fee: Option<i64>,
    notes: Option<String>,
    initial_payment_amount: Option<i64>,
    payment_method: Option<String>,
    items: Vec<OrderItemInput>,
}

#[derive(Deserialize)]
struct IdRow {
    id: i64,
}

pub async fn handle_create_staff_order(mut req: Request, db: &D1Database) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::Staff).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: StaffCreateOrderPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format pesanan tidak valid"),
    };
    let name = body.customer_name.trim();
    if name.is_empty() {
        return json_error(400, "Nama pelanggan wajib diisi");
    }
    if body.delivery_type != "pickup" && body.delivery_type != "delivery" {
        return json_error(400, "Metode ambil/antar tidak valid");
    }
    let delivery_fee = if body.delivery_type == "delivery" {
        body.delivery_fee.unwrap_or(0).max(0)
    } else {
        0
    };
    let paid_init = body.initial_payment_amount.unwrap_or(0).max(0);
    let pay_method = body.payment_method.filter(|m| matches!(m.as_str(), "tunai" | "transfer" | "qris"));
    if paid_init > 0 && pay_method.is_none() {
        return json_error(400, "Metode pembayaran wajib dipilih jika ada pembayaran awal");
    }

    let (priced_items, subtotal) =
        match price_and_validate_items(db, &body.order_type, body.batch_id, &body.items, false).await {
            Ok(v) => v,
            Err((status, msg)) => return json_error(status, &msg),
        };
    let totals = match calc_order_totals(subtotal, delivery_fee, paid_init) {
        Ok(t) => t,
        Err(_) => return json_error(400, "Nominal tidak valid"),
    };

    let code = generate_next_order_code(db).await?;
    let source = match body.source.as_deref() {
        Some("scan_wa") => "scan_wa",
        _ => "admin",
    };
    let batch_val = match body.batch_id {
        Some(bid) if body.order_type == "po" => (bid as f64).into(),
        _ => JsValue::NULL,
    };
    let pay_method_val = match pay_method.as_deref() {
        Some(m) => m.into(),
        None => JsValue::NULL,
    };

    let inserted: Option<IdRow> = db
        .prepare(
            "INSERT INTO orders (
                code, source, order_type, batch_id, customer_name, customer_wa,
                delivery_type, delivery_address, delivery_fee, notes, status,
                subtotal_amount, total_amount, paid_amount, payment_status,
                payment_method, created_by_user_id
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'baru', ?11, ?12, ?13, ?14, ?15, ?16)
             RETURNING id",
        )
        .bind(&[
            code.clone().into(),
            source.into(),
            body.order_type.into(),
            batch_val,
            name.into(),
            body.customer_wa.unwrap_or_default().trim().into(),
            body.delivery_type.into(),
            body.delivery_address.unwrap_or_default().trim().into(),
            (totals.delivery_fee as f64).into(),
            body.notes.unwrap_or_default().trim().into(),
            (totals.subtotal_amount as f64).into(),
            (totals.total_amount as f64).into(),
            (paid_init as f64).into(),
            totals.payment_status.as_str().into(),
            pay_method_val,
            (actor.id as f64).into(),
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

    if paid_init > 0 {
        if let Some(method) = pay_method {
            db.prepare(
                "INSERT INTO order_payments (order_id, amount, method, recorded_by_user_id)
                 VALUES (?1, ?2, ?3, ?4)",
            )
            .bind(&[
                (order_row.id as f64).into(),
                (paid_init as f64).into(),
                method.into(),
                (actor.id as f64).into(),
            ])?
            .run()
            .await?;
        }
    }

    log_activity(
        db,
        &actor,
        "create_order",
        "order",
        &code,
        serde_json::json!({ "source": source, "total_amount": totals.total_amount }),
    )
    .await;

    Ok(Response::from_json(&serde_json::json!({
        "ok": true,
        "id": order_row.id,
        "code": code,
        "total_amount": totals.total_amount
    }))?
    .with_status(201))
}

#[derive(Deserialize)]
struct ExistingOrderRow {
    code: String,
    status: String,
    paid_amount: i64,
    total_amount: i64,
}

#[derive(Deserialize)]
struct EditOrderPayload {
    order_type: String,
    batch_id: Option<i64>,
    customer_name: String,
    customer_wa: Option<String>,
    delivery_type: String,
    delivery_address: Option<String>,
    delivery_fee: Option<i64>,
    notes: Option<String>,
    items: Vec<OrderItemInput>,
}

pub async fn handle_edit_order(
    mut req: Request,
    db: &D1Database,
    order_id: i64,
) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::Staff).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let existing: Option<ExistingOrderRow> = db
        .prepare("SELECT code, status, paid_amount, total_amount FROM orders WHERE id = ?1 LIMIT 1")
        .bind(&[(order_id as f64).into()])?
        .first(None)
        .await?;
    let Some(old) = existing else {
        return json_error(404, "Pesanan tidak ditemukan");
    };
    if old.status == "dibatalkan" {
        return json_error(400, "Pesanan yang sudah dibatalkan tidak bisa diedit");
    }

    let body: EditOrderPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format edit pesanan tidak valid"),
    };
    let delivery_fee = if body.delivery_type == "delivery" {
        body.delivery_fee.unwrap_or(0).max(0)
    } else {
        0
    };

    let (priced_items, subtotal) =
        match price_and_validate_items(db, &body.order_type, body.batch_id, &body.items, false).await {
            Ok(v) => v,
            Err((status, msg)) => return json_error(status, &msg),
        };
    let totals = match calc_order_totals(subtotal, delivery_fee, old.paid_amount) {
        Ok(t) => t,
        Err(_) => return json_error(400, "Nominal tidak valid"),
    };
    let batch_val = match body.batch_id {
        Some(bid) if body.order_type == "po" => (bid as f64).into(),
        _ => JsValue::NULL,
    };

    db.prepare(
        "UPDATE orders
         SET order_type = ?1, batch_id = ?2, customer_name = ?3, customer_wa = ?4,
             delivery_type = ?5, delivery_address = ?6, delivery_fee = ?7, notes = ?8,
             subtotal_amount = ?9, total_amount = ?10, payment_status = ?11,
             updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         WHERE id = ?12",
    )
    .bind(&[
        body.order_type.into(),
        batch_val,
        body.customer_name.trim().into(),
        body.customer_wa.unwrap_or_default().trim().into(),
        body.delivery_type.into(),
        body.delivery_address.unwrap_or_default().trim().into(),
        (totals.delivery_fee as f64).into(),
        body.notes.unwrap_or_default().trim().into(),
        (totals.subtotal_amount as f64).into(),
        (totals.total_amount as f64).into(),
        totals.payment_status.as_str().into(),
        (order_id as f64).into(),
    ])?
    .run()
    .await?;

    db.prepare("DELETE FROM order_items WHERE order_id = ?1")
        .bind(&[(order_id as f64).into()])?
        .run()
        .await?;

    for item in priced_items {
        db.prepare(
            "INSERT INTO order_items (
                order_id, menu_id, menu_name_snapshot, variant_label_snapshot,
                unit_price_snapshot, qty, sauce_choice, addons_json, subtotal
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        )
        .bind(&[
            (order_id as f64).into(),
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

    log_activity(
        db,
        &actor,
        "edit_order",
        "order",
        &old.code,
        serde_json::json!({
            "old_total": old.total_amount,
            "new_total": totals.total_amount,
            "payment_status": totals.payment_status.as_str()
        }),
    )
    .await;

    Response::from_json(&serde_json::json!({
        "ok": true,
        "total_amount": totals.total_amount,
        "payment_status": totals.payment_status.as_str()
    }))
}

#[derive(Deserialize)]
struct StatusPayload {
    status: String,
}

pub async fn handle_update_order_status(
    mut req: Request,
    db: &D1Database,
    order_id: i64,
) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::Staff).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: StatusPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format status tidak valid"),
    };
    let existing: Option<ExistingOrderRow> = db
        .prepare("SELECT code, status, paid_amount, total_amount FROM orders WHERE id = ?1 LIMIT 1")
        .bind(&[(order_id as f64).into()])?
        .first(None)
        .await?;
    let Some(old) = existing else {
        return json_error(404, "Pesanan tidak ditemukan");
    };
    if !is_valid_order_status_transition(&old.status, body.status.trim()) {
        return json_error(400, "Perubahan status pesanan tidak valid");
    }

    db.prepare(
        "UPDATE orders SET status = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         WHERE id = ?2",
    )
    .bind(&[body.status.trim().into(), (order_id as f64).into()])?
    .run()
    .await?;

    log_activity(
        db,
        &actor,
        "update_order_status",
        "order",
        &old.code,
        serde_json::json!({ "from": old.status, "to": body.status.trim() }),
    )
    .await;

    Response::from_json(&serde_json::json!({ "ok": true, "status": body.status.trim() }))
}

#[derive(Deserialize)]
struct PaymentPayload {
    amount: i64,
    method: String,
}

pub async fn handle_record_payment(
    mut req: Request,
    db: &D1Database,
    order_id: i64,
) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::Staff).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: PaymentPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format pembayaran tidak valid"),
    };
    if body.amount <= 0 || !matches!(body.method.as_str(), "tunai" | "transfer" | "qris") {
        return json_error(400, "Nominal harus > 0 dan metode harus tunai/transfer/qris");
    }

    let existing: Option<ExistingOrderRow> = db
        .prepare("SELECT code, status, paid_amount, total_amount FROM orders WHERE id = ?1 LIMIT 1")
        .bind(&[(order_id as f64).into()])?
        .first(None)
        .await?;
    let Some(old) = existing else {
        return json_error(404, "Pesanan tidak ditemukan");
    };
    if old.status == "dibatalkan" {
        return json_error(400, "Pesanan dibatalkan tidak bisa dicatat pembayarannya");
    }

    let new_paid = old.paid_amount.saturating_add(body.amount);
    let payment_status = if new_paid >= old.total_amount {
        "paid"
    } else {
        "dp"
    };

    db.prepare(
        "INSERT INTO order_payments (order_id, amount, method, recorded_by_user_id)
         VALUES (?1, ?2, ?3, ?4)",
    )
    .bind(&[
        (order_id as f64).into(),
        (body.amount as f64).into(),
        body.method.clone().into(),
        (actor.id as f64).into(),
    ])?
    .run()
    .await?;

    db.prepare(
        "UPDATE orders
         SET paid_amount = ?1, payment_status = ?2, payment_method = ?3,
             updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         WHERE id = ?4",
    )
    .bind(&[
        (new_paid as f64).into(),
        payment_status.into(),
        body.method.clone().into(),
        (order_id as f64).into(),
    ])?
    .run()
    .await?;

    log_activity(
        db,
        &actor,
        "record_payment",
        "order",
        &old.code,
        serde_json::json!({ "amount": body.amount, "method": body.method, "payment_status": payment_status }),
    )
    .await;

    Response::from_json(&serde_json::json!({
        "ok": true,
        "paid_amount": new_paid,
        "payment_status": payment_status
    }))
}

#[derive(Deserialize)]
struct CancelPayload {
    reason: Option<String>,
}

pub async fn handle_cancel_order(
    mut req: Request,
    db: &D1Database,
    order_id: i64,
) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::Staff).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: CancelPayload = req.json().await.unwrap_or(CancelPayload { reason: None });
    let reason = body.reason.unwrap_or_default().trim().to_string();

    db.prepare(
        "UPDATE orders
         SET status = 'dibatalkan', cancel_reason = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         WHERE id = ?2",
    )
    .bind(&[reason.clone().into(), (order_id as f64).into()])?
    .run()
    .await?;

    log_activity(
        db,
        &actor,
        "cancel_order",
        "order",
        &order_id.to_string(),
        serde_json::json!({ "reason": reason }),
    )
    .await;

    Response::from_json(&serde_json::json!({ "ok": true }))
}

pub async fn handle_delete_order(req: Request, db: &D1Database, order_id: i64) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    db.prepare("DELETE FROM orders WHERE id = ?1")
        .bind(&[(order_id as f64).into()])?
        .run()
        .await?;
    log_activity(
        db,
        &actor,
        "delete_order",
        "order",
        &order_id.to_string(),
        serde_json::json!({}),
    )
    .await;
    Response::from_json(&serde_json::json!({ "ok": true }))
}

#[derive(Deserialize)]
struct RekapItemRow {
    order_code: String,
    customer_name: String,
    order_type: String,
    batch_id: Option<i64>,
    menu_name_snapshot: String,
    variant_label_snapshot: String,
    qty: i64,
    sauce_choice: String,
    addons_json: String,
}

#[derive(Serialize)]
struct RekapGroupDto {
    menu_name: String,
    variant_label: String,
    total_qty: i64,
}

#[derive(Serialize)]
struct SpecialNoteDto {
    order_code: String,
    customer_name: String,
    addon_name: String,
    note: String,
}

pub async fn handle_rekap_masak(req: Request, db: &D1Database) -> Result<Response> {
    if let Err(resp) = require_access(&req, db, AccessLevel::Staff).await {
        return Ok(resp);
    }
    let url = req.url()?;
    let order_type_filter = query_param(&url, "order_type");
    let batch_id_filter = query_param(&url, "batch_id").and_then(|s| s.parse::<i64>().ok());

    let rows = db
        .prepare(
            "SELECT o.code AS order_code, o.customer_name, o.order_type, o.batch_id,
                    oi.menu_name_snapshot, oi.variant_label_snapshot, oi.qty,
                    oi.sauce_choice, oi.addons_json
             FROM order_items oi
             JOIN orders o ON o.id = oi.order_id
             WHERE o.status IN ('baru', 'disiapkan')",
        )
        .all()
        .await?
        .results::<RekapItemRow>()?;

    let mut grouped: HashMap<(String, String), i64> = HashMap::new();
    let mut sauces: HashMap<String, i64> = HashMap::new();
    let mut special_notes: Vec<SpecialNoteDto> = Vec::new();
    let mut total_boxes: i64 = 0;

    for r in rows {
        if let Some(ref ot) = order_type_filter {
            if &r.order_type != ot {
                continue;
            }
        }
        if let Some(bid) = batch_id_filter {
            if r.batch_id != Some(bid) {
                continue;
            }
        }
        *grouped
            .entry((r.menu_name_snapshot, r.variant_label_snapshot))
            .or_insert(0) += r.qty;
        total_boxes += r.qty;

        if !r.sauce_choice.is_empty() {
            *sauces.entry(r.sauce_choice).or_insert(0) += r.qty;
        }

        if let Ok(addons) = serde_json::from_str::<Vec<AddonSelection>>(&r.addons_json) {
            for a in addons {
                if !a.note.trim().is_empty() {
                    special_notes.push(SpecialNoteDto {
                        order_code: r.order_code.clone(),
                        customer_name: r.customer_name.clone(),
                        addon_name: a.name,
                        note: a.note,
                    });
                }
            }
        }
    }

    let mut items: Vec<RekapGroupDto> = grouped
        .into_iter()
        .map(|((menu_name, variant_label), total_qty)| RekapGroupDto {
            menu_name,
            variant_label,
            total_qty,
        })
        .collect();
    items.sort_by(|a, b| b.total_qty.cmp(&a.total_qty).then(a.menu_name.cmp(&b.menu_name)));

    Response::from_json(&serde_json::json!({
        "total_boxes": total_boxes,
        "items": items,
        "sauces": sauces,
        "special_notes": special_notes
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_order_status_transitions() {
        assert!(is_valid_order_status_transition("baru", "disiapkan"));
        assert!(is_valid_order_status_transition("disiapkan", "selesai"));
        assert!(is_valid_order_status_transition("baru", "selesai"));
        assert!(!is_valid_order_status_transition("dibatalkan", "selesai"));
        assert!(!is_valid_order_status_transition("baru", "unknown"));
    }
}
