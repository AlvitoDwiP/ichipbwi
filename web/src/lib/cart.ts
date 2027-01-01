import type { CartItem } from './types.ts';

const CART_KEY = 'ichip_cart_v1';
const LAST_CODE_KEY = 'ichip_last_order_code_v1';
const CHECKOUT_DRAFT_KEY = 'ichip_checkout_draft_v1';

export interface CheckoutDraft {
  orderType?: 'ready' | 'po';
  selectedBatchId?: number | null;
  deliveryType?: 'pickup' | 'delivery';
  customerName?: string;
  customerWa?: string;
  deliveryAddress?: string;
  notes?: string;
}

export function loadCheckoutDraft(): CheckoutDraft {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CHECKOUT_DRAFT_KEY);
    return raw ? (JSON.parse(raw) as CheckoutDraft) : {};
  } catch {
    return {};
  }
}

export function saveCheckoutDraft(draft: CheckoutDraft): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(draft));
}

export function clearCheckoutDraft(): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(CHECKOUT_DRAFT_KEY);
}

export function calcCartItemSubtotal(item: CartItem): number {
  const addonsTotal = item.addons.reduce((sum, a) => sum + a.price * a.qty, 0);
  return item.unit_price * item.qty + addonsTotal;
}

export function calcCartTotal(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + calcCartItemSubtotal(item), 0);
}

export function loadCart(): CartItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CART_KEY);
    return raw ? (JSON.parse(raw) as CartItem[]) : [];
  } catch {
    return [];
  }
}

export function saveCart(items: CartItem[]): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(CART_KEY, JSON.stringify(items));
}

export function addToCart(newItem: CartItem): CartItem[] {
  const cart = loadCart();
  const existing = cart.find((i) => i.key === newItem.key);
  if (existing) {
    existing.qty += newItem.qty;
  } else {
    cart.push(newItem);
  }
  saveCart(cart);
  return cart;
}

export function updateCartQty(key: string, delta: number): CartItem[] {
  const cart = loadCart();
  const next = cart
    .map((item) => (item.key === key ? { ...item, qty: item.qty + delta } : item))
    .filter((item) => item.qty > 0);
  saveCart(next);
  return next;
}

export function clearCart(): void {
  saveCart([]);
}

export function saveLastOrderCode(code: string): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(LAST_CODE_KEY, code);
}

export function loadLastOrderCode(): string {
  if (typeof localStorage === 'undefined') return '';
  return localStorage.getItem(LAST_CODE_KEY) || '';
}
