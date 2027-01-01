import { formatRupiah, normalizeWaForLink, paymentLabel, statusLabel } from './format.ts';

export interface PublicWaBookingInput {
  storeWa: string;
  code: string;
  customerName: string;
  sessionLabel: string;
  deliveryType: 'pickup' | 'delivery';
  deliveryAddress?: string;
  notes?: string;
  items: Array<{
    menu_name: string;
    variant_label: string;
    qty: number;
    sauce_choice?: string;
    addons?: Array<{ name: string; qty: number; note?: string }>;
    subtotal: number;
  }>;
  totalAmount: number;
  trackingUrl: string;
}

export function buildPublicBookingWaUrl(input: PublicWaBookingInput): string {
  const wa = normalizeWaForLink(input.storeWa);
  const itemLines = input.items.map((it) => {
    const sauce = it.sauce_choice ? ` | Saos: ${it.sauce_choice}` : '';
    const addons =
      it.addons && it.addons.length > 0
        ? ` | Add-on: ${it.addons
            .map((a) => `${a.name} x${a.qty}${a.note ? ` ("${a.note}")` : ''}`)
            .join(', ')}`
        : '';
    return `- ${it.menu_name} (${it.variant_label}) x${it.qty}${sauce}${addons} = ${formatRupiah(it.subtotal)}`;
  });

  const deliveryLine =
    input.deliveryType === 'delivery'
      ? `Pengiriman: Diantar (${input.deliveryAddress || '-'})`
      : 'Pengiriman: Ambil Sendiri di ichip Kesilir';

  const lines = [
    `Halo ichip! Saya mau konfirmasi pesanan:`,
    `Kode: *${input.code}*`,
    `Nama: ${input.customerName}`,
    `Sesi: ${input.sessionLabel}`,
    deliveryLine,
    '',
    '*Pesanan:*',
    ...itemLines,
    '',
    `Estimasi Total: *${formatRupiah(input.totalAmount)}*`,
    input.notes ? `Catatan: ${input.notes}` : '',
    `Lacak status: ${input.trackingUrl}`,
  ].filter(Boolean);

  return `https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export interface StaffWaReplyInput {
  customerWa: string;
  code: string;
  customerName: string;
  status: string;
  subtotalAmount: number;
  deliveryFee: number;
  totalAmount: number;
  paidAmount: number;
  paymentStatus: string;
  trackingUrl: string;
}

export function buildStaffReplyWaUrl(input: StaffWaReplyInput): string {
  const wa = normalizeWaForLink(input.customerWa);
  const sisa = Math.max(0, input.totalAmount - input.paidAmount);
  const lines = [
    `Halo Kak ${input.customerName}, ini update pesanan *ichip* kamu:`,
    `Kode: *${input.code}*`,
    `Status: *${statusLabel(input.status)}*`,
    `Subtotal Dimsum: ${formatRupiah(input.subtotalAmount)}`,
    input.deliveryFee > 0 ? `Ongkir: ${formatRupiah(input.deliveryFee)}` : '',
    `Total Tagihan: *${formatRupiah(input.totalAmount)}*`,
    `Pembayaran: ${paymentLabel(input.paymentStatus)}${sisa > 0 ? ` (Sisa ${formatRupiah(sisa)})` : ''}`,
    '',
    `Pantau status & beri rating di sini:`,
    input.trackingUrl,
  ].filter(Boolean);

  return `https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`;
}
