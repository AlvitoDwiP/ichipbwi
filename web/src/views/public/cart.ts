import type { PublicCatalogResponse } from '../../lib/types.ts';
import { apiFetch } from '../../lib/api.ts';
import {
  calcCartItemSubtotal,
  calcCartTotal,
  clearCart,
  clearCheckoutDraft,
  loadCart,
  loadCheckoutDraft,
  saveCheckoutDraft,
  saveLastOrderCode,
  updateCartQty,
} from '../../lib/cart.ts';
import { esc, formatRupiah } from '../../lib/format.ts';
import { attachSwipeToDismiss } from '../../lib/gestures.ts';
import { runMorphButton } from '../../lib/morph-button.ts';
import { buildPublicBookingWaUrl } from '../../lib/wa-templates.ts';
import { showToast } from '../../components/toast.ts';
import { navigate } from '../../router.ts';

export function renderPublicCart(
  container: HTMLElement,
  catalog: PublicCatalogResponse,
  onCartUpdated: () => void
): void {
  const saved = loadCheckoutDraft();
  let orderType: 'ready' | 'po' =
    saved.orderType === 'po' && catalog.open_batches.length > 0
      ? 'po'
      : saved.orderType === 'ready' && catalog.ready_open
        ? 'ready'
        : catalog.ready_open
          ? 'ready'
          : 'po';
  let selectedBatchId: number | null =
    saved.selectedBatchId && catalog.open_batches.some((b) => b.id === saved.selectedBatchId)
      ? saved.selectedBatchId
      : (catalog.open_batches[0]?.id ?? null);
  let deliveryType: 'pickup' | 'delivery' = saved.deliveryType === 'delivery' ? 'delivery' : 'pickup';
  let customerName = saved.customerName || '';
  let customerWa = saved.customerWa || '';
  let deliveryAddress = saved.deliveryAddress || '';
  let notes = saved.notes || '';
  let submittedResult: { code: string; waUrl: string; total: number } | null = null;
  let isSubmitting = false;

  const persistDraft = (): void => {
    saveCheckoutDraft({
      orderType,
      selectedBatchId,
      deliveryType,
      customerName,
      customerWa,
      deliveryAddress,
      notes,
    });
  };

  const render = (): void => {
    if (submittedResult) {
      container.innerHTML = `
        <div class="card" style="text-align:center;padding:24px 18px;">
          <div class="tag tag-green" style="margin-bottom:10px;">Pesanan Tersimpan</div>
          <h1 style="margin:0 0 8px;font-size:22px;font-weight:800;">Kode Lacak Kamu</h1>
          <div class="mono" style="font-size:20px;font-weight:800;color:var(--brand-maroon);background:var(--brand-maroon-soft);padding:12px;border-radius:14px;margin-bottom:10px;">
            ${esc(submittedResult.code)}
          </div>
          <p style="font-size:13px;color:var(--ink-secondary);margin:0 0 18px;">
            Total estimasi <strong class="price-text">${formatRupiah(submittedResult.total)}</strong>.
            Klik tombol di bawah untuk kirim konfirmasi pesanan ke WhatsApp <strong>ichip</strong>.
          </p>
          <a class="btn-green" href="${esc(submittedResult.waUrl)}" target="_blank" rel="noopener noreferrer" style="margin-bottom:10px;">
            Konfirmasi ke WhatsApp ichip
          </a>
          <button type="button" class="btn-secondary" style="width:100%;" id="go-track-btn">
            Pantau Status Pesanan
          </button>
        </div>
      `;
      container.querySelector('#go-track-btn')?.addEventListener('click', () => {
        navigate(`/pantau?code=${encodeURIComponent(submittedResult!.code)}`);
      });
      return;
    }

    const cart = loadCart();
    if (cart.length === 0) {
      container.innerHTML = `
        <h1 class="hero-headline" style="font-size:26px;">Keranjang</h1>
        <div class="card empty-state">
          <p style="margin:0 0 14px;font-weight:600;">Keranjang masih kosong.</p>
          <button type="button" class="btn-primary" id="browse-menu-btn">Lihat Menu ichip</button>
        </div>
      `;
      container.querySelector('#browse-menu-btn')?.addEventListener('click', () => navigate('/menu'));
      return;
    }

    const total = calcCartTotal(cart);
    const hasOpenPo = catalog.open_batches.length > 0;
    const canSubmitSession =
      (orderType === 'ready' && catalog.ready_open) || (orderType === 'po' && hasOpenPo && selectedBatchId !== null);

    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px;">
        <h1 class="hero-headline" style="font-size:26px;margin:0;">Keranjang</h1>
        <span style="font-size:11px;color:var(--ink-secondary);">Geser kiri item untuk hapus</span>
      </div>

      <div style="margin-bottom:10px;">
        ${cart
          .map((item) => {
            const sub = calcCartItemSubtotal(item);
            const addonsTxt = item.addons
              .map((a) => `${a.name} x${a.qty}${a.note ? ` ("${a.note}")` : ''}`)
              .join(', ');
            return `
              <div class="swipe-row" data-swipe-key="${esc(item.key)}">
                <div class="swipe-bg">Hapus</div>
                <div class="menu-row-card swipe-front no-enter-anim">
                  <div class="menu-row-info">
                    <div class="menu-row-title">${esc(item.menu_name)} <span style="font-weight:500;color:var(--ink-secondary);">(${esc(item.variant_label)})</span></div>
                    <div class="menu-row-desc">
                      ${item.sauce_choice ? `Saos: ${esc(item.sauce_choice)}` : ''}
                      ${addonsTxt ? `${item.sauce_choice ? ' · ' : ''}${esc(addonsTxt)}` : ''}
                    </div>
                    <div class="price-text">${formatRupiah(sub)}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <button type="button" class="icon-btn" style="width:34px;height:34px;" data-dec="${esc(item.key)}">−</button>
                    <span class="mono" style="min-width:20px;text-align:center;font-weight:700;">${item.qty}</span>
                    <button type="button" class="icon-btn" style="width:34px;height:34px;" data-inc="${esc(item.key)}">+</button>
                  </div>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>

      <button type="button" class="add-more-btn" id="add-more-menu-btn">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
        <span>Tambah menu lain</span>
      </button>

      <form class="card no-enter-anim" id="checkout-form">
        <div class="field">
          <label>Pilih Sesi Pesanan</label>
          <div class="option-grid">
            <button type="button" class="option-pill ${orderType === 'ready' ? 'selected' : ''}" id="sess-ready" ${catalog.ready_open ? '' : 'disabled'}>
              Ready Hari Ini ${catalog.ready_open ? '' : '(Tutup)'}
            </button>
            <button type="button" class="option-pill ${orderType === 'po' ? 'selected' : ''}" id="sess-po" ${hasOpenPo ? '' : 'disabled'}>
              Batch PO ${hasOpenPo ? '' : '(Belum Ada)'}
            </button>
          </div>
        </div>

        ${
          orderType === 'po' && hasOpenPo
            ? `
          <div class="field">
            <label for="po-batch">Pilih Batch PO</label>
            <select class="select" id="po-batch">
              ${catalog.open_batches
                .map(
                  (b) =>
                    `<option value="${b.id}" ${b.id === selectedBatchId ? 'selected' : ''}>${esc(b.name)} (${esc(b.batch_date)})</option>`
                )
                .join('')}
            </select>
          </div>`
            : ''
        }

        <div class="field">
          <label for="cust-name">Nama Kamu</label>
          <input class="input" id="cust-name" required placeholder="Contoh: Rina" value="${esc(customerName)}" />
        </div>

        <div class="field">
          <label for="cust-wa">Nomor WhatsApp</label>
          <input class="input" id="cust-wa" required inputmode="tel" placeholder="0812xxxxxxxx" value="${esc(customerWa)}" />
        </div>

        <div class="field">
          <label>Pengambilan</label>
          <div class="segmented-switch ${deliveryType === 'delivery' ? 'is-right' : ''}" id="delivery-switch" role="tablist">
            <span class="segmented-thumb" aria-hidden="true"></span>
            <button type="button" class="segmented-opt ${deliveryType === 'pickup' ? 'active' : ''}" id="del-pickup" role="tab" aria-selected="${deliveryType === 'pickup'}">Ambil Sendiri</button>
            <button type="button" class="segmented-opt ${deliveryType === 'delivery' ? 'active' : ''}" id="del-delivery" role="tab" aria-selected="${deliveryType === 'delivery'}">Diantar</button>
          </div>
        </div>

        <div class="collapse-wrap ${deliveryType === 'pickup' ? 'expanded' : ''}" id="pickup-info-wrap">
          <div class="collapse-inner">
            <p style="font-size:12px;color:var(--ink-secondary);margin:0 0 12px;">
              Lokasi ambil: <strong>${esc(catalog.store.address)}</strong>
            </p>
          </div>
        </div>

        <div class="collapse-wrap ${deliveryType === 'delivery' ? 'expanded' : ''}" id="delivery-addr-wrap">
          <div class="collapse-inner">
            <div class="field" style="margin-top:2px;">
              <label for="cust-addr">Alamat Antar (Ongkir diinfokan di WA)</label>
              <textarea class="textarea" id="cust-addr" ${deliveryType === 'delivery' ? 'required' : ''} placeholder="Tulis alamat lengkap / patokan">${esc(deliveryAddress)}</textarea>
            </div>
          </div>
        </div>

        <div class="field">
          <label for="cust-notes">Catatan Tambahan (Opsional)</label>
          <input class="input" id="cust-notes" placeholder="Misal: ambil jam 4 sore" value="${esc(notes)}" />
        </div>

        <button type="submit" class="btn-primary" id="submit-order-btn" ${isSubmitting || !canSubmitSession ? 'disabled' : ''}>
          <span>${isSubmitting ? 'Menyimpan Pesanan...' : 'Pesan & Lanjut ke WA'}</span>
          <span class="mono">${formatRupiah(total)}</span>
        </button>
      </form>
    `;

    container.querySelectorAll<HTMLElement>('.swipe-row').forEach((row) => {
      const front = row.querySelector<HTMLElement>('.swipe-front');
      const key = row.dataset.swipeKey;
      if (front && key) {
        attachSwipeToDismiss(row, front, () => {
          updateCartQty(key, -9999);
          showToast('Item dihapus dari keranjang');
          onCartUpdated();
          render();
        });
      }
    });

    container.querySelectorAll<HTMLButtonElement>('[data-dec]').forEach((b) => {
      b.addEventListener('click', () => {
        updateCartQty(b.dataset.dec!, -1);
        onCartUpdated();
        render();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-inc]').forEach((b) => {
      b.addEventListener('click', () => {
        updateCartQty(b.dataset.inc!, 1);
        onCartUpdated();
        render();
      });
    });

    container.querySelector('#sess-ready')?.addEventListener('click', () => {
      syncInputs();
      orderType = 'ready';
      persistDraft();
      render();
    });
    container.querySelector('#sess-po')?.addEventListener('click', () => {
      syncInputs();
      orderType = 'po';
      persistDraft();
      render();
    });
    container.querySelector<HTMLSelectElement>('#po-batch')?.addEventListener('change', (e) => {
      selectedBatchId = Number((e.target as HTMLSelectElement).value);
      persistDraft();
    });
    container.querySelector('#add-more-menu-btn')?.addEventListener('click', () => {
      syncInputs();
      persistDraft();
      navigate('/menu');
    });

    const applyDeliveryToggle = (next: 'pickup' | 'delivery'): void => {
      deliveryType = next;
      const sw = container.querySelector('#delivery-switch');
      const pickupBtn = container.querySelector('#del-pickup');
      const deliveryBtn = container.querySelector('#del-delivery');
      const pickupWrap = container.querySelector('#pickup-info-wrap');
      const addrWrap = container.querySelector('#delivery-addr-wrap');
      const addrInput = container.querySelector<HTMLTextAreaElement>('#cust-addr');

      sw?.classList.toggle('is-right', next === 'delivery');
      pickupBtn?.classList.toggle('active', next === 'pickup');
      deliveryBtn?.classList.toggle('active', next === 'delivery');
      pickupBtn?.setAttribute('aria-selected', String(next === 'pickup'));
      deliveryBtn?.setAttribute('aria-selected', String(next === 'delivery'));
      pickupWrap?.classList.toggle('expanded', next === 'pickup');
      addrWrap?.classList.toggle('expanded', next === 'delivery');
      if (addrInput) addrInput.required = next === 'delivery';
      persistDraft();
    };

    container.querySelector('#del-pickup')?.addEventListener('click', () => applyDeliveryToggle('pickup'));
    container.querySelector('#del-delivery')?.addEventListener('click', () => applyDeliveryToggle('delivery'));

    const syncInputs = (): void => {
      customerName = (container.querySelector<HTMLInputElement>('#cust-name')?.value || '').trim();
      customerWa = (container.querySelector<HTMLInputElement>('#cust-wa')?.value || '').trim();
      deliveryAddress = (container.querySelector<HTMLTextAreaElement>('#cust-addr')?.value || '').trim();
      notes = (container.querySelector<HTMLInputElement>('#cust-notes')?.value || '').trim();
    };

    ['#cust-name', '#cust-wa', '#cust-addr', '#cust-notes'].forEach((sel) => {
      container.querySelector(sel)?.addEventListener('input', () => {
        customerName = container.querySelector<HTMLInputElement>('#cust-name')?.value || '';
        customerWa = container.querySelector<HTMLInputElement>('#cust-wa')?.value || '';
        deliveryAddress = container.querySelector<HTMLTextAreaElement>('#cust-addr')?.value || '';
        notes = container.querySelector<HTMLInputElement>('#cust-notes')?.value || '';
        persistDraft();
      });
    });

    container.querySelector<HTMLFormElement>('#checkout-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isSubmitting) return;
      const btn = container.querySelector<HTMLButtonElement>('#submit-order-btn');
      if (!btn) return;
      syncInputs();
      isSubmitting = true;

      try {
        const currentCart = loadCart();
        const res = await runMorphButton(
          btn,
          () =>
            apiFetch<{ code: string; total_amount: number; tracking_url: string }>('/api/public/orders', {
              method: 'POST',
              body: JSON.stringify({
                order_type: orderType,
                batch_id: orderType === 'po' ? selectedBatchId : null,
                customer_name: customerName,
                customer_wa: customerWa,
                delivery_type: deliveryType,
                delivery_address: deliveryAddress,
                notes,
                items: currentCart.map((i) => ({
                  menu_id: i.menu_id,
                  variant_id: i.variant_id,
                  qty: i.qty,
                  sauce_choice: i.sauce_choice,
                  addons: i.addons.map((a) => ({
                    addon_id: a.addon_id,
                    qty: a.qty,
                    note: a.note,
                  })),
                })),
              }),
            }),
          'Pesanan Terkirim!'
        );

        const batchName = catalog.open_batches.find((b) => b.id === selectedBatchId)?.name;
        const sessionLabel = orderType === 'po' && batchName ? `PO ${batchName}` : 'Ready Hari Ini';
        const fullTrackUrl = `${window.location.origin}${res.tracking_url}`;

        const waUrl = buildPublicBookingWaUrl({
          storeWa: catalog.store.wa_number || '6281808123414',
          code: res.code,
          customerName,
          sessionLabel,
          deliveryType,
          deliveryAddress,
          notes,
          items: currentCart.map((i) => ({
            menu_name: i.menu_name,
            variant_label: i.variant_label,
            qty: i.qty,
            sauce_choice: i.sauce_choice,
            addons: i.addons,
            subtotal: calcCartItemSubtotal(i),
          })),
          totalAmount: res.total_amount,
          trackingUrl: fullTrackUrl,
        });

        saveLastOrderCode(res.code);
        customerName = '';
        customerWa = '';
        deliveryAddress = '';
        notes = '';
        deliveryType = 'pickup';
        clearCheckoutDraft();
        clearCart();
        onCartUpdated();
        submittedResult = { code: res.code, waUrl, total: res.total_amount };
        isSubmitting = false;
        render();
      } catch (err) {
        isSubmitting = false;
        showToast(err instanceof Error ? err.message : 'Gagal membuat pesanan');
      }
    });
  };

  render();
}
