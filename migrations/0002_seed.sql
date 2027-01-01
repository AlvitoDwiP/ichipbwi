-- ichip Dimsum App — Initial Pamphlet Seed Data

INSERT OR IGNORE INTO store_settings (key, value_json) VALUES
  ('store_profile', '{"store_name":"ichip","tagline":"definitely delicious","wa_number":"6281808123414","ig_handle":"@ichipbwi","address":"Kesilir (Belakang Telkom Pesanggaran)","bank_info":""}'),
  ('ready_open', 'true');

INSERT OR IGNORE INTO categories (id, name, sort_order, is_active) VALUES
  (1, 'Dimsum Kukus', 1, 1),
  (2, 'Dimsum Goreng', 2, 1),
  (3, 'Frozen', 3, 1);

INSERT OR IGNORE INTO menus (id, category_id, name, description, has_sauce_option, sauce_options_json, is_ready_available, is_po_available, is_active, sort_order) VALUES
  (1, 1, 'Mentai', 'Dimsum ayam lembut dengan topping saus mentai torch gurih. Include saos chili oil atau hot lava.', 1, '["Chili Oil","Hot Lava"]', 1, 1, 1, 1),
  (2, 1, 'Mix', 'Kombinasi dimsum ori dan mentai dalam satu box. Include saos chili oil atau hot lava.', 1, '["Chili Oil","Hot Lava"]', 1, 1, 1, 2),
  (3, 1, 'Ori', 'Dimsum ayam original padat daging. Include saos chili oil atau hot lava.', 1, '["Chili Oil","Hot Lava"]', 1, 1, 1, 3),
  (4, 2, 'Dimgor', 'Dimsum goreng renyah isi lumer. Include saos chili oil atau hot lava.', 1, '["Chili Oil","Hot Lava"]', 1, 1, 1, 4),
  (5, 2, 'Dimgor Mentai', 'Dimsum goreng renyah dengan saus mentai torch. Include saos chili oil atau hot lava.', 1, '["Chili Oil","Hot Lava"]', 1, 1, 1, 5),
  (6, 3, 'Dimsum Frozen', 'Dimsum ayam frozen siap kukus/goreng di rumah. Include saos chili oil atau hot lava.', 1, '["Chili Oil","Hot Lava"]', 1, 1, 1, 6);

INSERT OR IGNORE INTO menu_variants (id, menu_id, label, price, is_active, sort_order) VALUES
  (1, 1, 'Isi 6', 25000, 1, 1),
  (2, 1, 'Isi 16', 65000, 1, 2),
  (3, 2, 'Isi 6', 23000, 1, 1),
  (4, 2, 'Isi 16', 60000, 1, 2),
  (5, 3, 'Isi 6', 20000, 1, 1),
  (6, 3, 'Isi 16', 52000, 1, 2),
  (7, 4, 'Porsi', 15000, 1, 1),
  (8, 5, 'Porsi', 18000, 1, 1),
  (9, 6, 'Pack', 30000, 1, 1);

INSERT OR IGNORE INTO addons (id, name, price, requires_note, applicable_category_ids_json, is_active, sort_order) VALUES
  (1, 'Extra Saos', 2000, 0, '[1,2]', 1, 1),
  (2, 'Keju Slice', 2000, 0, '[1,2]', 1, 2),
  (3, 'Huruf Keju', 5000, 1, '[1,2]', 1, 3);
