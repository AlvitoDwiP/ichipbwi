use serde::{Deserialize, Serialize};
use worker::*;

use crate::auth::rbac::AccessLevel;
use crate::domain::codes::calc_best_seller_score;
use crate::routes::auth::require_access;

#[derive(Debug, Clone)]
pub struct PaymentMetricRow {
    pub order_status: String,
    pub order_subtotal: i64,
    pub order_delivery_fee: i64,
    pub paid_in_period: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CashBasisSummary {
    pub omzet_makanan: i64,
    pub total_ongkir: i64,
    pub pengeluaran_approved: i64,
    pub laba_bersih: i64,
}

pub fn compute_cash_basis_profit(
    rows: &[PaymentMetricRow],
    approved_expenses: i64,
) -> CashBasisSummary {
    let mut omzet_makanan: i64 = 0;
    let mut total_ongkir: i64 = 0;

    for r in rows {
        if r.order_status == "dibatalkan" || r.paid_in_period <= 0 {
            continue;
        }
        let food_part = r.paid_in_period.min(r.order_subtotal.max(0));
        let delivery_part = (r.paid_in_period - food_part).min(r.order_delivery_fee.max(0));
        omzet_makanan = omzet_makanan.saturating_add(food_part);
        total_ongkir = total_ongkir.saturating_add(delivery_part);
    }

    let laba_bersih = omzet_makanan.saturating_sub(approved_expenses);
    CashBasisSummary {
        omzet_makanan,
        total_ongkir,
        pengeluaran_approved: approved_expenses,
        laba_bersih,
    }
}

#[derive(Deserialize)]
struct PaymentSqlRow {
    order_status: String,
    order_subtotal: i64,
    order_delivery_fee: i64,
    paid_in_period: i64,
    batch_id: Option<i64>,
}

#[derive(Deserialize)]
struct SumRow {
    total: i64,
}

#[derive(Deserialize)]
struct PiutangRow {
    order_type: String,
    unpaid_total: i64,
    unpaid_count: i64,
}

#[derive(Deserialize)]
struct BestSellerSqlRow {
    menu_id: i64,
    menu_name: String,
    total_qty: i64,
    avg_rating: Option<f64>,
    rating_count: i64,
}

#[derive(Serialize)]
struct BestSellerDto {
    menu_id: i64,
    menu_name: String,
    total_qty: i64,
    avg_rating: Option<f64>,
    rating_count: i64,
    score: f64,
}

#[derive(Serialize, Deserialize)]
struct ActivityLogRow {
    id: i64,
    role: String,
    action: String,
    target_type: String,
    target_id: String,
    detail_json: String,
    created_at: String,
}

pub async fn handle_admin_report_summary(req: Request, db: &D1Database) -> Result<Response> {
    if let Err(resp) = require_access(&req, db, AccessLevel::AdminOnly).await {
        return Ok(resp);
    }
    let url = req.url()?;
    let date_from = url
        .query_pairs()
        .find(|(k, _)| k == "date_from")
        .map(|(_, v)| v.to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "2000-01-01".to_string());
    let date_to = url
        .query_pairs()
        .find(|(k, _)| k == "date_to")
        .map(|(_, v)| v.to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "2099-12-31".to_string());
    let batch_filter = url
        .query_pairs()
        .find(|(k, _)| k == "batch_id")
        .and_then(|(_, v)| v.parse::<i64>().ok());

    let pay_rows = db
        .prepare(
            "SELECT o.status AS order_status, o.subtotal_amount AS order_subtotal,
                    o.delivery_fee AS order_delivery_fee, o.batch_id,
                    SUM(p.amount) AS paid_in_period
             FROM order_payments p
             JOIN orders o ON o.id = p.order_id
             WHERE date(p.created_at, '+7 hours') BETWEEN ?1 AND ?2
             GROUP BY o.id",
        )
        .bind(&[date_from.clone().into(), date_to.clone().into()])?
        .all()
        .await?
        .results::<PaymentSqlRow>()?;

    let metrics: Vec<PaymentMetricRow> = pay_rows
        .into_iter()
        .filter(|r| match batch_filter {
            Some(bid) => r.batch_id == Some(bid),
            None => true,
        })
        .map(|r| PaymentMetricRow {
            order_status: r.order_status,
            order_subtotal: r.order_subtotal,
            order_delivery_fee: r.order_delivery_fee,
            paid_in_period: r.paid_in_period,
        })
        .collect();

    let exp_row: Option<SumRow> = db
        .prepare(
            "SELECT COALESCE(SUM(amount), 0) AS total
             FROM expenses
             WHERE status = 'approved' AND expense_date BETWEEN ?1 AND ?2",
        )
        .bind(&[date_from.into(), date_to.into()])?
        .first(None)
        .await?;
    let approved_expenses = exp_row.map(|r| r.total).unwrap_or(0);

    let summary = compute_cash_basis_profit(&metrics, approved_expenses);

    let piutang_rows = db
        .prepare(
            "SELECT order_type,
                    COALESCE(SUM(total_amount - paid_amount), 0) AS unpaid_total,
                    COUNT(*) AS unpaid_count
             FROM orders
             WHERE status != 'dibatalkan' AND paid_amount < total_amount
             GROUP BY order_type",
        )
        .all()
        .await?
        .results::<PiutangRow>()?;

    let mut piutang_ready = 0i64;
    let mut piutang_ready_count = 0i64;
    let mut piutang_po = 0i64;
    let mut piutang_po_count = 0i64;
    for pr in piutang_rows {
        if pr.order_type == "ready" {
            piutang_ready = pr.unpaid_total;
            piutang_ready_count = pr.unpaid_count;
        } else if pr.order_type == "po" {
            piutang_po = pr.unpaid_total;
            piutang_po_count = pr.unpaid_count;
        }
    }

    let pending_tickets_row: Option<SumRow> = db
        .prepare("SELECT COUNT(*) AS total FROM expenses WHERE status = 'pending'")
        .first(None)
        .await?;
    let pending_expense_tickets = pending_tickets_row.map(|r| r.total).unwrap_or(0);

    let bs_rows = db
        .prepare(
            "SELECT m.id AS menu_id, m.name AS menu_name,
                    COALESCE(SUM(CASE WHEN o.status != 'dibatalkan' THEN oi.qty ELSE 0 END), 0) AS total_qty,
                    (SELECT AVG(r.stars * 1.0) FROM ratings r WHERE r.menu_id = m.id) AS avg_rating,
                    (SELECT COUNT(*) FROM ratings r WHERE r.menu_id = m.id) AS rating_count
             FROM menus m
             LEFT JOIN order_items oi ON oi.menu_id = m.id
             LEFT JOIN orders o ON o.id = oi.order_id
             WHERE m.is_active = 1
             GROUP BY m.id",
        )
        .all()
        .await?
        .results::<BestSellerSqlRow>()?;

    let mut best_sellers: Vec<BestSellerDto> = bs_rows
        .into_iter()
        .map(|r| {
            let avg = r.avg_rating.map(|v| (v * 10.0).round() / 10.0);
            let score = calc_best_seller_score(avg, r.total_qty);
            BestSellerDto {
                menu_id: r.menu_id,
                menu_name: r.menu_name,
                total_qty: r.total_qty,
                avg_rating: avg,
                rating_count: r.rating_count,
                score,
            }
        })
        .collect();
    best_sellers.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let recent_logs = db
        .prepare(
            "SELECT id, role, action, target_type, target_id, detail_json, created_at
             FROM activity_logs ORDER BY id DESC LIMIT 30",
        )
        .all()
        .await?
        .results::<ActivityLogRow>()?;

    Response::from_json(&serde_json::json!({
        "summary": summary,
        "piutang": {
            "ready": piutang_ready,
            "ready_count": piutang_ready_count,
            "po": piutang_po,
            "po_count": piutang_po_count,
            "total": piutang_ready + piutang_po
        },
        "pending_expense_tickets": pending_expense_tickets,
        "best_sellers": best_sellers,
        "recent_logs": recent_logs
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_cash_basis_omzet_excludes_delivery_fee_and_cancelled_orders() {
        let rows = vec![
            PaymentMetricRow {
                order_status: "selesai".to_string(),
                order_subtotal: 50_000,
                order_delivery_fee: 10_000,
                paid_in_period: 60_000,
            },
            PaymentMetricRow {
                order_status: "dibatalkan".to_string(),
                order_subtotal: 40_000,
                order_delivery_fee: 0,
                paid_in_period: 20_000,
            },
            PaymentMetricRow {
                order_status: "disiapkan".to_string(),
                order_subtotal: 30_000,
                order_delivery_fee: 5_000,
                paid_in_period: 20_000,
            },
        ];

        let summary = compute_cash_basis_profit(&rows, 25_000);
        assert_eq!(summary.omzet_makanan, 70_000);
        assert_eq!(summary.total_ongkir, 10_000);
        assert_eq!(summary.pengeluaran_approved, 25_000);
        assert_eq!(summary.laba_bersih, 45_000);
    }
}
