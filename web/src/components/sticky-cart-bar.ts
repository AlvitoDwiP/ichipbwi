import { calcCartTotal, loadCart } from '../lib/cart.ts';
import { formatRupiah } from '../lib/format.ts';
import { navigate } from '../router.ts';

export function syncStickyCartBar(): void {
  const cart = loadCart();
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const cartTotal = calcCartTotal(cart);

  const existing = document.querySelector<HTMLButtonElement>('.floating-cart-bar');
  if (cartCount <= 0) {
    existing?.remove();
    return;
  }

  const labelHtml = `
    <span style="display:inline-flex;align-items:center;gap:8px;">
      <span style="background:rgba(255,255,255,0.2);padding:2px 9px;border-radius:999px;font-size:12px;" class="mono">${cartCount}</span>
      <span>Lihat Keranjang</span>
    </span>
    <span class="mono">${formatRupiah(cartTotal)} →</span>
  `;

  if (existing) {
    existing.innerHTML = labelHtml;
    return;
  }

  const bar = document.createElement('button');
  bar.type = 'button';
  bar.className = 'floating-cart-bar';
  bar.innerHTML = labelHtml;
  bar.addEventListener('click', () => navigate('/keranjang'));
  document.body.appendChild(bar);
}
