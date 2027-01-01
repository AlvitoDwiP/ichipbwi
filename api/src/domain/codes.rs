pub fn format_order_code(date_key: &str, seq: i64, rand4: &str) -> String {
    let suffix: String = rand4
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(4)
        .map(|c| c.to_ascii_uppercase())
        .collect();
    format!("DSM-{date_key}-{seq:03}-{suffix}")
}

pub fn mask_wa(wa: &str) -> String {
    let digits: String = wa.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        return String::new();
    }
    if digits.len() < 8 {
        return "****".to_string();
    }
    let first4 = &digits[..4];
    let last4 = &digits[digits.len() - 4..];
    format!("{first4}-****-{last4}")
}

pub fn calc_best_seller_score(avg_rating: Option<f64>, total_qty: i64) -> f64 {
    if total_qty <= 0 {
        return 0.0;
    }
    match avg_rating {
        Some(rating) => {
            let clamped = rating.clamp(0.0, 5.0);
            let volume_factor = (total_qty as f64 / 50.0).min(1.0);
            clamped * 0.6 + volume_factor * 5.0 * 0.4
        }
        None => (total_qty as f64) * 0.01,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_order_code_and_wa_masking() {
        assert_eq!(
            format_order_code("270101", 7, "k7p2"),
            "DSM-270101-007-K7P2"
        );
        assert_eq!(
            format_order_code("270101", 123, "A9B1"),
            "DSM-270101-123-A9B1"
        );
        assert_eq!(mask_wa("081808123414"), "0818-****-3414");
        assert_eq!(mask_wa("+62 818-0812-3414"), "6281-****-3414");
        assert_eq!(mask_wa(""), "");
    }

    #[test]
    fn test_best_seller_score_weights_volume_over_single_five_star() {
        let popular = calc_best_seller_score(Some(4.8), 50);
        let single_five = calc_best_seller_score(Some(5.0), 1);
        assert!(
            popular > single_five,
            "Expected popular ({popular}) > single_five ({single_five})"
        );
        assert_eq!(calc_best_seller_score(None, 0), 0.0);
        assert!(calc_best_seller_score(None, 12) > calc_best_seller_score(None, 3));
    }
}
