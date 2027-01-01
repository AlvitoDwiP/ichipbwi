use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaymentStatus {
    Unpaid,
    Dp,
    Paid,
}

impl PaymentStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            PaymentStatus::Unpaid => "unpaid",
            PaymentStatus::Dp => "dp",
            PaymentStatus::Paid => "paid",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AddonSelection {
    pub name: String,
    pub price: i64,
    pub qty: i64,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrderTotals {
    pub subtotal_amount: i64,
    pub delivery_fee: i64,
    pub total_amount: i64,
    pub payment_status: PaymentStatus,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DomainError {
    InvalidQuantity,
    NegativeAmount,
    InvalidAddonCategory,
}

pub fn calc_item_subtotal(
    unit_price: i64,
    qty: i64,
    addons: &[AddonSelection],
) -> Result<i64, DomainError> {
    if qty <= 0 {
        return Err(DomainError::InvalidQuantity);
    }
    if unit_price < 0 {
        return Err(DomainError::NegativeAmount);
    }
    let mut addons_total: i64 = 0;
    for addon in addons {
        if addon.qty <= 0 {
            return Err(DomainError::InvalidQuantity);
        }
        if addon.price < 0 {
            return Err(DomainError::NegativeAmount);
        }
        addons_total = addons_total.saturating_add(addon.price.saturating_mul(addon.qty));
    }
    Ok(unit_price.saturating_mul(qty).saturating_add(addons_total))
}

pub fn calc_order_totals(
    items_subtotal: i64,
    delivery_fee: i64,
    paid_amount: i64,
) -> Result<OrderTotals, DomainError> {
    if items_subtotal < 0 || delivery_fee < 0 || paid_amount < 0 {
        return Err(DomainError::NegativeAmount);
    }
    let total_amount = items_subtotal.saturating_add(delivery_fee);
    let payment_status = if paid_amount == 0 {
        PaymentStatus::Unpaid
    } else if paid_amount >= total_amount {
        PaymentStatus::Paid
    } else {
        PaymentStatus::Dp
    };
    Ok(OrderTotals {
        subtotal_amount: items_subtotal,
        delivery_fee,
        total_amount,
        payment_status,
    })
}

pub fn validate_addon_category(
    applicable_category_ids: Option<&[i64]>,
    menu_category_id: i64,
) -> bool {
    match applicable_category_ids {
        None => true,
        Some(allowed) => allowed.contains(&menu_category_id),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_item_subtotal_with_multi_qty_addons() {
        let addons = vec![
            AddonSelection {
                name: "Extra Saos".to_string(),
                price: 2000,
                qty: 2,
                note: String::new(),
            },
            AddonSelection {
                name: "Huruf Keju".to_string(),
                price: 5000,
                qty: 1,
                note: "HBD RINA".to_string(),
            },
        ];
        // Mentai Isi 6 (25000 * 2) + Extra Saos (2000 * 2) + Huruf Keju (5000 * 1) = 59000
        let subtotal = calc_item_subtotal(25000, 2, &addons).unwrap();
        assert_eq!(subtotal, 59000);
    }

    #[test]
    fn test_item_subtotal_rejects_zero_qty_or_negative_price() {
        assert_eq!(calc_item_subtotal(25000, 0, &[]), Err(DomainError::InvalidQuantity));
        assert_eq!(calc_item_subtotal(-100, 1, &[]), Err(DomainError::NegativeAmount));
    }

    #[test]
    fn test_addon_blocked_for_frozen_category() {
        assert!(validate_addon_category(Some(&[1, 2]), 1));
        assert!(validate_addon_category(Some(&[1, 2]), 2));
        assert!(!validate_addon_category(Some(&[1, 2]), 3));
        assert!(validate_addon_category(None, 3));
    }

    #[test]
    fn test_edit_paid_order_downgrades_to_dp() {
        // Review Focus #2: paid 50000, edited order now 65000 food + 10000 delivery = 75000 -> DP
        let totals = calc_order_totals(65000, 10000, 50000).unwrap();
        assert_eq!(totals.subtotal_amount, 65000);
        assert_eq!(totals.delivery_fee, 10000);
        assert_eq!(totals.total_amount, 75000);
        assert_eq!(totals.payment_status, PaymentStatus::Dp);

        let unpaid = calc_order_totals(25000, 0, 0).unwrap();
        assert_eq!(unpaid.payment_status, PaymentStatus::Unpaid);

        let paid = calc_order_totals(25000, 5000, 30000).unwrap();
        assert_eq!(paid.payment_status, PaymentStatus::Paid);
    }
}
