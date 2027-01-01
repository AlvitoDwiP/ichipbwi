export interface StoreProfile {
  store_name: string;
  tagline: string;
  wa_number: string;
  ig_handle: string;
  address: string;
  bank_info?: string;
}

export interface Category {
  id: number;
  name: string;
  sort_order: number;
  is_active: number;
}

export interface MenuVariant {
  id: number;
  menu_id: number;
  label: string;
  price: number;
  is_active: number;
  sort_order: number;
}

export interface CatalogMenu {
  id: number;
  category_id: number;
  name: string;
  description: string;
  image_data: string;
  has_sauce_option: boolean;
  sauce_options: string[];
  is_ready_available: boolean;
  is_po_available: boolean;
  is_active: boolean;
  sort_order: number;
  variants: MenuVariant[];
  avg_rating: number | null;
  rating_count: number;
  total_qty: number;
  best_seller_score: number;
  is_best_seller: boolean;
}

export interface CatalogAddon {
  id: number;
  name: string;
  price: number;
  requires_note: boolean;
  applicable_category_ids: number[] | null;
  is_active: boolean;
  sort_order: number;
}

export interface BatchPo {
  id: number;
  name: string;
  batch_date: string;
  status: 'open' | 'closed';
  notes: string;
}

export interface PublicCatalogResponse {
  store: StoreProfile;
  ready_open: boolean;
  open_batches: BatchPo[];
  categories: Category[];
  menus: CatalogMenu[];
  addons: CatalogAddon[];
}

export interface CartAddon {
  addon_id: number;
  name: string;
  price: number;
  qty: number;
  note: string;
}

export interface CartItem {
  key: string;
  menu_id: number;
  menu_name: string;
  variant_id: number;
  variant_label: string;
  unit_price: number;
  qty: number;
  sauce_choice: string;
  addons: CartAddon[];
}

export interface PublicTrackingResponse {
  code: string;
  order_type: 'ready' | 'po';
  batch_name: string | null;
  status: 'baru' | 'disiapkan' | 'selesai' | 'dibatalkan';
  payment_status: 'unpaid' | 'dp' | 'paid';
  subtotal_amount: number;
  delivery_fee: number;
  total_amount: number;
  paid_amount: number;
  delivery_type: 'pickup' | 'delivery';
  customer_name: string;
  customer_wa_masked: string;
  created_at: string;
  items: Array<{
    menu_id: number | null;
    menu_name: string;
    variant_label: string;
    qty: number;
    sauce_choice: string;
    addons: Array<{ name: string; price: number; qty: number; note: string }>;
    subtotal: number;
  }>;
  can_rate: boolean;
  rated_menu_ids: number[];
}

export interface AuthUser {
  id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'kasir';
}
