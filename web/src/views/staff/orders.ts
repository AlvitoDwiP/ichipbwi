import type { AuthUser, PublicCatalogResponse } from '../../lib/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { esc, formatRupiah, paymentLabel, statusLabel } from '../../lib/format.ts';
import { attachPullToRefresh, attachSheetDrag, skeletonCardsHtml } from '../../lib/gestures.ts';
import { runMorphButton } from '../../lib/morph-button.ts';
import { buildStaffReplyWaUrl } from '../../lib/wa-templates.ts';
import { openChatbotDrawer } from '../../components/chatbot-fab.ts';
import { openOrderEditorSheet } from '../../components/order-editor-sheet.ts';
import { showToast } from '../../components/toast.ts';

interface StaffOrder {
  id: number;
  code: string;
  order_type: 'ready' | 'po';
  batch_id: number | null;
  batch_name: string | null;
  customer_name: string;
  customer_wa: string;
  delivery_type: 'pickup' | 'delivery';
  delivery_address: string;
  delivery_fee: number;
  notes: string;
  status: 'baru' | 'disiapkan' | 'selesai' | 'dibatalkan';
  subtotal_amount: number;
  total_amount: number;
  paid_amount: number;
  payment_status: 'unpaid' | 'dp' | 'paid';
  items: Array<{
    menu_id: number | null;
    menu_name: string;
    variant_label: string;
    qty: number;
    sauce_choice: string;
    addons: Array<{ name: string; qty: number; note: string }>;
    subtotal: number;
  }>;
}

