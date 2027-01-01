use serde::{Deserialize, Serialize};
use worker::wasm_bindgen::JsValue;
use worker::*;

use crate::auth::rbac::{AccessLevel, Role};
use crate::routes::auth::{json_error, log_activity, require_access};

pub fn initial_expense_status(role: Role) -> &'static str {
    match role {
        Role::Admin => "approved",
        Role::Kasir => "pending",
    }
}

#[derive(Deserialize)]
struct CreateExpensePayload {
    amount: i64,
    category: String,
    description: String,
    receipt_image: Option<String>,
    expense_date: Option<String>,
}

pub async fn handle_create_expense(mut req: Request, db: &D1Database) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::Staff).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: CreateExpensePayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format pengeluaran tidak valid"),
    };
    let category = body.category.trim();
    let description = body.description.trim();
    if body.amount <= 0 || category.is_empty() || description.is_empty() {
        return json_error(400, "Nominal (>0), kategori, dan keterangan wajib diisi");
    }

    let status = initial_expense_status(actor.role);
    let reviewed_by = if actor.role == Role::Admin {
        (actor.id as f64).into()
    } else {
        JsValue::NULL
    };
    let expense_date = body
        .expense_date
        .filter(|d| d.trim().len() >= 8)
        .unwrap_or_else(|| "TODAY".to_string());

    let sql = if expense_date == "TODAY" {
        "INSERT INTO expenses (amount, category, description, receipt_image, status, submitted_by_user_id, reviewed_by_user_id, expense_date, reviewed_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, strftime('%Y-%m-%d', 'now', '+7 hours'), CASE WHEN ?5 = 'approved' THEN strftime('%Y-%m-%dT%H:%M:%SZ', 'now') ELSE NULL END)"
    } else {
        "INSERT INTO expenses (amount, category, description, receipt_image, status, submitted_by_user_id, reviewed_by_user_id, expense_date, reviewed_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, CASE WHEN ?5 = 'approved' THEN strftime('%Y-%m-%dT%H:%M:%SZ', 'now') ELSE NULL END)"
    };

    let receipt = body.receipt_image.unwrap_or_default();
    if expense_date == "TODAY" {
        db.prepare(sql)
            .bind(&[
                (body.amount as f64).into(),
                category.into(),
                description.into(),
                receipt.into(),
                status.into(),
                (actor.id as f64).into(),
                reviewed_by,
            ])?
            .run()
            .await?;
    } else {
        db.prepare(sql)
            .bind(&[
                (body.amount as f64).into(),
                category.into(),
                description.into(),
                receipt.into(),
                status.into(),
                (actor.id as f64).into(),
                reviewed_by,
                expense_date.trim().into(),
            ])?
            .run()
            .await?;
    }

    log_activity(
        db,
        &actor,
        "create_expense",
        "expense",
        category,
        serde_json::json!({ "amount": body.amount, "status": status }),
    )
    .await;

    Ok(Response::from_json(&serde_json::json!({ "ok": true, "status": status }))?.with_status(201))
}

#[derive(Serialize, Deserialize)]
struct ExpenseRow {
    id: i64,
    amount: i64,
    category: String,
    description: String,
    receipt_image: String,
    status: String,
    reject_reason: String,
    submitted_by_user_id: i64,
    submitted_by_name: Option<String>,
    expense_date: String,
    created_at: String,
    reviewed_at: Option<String>,
}

pub async fn handle_list_my_expenses(req: Request, db: &D1Database) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::Staff).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let rows = db
        .prepare(
            "SELECT e.id, e.amount, e.category, e.description, e.receipt_image, e.status,
                    e.reject_reason, e.submitted_by_user_id, u.display_name AS submitted_by_name,
                    e.expense_date, e.created_at, e.reviewed_at
             FROM expenses e
             LEFT JOIN users u ON u.id = e.submitted_by_user_id
             WHERE e.submitted_by_user_id = ?1
             ORDER BY e.id DESC LIMIT 100",
        )
        .bind(&[(actor.id as f64).into()])?
        .all()
        .await?
        .results::<ExpenseRow>()?;
    Response::from_json(&serde_json::json!({ "expenses": rows }))
}

pub async fn handle_list_admin_expenses(req: Request, db: &D1Database) -> Result<Response> {
    if let Err(resp) = require_access(&req, db, AccessLevel::AdminOnly).await {
        return Ok(resp);
    }
    let url = req.url()?;
    let status_filter = url
        .query_pairs()
        .find(|(k, _)| k == "status")
        .map(|(_, v)| v.to_string())
        .filter(|v| !v.is_empty());

    let rows = db
        .prepare(
            "SELECT e.id, e.amount, e.category, e.description, e.receipt_image, e.status,
                    e.reject_reason, e.submitted_by_user_id, u.display_name AS submitted_by_name,
                    e.expense_date, e.created_at, e.reviewed_at
             FROM expenses e
             LEFT JOIN users u ON u.id = e.submitted_by_user_id
             ORDER BY CASE WHEN e.status = 'pending' THEN 0 ELSE 1 END, e.id DESC
             LIMIT 200",
        )
        .all()
        .await?
        .results::<ExpenseRow>()?;

    let filtered: Vec<ExpenseRow> = match status_filter {
        Some(st) => rows.into_iter().filter(|r| r.status == st).collect(),
        None => rows,
    };

    Response::from_json(&serde_json::json!({ "expenses": filtered }))
}

#[derive(Deserialize)]
struct ReviewExpensePayload {
    status: String,
    reject_reason: Option<String>,
}

pub async fn handle_review_expense(
    mut req: Request,
    db: &D1Database,
    expense_id: i64,
) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: ReviewExpensePayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format review tiket tidak valid"),
    };
    if body.status != "approved" && body.status != "rejected" {
        return json_error(400, "Status review harus approved atau rejected");
    }
    let reason = body.reject_reason.unwrap_or_default().trim().to_string();

    db.prepare(
        "UPDATE expenses
         SET status = ?1, reject_reason = ?2, reviewed_by_user_id = ?3,
             reviewed_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         WHERE id = ?4",
    )
    .bind(&[
        body.status.clone().into(),
        reason.clone().into(),
        (actor.id as f64).into(),
        (expense_id as f64).into(),
    ])?
    .run()
    .await?;

    log_activity(
        db,
        &actor,
        "review_expense",
        "expense",
        &expense_id.to_string(),
        serde_json::json!({ "status": body.status, "reject_reason": reason }),
    )
    .await;

    Response::from_json(&serde_json::json!({ "ok": true, "status": body.status }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::rbac::{authorize, AuthUser};

    #[test]
    fn test_kasir_expense_starts_pending_admin_starts_approved() {
        assert_eq!(initial_expense_status(Role::Kasir), "pending");
        assert_eq!(initial_expense_status(Role::Admin), "approved");
    }

    #[test]
    fn test_kasir_cannot_approve_own_ticket() {
        let kasir = AuthUser {
            id: 2,
            username: "kasir1".to_string(),
            display_name: "Kasir".to_string(),
            role: Role::Kasir,
        };
        assert_eq!(authorize(Some(&kasir), AccessLevel::AdminOnly), Err((403, "Forbidden")));
    }
}
