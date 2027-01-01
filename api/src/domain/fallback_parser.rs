use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogVariantRef {
    pub id: i64,
    pub label: String,
    pub price: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogMenuRef {
    pub id: i64,
    pub name: String,
    pub category_id: i64,
    pub variants: Vec<CatalogVariantRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CatalogAddonRef {
    pub id: i64,
    pub name: String,
    pub price: i64,
    pub requires_note: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedDraftAddon {
    pub addon_id: i64,
    pub name: String,
    pub qty: i64,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedDraftItem {
    pub menu_id: i64,
    pub menu_name: String,
    pub variant_id: i64,
    pub variant_label: String,
    pub qty: i64,
    pub sauce_choice: String,
    pub addons: Vec<ParsedDraftAddon>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedDraftOrder {
    pub customer_name: String,
    pub customer_wa: String,
    pub order_type: String,
    pub delivery_type: String,
    pub delivery_address: String,
    pub notes: String,
    pub items: Vec<ParsedDraftItem>,
}

fn contains_word(haystack: &str, word: &str) -> bool {
    haystack
        .split(|c: char| !c.is_alphanumeric())
        .any(|token| token == word)
}

fn title_case(s: &str) -> String {
    s.split_whitespace()
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn extract_customer_name(lower: &str) -> String {
    for marker in [" a/n ", " a.n ", " an ", " nama ", " atas nama "] {
        if let Some(pos) = lower.find(marker) {
            let tail = &lower[pos + marker.len()..];
            let name_words: Vec<&str> = tail
                .split(|c: char| !c.is_alphabetic())
                .filter(|w| !w.is_empty())
                .take(2)
                .collect();
            if !name_words.is_empty() {
                return title_case(&name_words.join(" "));
            }
        }
    }
    String::new()
}

fn extract_wa_number(text: &str) -> String {
    for token in text.split_whitespace() {
        let digits: String = token.chars().filter(|c| c.is_ascii_digit()).collect();
        if digits.len() >= 10 && digits.len() <= 15 && (digits.starts_with("08") || digits.starts_with("628")) {
            return digits;
        }
    }
    String::new()
}

fn detect_sauce(segment: &str) -> String {
    if segment.contains("hot lava") || contains_word(segment, "lava") {
        "Hot Lava".to_string()
    } else if segment.contains("chili oil") || contains_word(segment, "chili") || contains_word(segment, "cili") {
        "Chili Oil".to_string()
    } else {
        String::new()
    }
}

pub fn parse_wa_chat_text(
    text: &str,
    catalog: &[CatalogMenuRef],
    addons: &[CatalogAddonRef],
) -> ParsedDraftOrder {
    let lower = format!(" {} ", text.to_lowercase());

    let order_type = if contains_word(&lower, "po")
        || lower.contains("pre-order")
        || lower.contains("preorder")
    {
        "po".to_string()
    } else {
        "ready".to_string()
    };

    let delivery_type = if contains_word(&lower, "antar")
        || contains_word(&lower, "diantar")
        || contains_word(&lower, "kirim")
        || contains_word(&lower, "delivery")
    {
        "delivery".to_string()
    } else {
        "pickup".to_string()
    };

    let global_sauce = detect_sauce(&lower);

    // Match longest menu names first so "Dimgor Mentai" precedes "Mentai" and "Dimgor".
    let mut sorted_menus: Vec<&CatalogMenuRef> = catalog.iter().collect();
    sorted_menus.sort_by(|a, b| b.name.len().cmp(&a.name.len()));

    let mut matched_spans: Vec<(usize, usize)> = Vec::new();
    let mut items: Vec<ParsedDraftItem> = Vec::new();

    for menu in sorted_menus {
        let needle = menu.name.to_lowercase();
        if needle.is_empty() || menu.variants.is_empty() {
            continue;
        }
        if let Some(start) = lower.find(&needle) {
            let end = start + needle.len();
            if matched_spans.iter().any(|&(s, e)| start < e && end > s) {
                continue;
            }
            matched_spans.push((start, end));

            let tail_end = (end + 48).min(lower.len());
            let tail = &lower[end..tail_end];

            // Pick variant matching explicit label (e.g. "isi 16" or "isi 6"), else first variant.
            let mut chosen_variant = &menu.variants[0];
            let mut tail_after_variant = tail;
            for variant in &menu.variants {
                let v_lower = variant.label.to_lowercase();
                if let Some(v_pos) = tail.find(&v_lower) {
                    chosen_variant = variant;
                    tail_after_variant = &tail[v_pos + v_lower.len()..];
                    break;
                }
            }

            // Find first reasonable quantity (1..=99) after the variant label.
            let qty = tail_after_variant
                .split(|c: char| !c.is_ascii_digit())
                .filter(|t| !t.is_empty())
                .find_map(|t| t.parse::<i64>().ok().filter(|&n| (1..=99).contains(&n)))
                .unwrap_or(1);

            let local_sauce = detect_sauce(tail);
            let sauce_choice = if !local_sauce.is_empty() {
                local_sauce
            } else {
                global_sauce.clone()
            };

            let mut item_addons = Vec::new();
            for addon in addons {
                if tail.contains(&addon.name.to_lowercase()) {
                    item_addons.push(ParsedDraftAddon {
                        addon_id: addon.id,
                        name: addon.name.clone(),
                        qty: 1,
                        note: String::new(),
                    });
                }
            }

            items.push(ParsedDraftItem {
                menu_id: menu.id,
                menu_name: menu.name.clone(),
                variant_id: chosen_variant.id,
                variant_label: chosen_variant.label.clone(),
                qty,
                sauce_choice,
                addons: item_addons,
            });
        }
    }

    ParsedDraftOrder {
        customer_name: extract_customer_name(&lower),
        customer_wa: extract_wa_number(text),
        order_type,
        delivery_type,
        delivery_address: String::new(),
        notes: text.trim().to_string(),
        items,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_catalog() -> (Vec<CatalogMenuRef>, Vec<CatalogAddonRef>) {
        let menus = vec![
            CatalogMenuRef {
                id: 1,
                name: "Mentai".to_string(),
                category_id: 1,
                variants: vec![
                    CatalogVariantRef {
                        id: 1,
                        label: "Isi 6".to_string(),
                        price: 25000,
                    },
                    CatalogVariantRef {
                        id: 2,
                        label: "Isi 16".to_string(),
                        price: 65000,
                    },
                ],
            },
            CatalogMenuRef {
                id: 4,
                name: "Dimgor".to_string(),
                category_id: 2,
                variants: vec![CatalogVariantRef {
                    id: 7,
                    label: "Porsi".to_string(),
                    price: 15000,
                }],
            },
        ];
        let addons = vec![
            CatalogAddonRef {
                id: 1,
                name: "Extra Saos".to_string(),
                price: 2000,
                requires_note: false,
            },
            CatalogAddonRef {
                id: 3,
                name: "Huruf Keju".to_string(),
                price: 5000,
                requires_note: true,
            },
        ];
        (menus, addons)
    }

    #[test]
    fn test_fallback_parser_extracts_mentai_dimgor_sauce_and_customer() {
        let (menus, addons) = sample_catalog();
        let draft = parse_wa_chat_text(
            "kak pesan mentai isi 6 2 box chili oil sama dimgor 1 an budi",
            &menus,
            &addons,
        );

        assert_eq!(draft.customer_name, "Budi");
        assert_eq!(draft.items.len(), 2);

        let mentai = draft.items.iter().find(|i| i.menu_id == 1).unwrap();
        assert_eq!(mentai.variant_id, 1);
        assert_eq!(mentai.qty, 2);
        assert_eq!(mentai.sauce_choice, "Chili Oil");

        let dimgor = draft.items.iter().find(|i| i.menu_id == 4).unwrap();
        assert_eq!(dimgor.qty, 1);
    }

    #[test]
    fn test_fallback_parser_detects_po_and_delivery() {
        let (menus, addons) = sample_catalog();
        let draft = parse_wa_chat_text(
            "ikut po jumat mentai isi 16 1 hot lava antar ke kesilir",
            &menus,
            &addons,
        );
        assert_eq!(draft.order_type, "po");
        assert_eq!(draft.delivery_type, "delivery");
        let mentai = draft.items.first().unwrap();
        assert_eq!(mentai.variant_id, 2);
        assert_eq!(mentai.sauce_choice, "Hot Lava");
    }
}