export function renderStaffOrders(
  container: HTMLElement,
  user: AuthUser,
  catalog: PublicCatalogResponse
): void {
  let activeFilter = 'aktif';
  let searchQ = '';
  let orders: StaffOrder[] = [];
  let loading = true;

  const loadOrders = async (): Promise<void> => {
    loading = true;
    render();
    const params = new URLSearchParams();
    if (activeFilter === 'belum_lunas') {
      params.set('payment_status', 'belum_lunas');
    } else if (activeFilter !== 'semua') {
      params.set('status', activeFilter);
    }
    if (searchQ.trim()) params.set('q', searchQ.trim());

    try {
      const res = await apiFetch<{ orders: StaffOrder[] }>(`/api/staff/orders?${params.toString()}`);
      orders = res.orders;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat pesanan');
    } finally {
      loading = false;
      render();
    }
  };

  const openPaymentPrompt = (order: StaffOrder): void => {
    const remaining = Math.max(0, order.total_amount - order.paid_amount);
    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop';
    backdrop.innerHTML = `
      <div class="sheet-panel">
        <div class="sheet-handle"></div>
        <h3 style="margin:0 0 6px;font-size:18px;font-weight:800;">Catat Pembayaran</h3>
        <p style="margin:0 0 12px;font-size:13px;color:var(--ink-secondary);">
          ${esc(order.customer_name)} · Sisa tagihan <strong class="price-text">${formatRupiah(remaining)}</strong>
        </p>
        <form id="pay-form">
          <div class="field">
            <label>Nominal Bayar (Rp)</label>
            <input class="input mono" id="pay-amt" type="number" min="1" required value="${remaining}" />
          </div>
          <div class="field">
            <label>Metode</label>
            <select class="select" id="pay-method">
              <option value="tunai">Tunai</option>
              <option value="transfer">Transfer</option>
              <option value="qris">QRIS</option>
            </select>
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn-secondary" id="pay-cancel" style="flex:1;">Batal</button>
            <button type="submit" class="btn-primary" id="pay-submit-btn" style="flex:1.4;">Simpan Bayar</button>
          </div>
        </form>
      </div>
    `;
    const panel = backdrop.querySelector<HTMLElement>('.sheet-panel')!;
    const closeSheet = attachSheetDrag(backdrop, panel);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeSheet();
    });
    backdrop.querySelector('#pay-cancel')?.addEventListener('click', () => closeSheet());
    backdrop.querySelector<HTMLFormElement>('#pay-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = backdrop.querySelector<HTMLButtonElement>('#pay-submit-btn');
      if (!btn) return;
      const amount = Number(backdrop.querySelector<HTMLInputElement>('#pay-amt')?.value || 0);
      const method = backdrop.querySelector<HTMLSelectElement>('#pay-method')?.value || 'tunai';
      try {
        await runMorphButton(
          btn,
          () =>
            apiFetch(`/api/staff/orders/${order.id}/payments`, {
              method: 'POST',
              body: JSON.stringify({ amount, method }),
            }),
          'Pembayaran Tercatat!'
        );
        closeSheet();
        void loadOrders();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal catat pembayaran');
      }
    });
    document.body.appendChild(backdrop);
  };

  const render = (): void => {
    const filters = [
      { id: 'aktif', label: 'Aktif' },
      { id: 'semua', label: 'Semua' },
      { id: 'baru', label: 'Baru' },
      { id: 'disiapkan', label: 'Disiapkan' },
      { id: 'selesai', label: 'Selesai' },
      { id: 'belum_lunas', label: 'Belum Lunas' },
      { id: 'dibatalkan', label: 'Batal' },
    ];

    document.querySelector('.fab-primary')?.remove();
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'fab-primary';
    fab.textContent = '+ Order';
    fab.addEventListener('click', () => {
      openOrderEditorSheet(catalog, 'manual', null, () => void loadOrders());
    });
    document.body.appendChild(fab);

    container.innerHTML = `
      <div class="sticky-top">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h1 class="hero-headline" style="font-size:22px;margin:0;">Pesanan <span class="mono" style="font-size:14px;color:var(--ink-secondary);font-weight:700;">(${orders.length})</span></h1>
          <button type="button" class="icon-btn" style="width:36px;height:36px;font-weight:800;color:var(--brand-maroon);" id="ord-help-btn" aria-label="Bantuan">?</button>
        </div>

        <div class="field" style="margin-bottom:8px;">
          <input class="input" id="ord-search" placeholder="Cari nama, kode DSM, atau WA..." value="${esc(searchQ)}" style="min-height:40px;" />
        </div>

        <div class="pill-row" style="margin-bottom:0;">
          ${filters
            .map(
              (f) =>
                `<button type="button" class="pill ${activeFilter === f.id ? 'active' : ''}" data-filter="${f.id}">${f.label}</button>`
            )
            .join('')}
        </div>
      </div>

      ${
        loading
          ? skeletonCardsHtml(3)
          : orders.length === 0
            ? `<div class="card empty-state">Tidak ada pesanan pada filter ini.</div>`
            : `<div class="orders-grid">${orders
                .map((o) => {
                  const nextStatus = o.status === 'baru' ? 'disiapkan' : o.status === 'disiapkan' ? 'selesai' : null;
                  const nextLabel = nextStatus === 'disiapkan' ? 'Siapkan' : nextStatus === 'selesai' ? 'Selesai' : '';
                  const waUrl = o.customer_wa
                    ? buildStaffReplyWaUrl({
                        customerWa: o.customer_wa,
                        code: o.code,
                        customerName: o.customer_name,
                        status: o.status,
                        subtotalAmount: o.subtotal_amount,
                        deliveryFee: o.delivery_fee,
                        totalAmount: o.total_amount,
                        paidAmount: o.paid_amount,
                        paymentStatus: o.payment_status,
                        trackingUrl: `${window.location.origin}/pantau?code=${encodeURIComponent(o.code)}`,
                      })
                    : '';

                  return `
                    <article class="card order-card-compact">
                      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;margin-bottom:6px;">
                        <div style="min-width:0;">
                          <div style="font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(o.customer_name)}</div>
                          <div class="mono" style="font-size:10.5px;color:var(--ink-secondary);">${esc(o.code)}</div>
                        </div>
                        <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;flex-shrink:0;">
                          <span class="tag tag-${esc(o.status)}">${esc(statusLabel(o.status))}</span>
                          <span class="tag ${o.order_type === 'po' ? 'tag-maroon' : 'tag-green'}">
                            ${o.order_type === 'po' ? `PO ${esc(o.batch_name || '')}` : 'Ready'}
                          </span>
                        </div>
                      </div>

                      <div style="font-size:12px;line-height:1.4;margin-bottom:6px;">
                        ${o.items
                          .map(
                            (it) =>
                              `<div>• <strong>${esc(it.menu_name)}</strong> (${esc(it.variant_label)}) ×${it.qty}${it.sauce_choice ? ` · ${esc(it.sauce_choice)}` : ''}</div>`
                          )
                          .join('')}
                        ${o.delivery_type === 'delivery' ? `<div style="font-size:11px;color:var(--ink-secondary);margin-top:2px;">Antar: ${esc(o.delivery_address || '-')} (Ongkir ${formatRupiah(o.delivery_fee)})</div>` : ''}
                        ${o.notes ? `<div style="font-size:11px;color:var(--ink-secondary);">Catatan: ${esc(o.notes)}</div>` : ''}
                      </div>

                      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                        <span class="price-text" style="font-size:14px;">${formatRupiah(o.total_amount)}</span>
                        <span class="tag ${o.payment_status === 'paid' ? 'tag-green' : 'tag-baru'}">
                          ${esc(paymentLabel(o.payment_status))}${o.payment_status !== 'paid' ? ` · -${formatRupiah(Math.max(0, o.total_amount - o.paid_amount))}` : ''}
                        </span>
                      </div>

                      <div style="display:flex;gap:5px;flex-wrap:wrap;">
                        ${nextStatus ? `<button type="button" class="btn-sm btn-sm-maroon" data-advance="${o.id}" data-next="${nextStatus}">${nextLabel}</button>` : ''}
                        ${o.status !== 'dibatalkan' && o.payment_status !== 'paid' ? `<button type="button" class="btn-sm btn-sm-green" data-pay="${o.id}">+ Bayar</button>` : ''}
                        ${o.status !== 'dibatalkan' ? `<button type="button" class="btn-sm" data-edit="${o.id}">Edit</button>` : ''}
                        ${waUrl ? `<a class="btn-sm" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer">WA</a>` : ''}
                        ${o.status !== 'dibatalkan' ? `<button type="button" class="btn-sm" data-cancel="${o.id}">Batal</button>` : ''}
                        ${user.role === 'admin' ? `<button type="button" class="btn-sm" style="color:var(--brand-maroon);" data-del="${o.id}">Hapus</button>` : ''}
                      </div>
                    </article>
                  `;
                })
                .join('')}</div>`
      }
    `;

    container.querySelector('#ord-help-btn')?.addEventListener('click', () => openChatbotDrawer(user.role));

    const searchInput = container.querySelector<HTMLInputElement>('#ord-search');
    searchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        searchQ = searchInput.value;
        void loadOrders();
      }
    });

    container.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        activeFilter = b.dataset.filter || 'aktif';
        void loadOrders();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-advance]').forEach((b) => {
      b.addEventListener('click', async () => {
        const id = Number(b.dataset.advance);
        const next = b.dataset.next!;
        b.disabled = true;
        try {
          await apiFetch(`/api/staff/orders/${id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: next }),
          });
          showToast(`Status diubah ke ${statusLabel(next)}`);
          void loadOrders();
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Gagal ubah status');
          b.disabled = false;
        }
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-pay]').forEach((b) => {
      b.addEventListener('click', () => {
        const order = orders.find((x) => x.id === Number(b.dataset.pay));
        if (order) openPaymentPrompt(order);
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-edit]').forEach((b) => {
      b.addEventListener('click', () => {
        const order = orders.find((x) => x.id === Number(b.dataset.edit));
        if (!order) return;
        const editableItems = order.items
          .map((it) => {
            const m = catalog.menus.find((x) => x.id === it.menu_id) || catalog.menus[0];
            const v = m?.variants.find((x) => x.label === it.variant_label) || m?.variants[0];
            return {
              menu_id: m?.id || 1,
              variant_id: v?.id || 1,
              qty: it.qty,
              sauce_choice: it.sauce_choice,
              addons: [],
            };
          });
        openOrderEditorSheet(
          catalog,
          'edit',
          {
            id: order.id,
            order_type: order.order_type,
            batch_id: order.batch_id,
            customer_name: order.customer_name,
            customer_wa: order.customer_wa,
            delivery_type: order.delivery_type,
            delivery_address: order.delivery_address,
            delivery_fee: order.delivery_fee,
            notes: order.notes,
            items: editableItems,
          },
          () => void loadOrders()
        );
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-cancel]').forEach((b) => {
      b.addEventListener('click', async () => {
        const reason = window.prompt('Alasan pembatalan order:');
        if (reason === null) return;
        try {
          await apiFetch(`/api/staff/orders/${b.dataset.cancel}/cancel`, {
            method: 'POST',
            body: JSON.stringify({ reason }),
          });
          showToast('Order dibatalkan');
          void loadOrders();
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Gagal membatalkan');
        }
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!window.confirm('Hapus permanen order ini?')) return;
        try {
          await apiFetch(`/api/admin/orders/${b.dataset.del}`, { method: 'DELETE' });
          showToast('Order dihapus permanen');
          void loadOrders();
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Gagal menghapus');
        }
      });
    });
  };

  render();
  attachPullToRefresh(() => loadOrders());
  void loadOrders();
}
