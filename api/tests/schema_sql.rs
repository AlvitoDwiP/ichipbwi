const INIT_SQL: &str = include_str!("../../migrations/0001_init.sql");
const SEED_SQL: &str = include_str!("../../migrations/0002_seed.sql");

#[test]
fn init_sql_defines_all_15_required_tables_and_constraints() {
    let required_tables = [
        "CREATE TABLE IF NOT EXISTS users",
        "CREATE TABLE IF NOT EXISTS sessions",
        "CREATE TABLE IF NOT EXISTS store_settings",
        "CREATE TABLE IF NOT EXISTS categories",
        "CREATE TABLE IF NOT EXISTS menus",
        "CREATE TABLE IF NOT EXISTS menu_variants",
        "CREATE TABLE IF NOT EXISTS addons",
        "CREATE TABLE IF NOT EXISTS batches",
        "CREATE TABLE IF NOT EXISTS order_counters",
        "CREATE TABLE IF NOT EXISTS orders",
        "CREATE TABLE IF NOT EXISTS order_items",
        "CREATE TABLE IF NOT EXISTS order_payments",
        "CREATE TABLE IF NOT EXISTS ratings",
        "CREATE TABLE IF NOT EXISTS expenses",
        "CREATE TABLE IF NOT EXISTS activity_logs",
    ];

    for table in required_tables {
        assert!(
            INIT_SQL.contains(table),
            "Missing table declaration in 0001_init.sql: {table}"
        );
    }

    assert!(INIT_SQL.contains("UNIQUE(order_id, menu_id)"));
    assert!(INIT_SQL.contains("is_ready_available"));
    assert!(INIT_SQL.contains("is_po_available"));
    assert!(INIT_SQL.contains("delivery_fee"));
    assert!(INIT_SQL.contains("subtotal_amount"));
    assert!(INIT_SQL.contains("applicable_category_ids_json"));
    assert!(INIT_SQL.contains("CHECK (status IN ('pending', 'approved', 'rejected'))"));
}

#[test]
fn seed_sql_contains_ichip_pamphlet_menu_and_addons() {
    let required_entries = [
        "6281808123414",
        "@ichipbwi",
        "Kesilir (Belakang Telkom Pesanggaran)",
        "'ready_open'",
        "'Mentai'",
        "'Mix'",
        "'Ori'",
        "'Dimgor'",
        "'Dimgor Mentai'",
        "'Dimsum Frozen'",
        "25000",
        "65000",
        "23000",
        "60000",
        "20000",
        "52000",
        "15000",
        "18000",
        "30000",
        "'Extra Saos'",
        "'Keju Slice'",
        "'Huruf Keju'",
    ];

    for entry in required_entries {
        assert!(
            SEED_SQL.contains(entry),
            "Missing pamphlet seed entry in 0002_seed.sql: {entry}"
        );
    }
}
