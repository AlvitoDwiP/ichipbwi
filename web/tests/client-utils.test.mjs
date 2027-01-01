import test from 'node:test';
import assert from 'node:assert/strict';

import { esc, formatRupiah } from '../src/lib/format.ts';
import { calcCartTotal } from '../src/lib/cart.ts';
import { buildPublicBookingWaUrl, buildStaffReplyWaUrl } from '../src/lib/wa-templates.ts';

test('esc escapes HTML special characters to prevent XSS', () => {
  assert.equal(
    esc('<script>alert("x" & \'y\')</script>'),
    '&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;'
  );
  assert.equal(formatRupiah(25000), 'Rp25.000');
});

test('calcCartTotal sums item variants and multi-qty addons', () => {
  const total = calcCartTotal([
    {
      key: '1-1',
      menu_id: 1,
      menu_name: 'Mentai',
      variant_id: 1,
      variant_label: 'Isi 6',
      unit_price: 25000,
      qty: 2,
      sauce_choice: 'Chili Oil',
      addons: [
        { addon_id: 1, name: 'Extra Saos', price: 2000, qty: 2, note: '' },
        { addon_id: 3, name: 'Huruf Keju', price: 5000, qty: 1, note: 'HBD RINA' },
      ],
    },
  ]);
  assert.equal(total, 59000);
});

test('buildPublicBookingWaUrl includes order code, items, sauce, Huruf Keju note, and tracking URL', () => {
  const url = buildPublicBookingWaUrl({
    storeWa: '6281808123414',
    code: 'DSM-270101-001-K7P2',
    customerName: 'Budi',
    sessionLabel: 'Ready Hari Ini',
    deliveryType: 'delivery',
    deliveryAddress: 'Kesilir Utara',
    items: [
      {
        menu_name: 'Mentai',
        variant_label: 'Isi 6',
        qty: 2,
        sauce_choice: 'Chili Oil',
        addons: [{ name: 'Huruf Keju', qty: 1, note: 'HBD RINA' }],
        subtotal: 55000,
      },
    ],
    totalAmount: 55000,
    trackingUrl: 'https://ichip.workers.dev/pantau?code=DSM-270101-001-K7P2',
  });
  assert.ok(url.startsWith('https://wa.me/6281808123414?text='));
  const decoded = decodeURIComponent(url.split('text=')[1]);
  assert.ok(decoded.includes('DSM-270101-001-K7P2'));
  assert.ok(decoded.includes('Mentai (Isi 6) x2'));
  assert.ok(decoded.includes('Chili Oil'));
  assert.ok(decoded.includes('HBD RINA'));
  assert.ok(decoded.includes('/pantau?code=DSM-270101-001-K7P2'));
});

test('buildStaffReplyWaUrl includes delivery fee, payment status, and tracking link', () => {
  const url = buildStaffReplyWaUrl({
    customerWa: '081234567890',
    code: 'DSM-270101-002-A1B2',
    customerName: 'Sari',
    status: 'disiapkan',
    subtotalAmount: 45000,
    deliveryFee: 5000,
    totalAmount: 50000,
    paidAmount: 20000,
    paymentStatus: 'dp',
    trackingUrl: 'https://ichip.workers.dev/pantau?code=DSM-270101-002-A1B2',
  });
  assert.ok(url.startsWith('https://wa.me/6281234567890?text='));
  const decoded = decodeURIComponent(url.split('text=')[1]);
  assert.ok(decoded.includes('Rp5.000'));
  assert.ok(decoded.includes('Rp50.000'));
  assert.ok(decoded.includes('Sisa'));
  assert.ok(decoded.includes('/pantau?code=DSM-270101-002-A1B2'));
});
