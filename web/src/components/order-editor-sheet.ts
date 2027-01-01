import type { PublicCatalogResponse } from '../lib/types.ts';
import { apiFetch } from '../lib/api.ts';
import { esc, formatRupiah } from '../lib/format.ts';
import { compressImageToWebp } from '../lib/image-webp.ts';
import { attachSheetDrag } from '../lib/gestures.ts';
import { runMorphButton } from '../lib/morph-button.ts';
import { showToast } from './toast.ts';

export interface EditableOrderItem {
  menu_id: number;
  variant_id: number;
  qty: number;
  sauce_choice: string;
  addons: Array<{ addon_id: number; qty: number; note: string }>;
}

export interface EditableOrderSeed {
  id?: number;
  source?: 'admin' | 'scan_wa';
  order_type: 'ready' | 'po';
  batch_id: number | null;
  customer_name: string;
  customer_wa: string;
  delivery_type: 'pickup' | 'delivery';
  delivery_address: string;
  delivery_fee: number;
  notes: string;
  items: EditableOrderItem[];
}

export function openOrderEditorSheet(
  catalog: PublicCatalogResponse,
  mode: 'scan' | 'manual' | 'edit',
  initial: Partial<EditableOrderSeed> | null,
  onSaved: () => void
): void {
  const activeMenus = catalog.menus.filter((m) => m.is_active && m.variants.length > 0);
  const defaultMenu = activeMenus[0];

  let scanMode: 'image' | 'text' = 'image';
  let scanning = false;
  let scanNotice = '';
  let pasteText = '';

  const state: EditableOrderSeed = {
    id: initial?.id,
    source: initial?.source || (mode === 'scan' ? 'scan_wa' : 'admin'),
    order_type: initial?.order_type || 'ready',
    batch_id: initial?.batch_id ?? (catalog.open_batches[0]?.id ?? null),
    customer_name: initial?.customer_name || '',
    customer_wa: initial?.customer_wa || '',
    delivery_type: initial?.delivery_type || 'pickup',
    delivery_address: initial?.delivery_address || '',
    delivery_fee: initial?.delivery_fee || 0,
    notes: initial?.notes || '',
    items:
      initial?.items && initial.items.length > 0
        ? initial.items.map((it) => ({ ...it, addons: [...it.addons] }))
        : defaultMenu
          ? [
              {
                menu_id: defaultMenu.id,
                variant_id: defaultMenu.variants[0].id,
                qty: 1,
                sauce_choice: defaultMenu.sauce_options[0] || '',
                addons: [],
              },
            ]
          : [],
  };

  let initPayment = 0;
  let payMethod: 'tunai' | 'transfer' | 'qris' = 'tunai';
  let saving = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';

  const panel = document.createElement('div');
  panel.className = 'sheet-panel';
  panel.style.maxWidth = '560px';
  backdrop.appendChild(panel);

  const closeSheet = attachSheetDrag(backdrop, panel);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeSheet();
  });

  const calcEstimatedTotal = (): number => {
    let food = 0;
    for (const it of state.items) {
      const m = catalog.menus.find((x) => x.id === it.menu_id);
      const v = m?.variants.find((x) => x.id === it.variant_id);
      food += (v?.price || 0) * Math.max(1, it.qty);
      for (const a of it.addons) {
        const ad = catalog.addons.find((x) => x.id === a.addon_id);
        food += (ad?.price || 0) * a.qty;
      }
    }
    return food + (state.delivery_type === 'delivery' ? Math.max(0, state.delivery_fee) : 0);
  };

  const applyScannedDraft = (draft: {
    customer_name: string;
    customer_wa: string;
    order_type: string;
    delivery_type: string;
    delivery_address: string;
    notes: string;
    items: Array<{
      menu_id: number;
      variant_id: number;
      qty: number;
      sauce_choice: string;
      addons: Array<{ addon_id: number; qty: number; note: string }>;
    }>;
  }): void => {
    if (draft.customer_name) state.customer_name = draft.customer_name;
    if (draft.customer_wa) state.customer_wa = draft.customer_wa;
    state.order_type = draft.order_type === 'po' ? 'po' : 'ready';
    state.delivery_type = draft.delivery_type === 'delivery' ? 'delivery' : 'pickup';
    if (draft.delivery_address) state.delivery_address = draft.delivery_address;
    if (draft.notes) state.notes = draft.notes;
    if (draft.items && draft.items.length > 0) {
      state.items = draft.items.map((it) => ({
        menu_id: it.menu_id,
        variant_id: it.variant_id,
        qty: Math.max(1, it.qty || 1),
        sauce_choice: it.sauce_choice || '',
        addons: (it.addons || []).map((a) => ({
          addon_id: a.addon_id,
          qty: Math.max(1, a.qty || 1),
          note: a.note || '',
        })),
      }));
    }
  };

  const render = (): void => {
    const title =
      mode === 'edit'
        ? 'Edit Pesanan'
        : mode === 'scan'
          ? 'Scan Chat WA → Draft Order'
          : 'Catat Pesanan Manual';

    panel.innerHTML = `
      <div class="sheet-handle"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <h2 style="margin:0;font-size:19px;font-weight:800;">${title}</h2>
        <button type="button" id="close-sheet-btn" class="btn-sm">Tutup</button>
      </div>

      ${
        mode === 'scan'
          ? `
        <div class="card" style="background:var(--brand-maroon-soft);border-color:rgba(142,31,42,.22);margin-bottom:14px;">
          <div style="display:flex;gap:8px;margin-bottom:10px;">
            <button type="button" class="btn-sm ${scanMode === 'image' ? 'btn-sm-maroon' : ''}" id="tab-scan-img">Upload Screenshot WA</button>
            <button type="button" class="btn-sm ${scanMode === 'text' ? 'btn-sm-maroon' : ''}" id="tab-scan-txt">Paste Teks Chat</button>
          </div>
          ${
            scanMode === 'image'
              ? `
            <input type="file" accept="image/*" id="scan-file-input" class="input" style="padding:8px;" ${scanning ? 'disabled' : ''} />
            <div style="font-size:11px;color:var(--ink-secondary);margin-top:6px;">
              Pilih screenshot chat WA pelanggan. Otomatis dikompres & diisi ke draft di bawah.
            </div>`
              : `
            <textarea class="textarea" id="scan-text-input" placeholder="Tempel teks chat pelanggan di sini (misal: kak pesan mentai isi 6 2 box chili oil an budi)">${esc(pasteText)}</textarea>
            <button type="button" class="btn-primary" id="run-text-scan-btn" style="margin-top:8px;min-height:42px;" ${scanning ? 'disabled' : ''}>
              ${scanning ? 'Membaca Chat...' : 'Ekstrak Otomatis ke Draft'}
            </button>`
          }
          ${scanning ? `<div style="margin-top:8px;font-size:12px;font-weight:700;color:var(--brand-maroon);">Memproses chat WA...</div>` : ''}
          ${scanNotice ? `<div style="margin-top:8px;font-size:12px;color:var(--status-baru-fg);background:var(--status-baru-bg);padding:8px 10px;border-radius:10px;">${esc(scanNotice)}</div>` : ''}
        </div>`
          : ''
      }

      <form id="order-editor-form">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div class="field">
            <label>Nama Pelanggan</label>
            <input class="input" id="ed-name" required value="${esc(state.customer_name)}" placeholder="Nama" />
          </div>
          <div class="field">
            <label>No WA (Opsional)</label>
            <input class="input" id="ed-wa" value="${esc(state.customer_wa)}" placeholder="0812..." />
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div class="field">
            <label>Sesi</label>
            <select class="select" id="ed-type">
              <option value="ready" ${state.order_type === 'ready' ? 'selected' : ''}>Ready Hari Ini</option>
              <option value="po" ${state.order_type === 'po' ? 'selected' : ''}>Batch PO</option>
            </select>
          </div>
          <div class="field">
            <label>Pengambilan</label>
            <select class="select" id="ed-del">
              <option value="pickup" ${state.delivery_type === 'pickup' ? 'selected' : ''}>Ambil Sendiri</option>
              <option value="delivery" ${state.delivery_type === 'delivery' ? 'selected' : ''}>Diantar</option>
            </select>
          </div>
        </div>

        ${
          state.order_type === 'po'
            ? `
          <div class="field">
            <label>Pilih Batch PO</label>
            <select class="select" id="ed-batch">
              ${catalog.open_batches
                .map(
                  (b) =>
                    `<option value="${b.id}" ${b.id === state.batch_id ? 'selected' : ''}>${esc(b.name)} (${esc(b.batch_date)})</option>`
                )
                .join('')}
            </select>
          </div>`
            : ''
        }

        ${
          state.delivery_type === 'delivery'
            ? `
          <div style="display:grid;grid-template-columns:1.5fr 1fr;gap:8px;">
            <div class="field">
              <label>Alamat Antar</label>
              <input class="input" id="ed-addr" value="${esc(state.delivery_address)}" placeholder="Alamat" />
            </div>
            <div class="field">
              <label>Ongkir (Rp)</label>
              <input class="input mono" id="ed-fee" type="number" min="0" value="${state.delivery_fee}" />
            </div>
          </div>`
            : ''
        }

        <div class="field">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <label style="margin:0;">Daftar Item</label>
            <button type="button" class="btn-sm btn-sm-maroon" id="add-item-row">+ Tambah Item</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${state.items
              .map((it, idx) => {
                const menu = catalog.menus.find((m) => m.id === it.menu_id) || defaultMenu;
                return `
                  <div style="background:#fff;border:1px solid var(--border-subtle);border-radius:14px;padding:10px;">
                    <div style="display:grid;grid-template-columns:1.3fr 1fr 64px;gap:6px;margin-bottom:6px;">
                      <select class="select" style="min-height:38px;padding:6px;" data-item-menu="${idx}">
                        ${activeMenus
                          .map((m) => `<option value="${m.id}" ${m.id === it.menu_id ? 'selected' : ''}>${esc(m.name)}</option>`)
                          .join('')}
                      </select>
                      <select class="select" style="min-height:38px;padding:6px;" data-item-var="${idx}">
                        ${(menu?.variants || [])
                          .map(
                            (v) =>
                              `<option value="${v.id}" ${v.id === it.variant_id ? 'selected' : ''}>${esc(v.label)} (${formatRupiah(v.price)})</option>`
                          )
                          .join('')}
                      </select>
                      <input class="input mono" style="min-height:38px;padding:6px;" type="number" min="1" value="${it.qty}" data-item-qty="${idx}" />
                    </div>
                    <div style="display:flex;gap:6px;align-items:center;justify-content:space-between;">
                      <select class="select" style="min-height:36px;padding:4px 8px;flex:1;" data-item-sauce="${idx}">
                        <option value="">Tanpa Saos</option>
                        ${(menu?.sauce_options || ['Chili Oil', 'Hot Lava'])
                          .map((s) => `<option value="${esc(s)}" ${s === it.sauce_choice ? 'selected' : ''}>Saos: ${esc(s)}</option>`)
                          .join('')}
                      </select>
                      ${
                        state.items.length > 1
                          ? `<button type="button" class="btn-sm" data-item-del="${idx}">Hapus</button>`
                          : ''
                      }
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="field">
          <label>Catatan Order</label>
          <input class="input" id="ed-notes" value="${esc(state.notes)}" placeholder="Catatan dapur / jam ambil" />
        </div>

        ${
          mode !== 'edit'
            ? `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="field">
              <label>Bayar Awal / DP (Rp)</label>
              <input class="input mono" id="ed-paid" type="number" min="0" value="${initPayment}" />
            </div>
            <div class="field">
              <label>Metode Bayar</label>
              <select class="select" id="ed-method">
                <option value="tunai" ${payMethod === 'tunai' ? 'selected' : ''}>Tunai</option>
                <option value="transfer" ${payMethod === 'transfer' ? 'selected' : ''}>Transfer</option>
                <option value="qris" ${payMethod === 'qris' ? 'selected' : ''}>QRIS</option>
              </select>
            </div>
          </div>`
            : ''
        }

        <button type="submit" class="btn-primary" id="ed-submit-btn" ${saving ? 'disabled' : ''}>
          <span>${mode === 'edit' ? 'Simpan Perubahan' : 'Simpan Order'}</span>
          <span class="mono">${formatRupiah(calcEstimatedTotal())}</span>
        </button>
      </form>
    `;

    panel.querySelector('#close-sheet-btn')?.addEventListener('click', () => closeSheet());
    panel.querySelector('#tab-scan-img')?.addEventListener('click', () => {
      scanMode = 'image';
      render();
    });
    panel.querySelector('#tab-scan-txt')?.addEventListener('click', () => {
      scanMode = 'text';
      render();
    });

    panel.querySelector<HTMLInputElement>('#scan-file-input')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      scanning = true;
      scanNotice = '';
      render();
      try {
        const b64 = await compressImageToWebp(file, 960, 0.72);
        const res = await apiFetch<{ used_fallback: boolean; notice?: string; draft: Parameters<typeof applyScannedDraft>[0] }>(
          '/api/staff/ai/scan-order',
          {
            method: 'POST',
            body: JSON.stringify({ image_base64: b64, image_mime: 'image/webp' }),
          }
        );
        applyScannedDraft(res.draft);
        scanNotice = res.notice || 'Berhasil membaca screenshot! Cek draft di bawah lalu simpan.';
      } catch (err) {
        scanNotice = err instanceof Error ? err.message : 'Gagal membaca screenshot';
      } finally {
        scanning = false;
        render();
      }
    });

    panel.querySelector<HTMLTextAreaElement>('#scan-text-input')?.addEventListener('input', (e) => {
      pasteText = (e.target as HTMLTextAreaElement).value;
    });

    panel.querySelector('#run-text-scan-btn')?.addEventListener('click', async () => {
      if (!pasteText.trim()) return;
      scanning = true;
      scanNotice = '';
      render();
      try {
        const res = await apiFetch<{ used_fallback: boolean; notice?: string; draft: Parameters<typeof applyScannedDraft>[0] }>(
          '/api/staff/ai/scan-order',
          {
            method: 'POST',
            body: JSON.stringify({ chat_text: pasteText }),
          }
        );
        applyScannedDraft(res.draft);
        scanNotice = res.notice || 'Chat berhasil diekstrak ke draft!';
      } catch (err) {
        scanNotice = err instanceof Error ? err.message : 'Gagal ekstrak teks chat';
      } finally {
        scanning = false;
        render();
      }
    });

    const syncForm = (): void => {
      state.customer_name = panel.querySelector<HTMLInputElement>('#ed-name')?.value || '';
      state.customer_wa = panel.querySelector<HTMLInputElement>('#ed-wa')?.value || '';
      state.delivery_address = panel.querySelector<HTMLInputElement>('#ed-addr')?.value || '';
      state.delivery_fee = Number(panel.querySelector<HTMLInputElement>('#ed-fee')?.value || 0);
      state.notes = panel.querySelector<HTMLInputElement>('#ed-notes')?.value || '';
      initPayment = Number(panel.querySelector<HTMLInputElement>('#ed-paid')?.value || 0);
      payMethod = (panel.querySelector<HTMLSelectElement>('#ed-method')?.value || 'tunai') as 'tunai' | 'transfer' | 'qris';
    };

    panel.querySelector<HTMLSelectElement>('#ed-type')?.addEventListener('change', (e) => {
      syncForm();
      state.order_type = (e.target as HTMLSelectElement).value as 'ready' | 'po';
      render();
    });
    panel.querySelector<HTMLSelectElement>('#ed-batch')?.addEventListener('change', (e) => {
      state.batch_id = Number((e.target as HTMLSelectElement).value);
    });
    panel.querySelector<HTMLSelectElement>('#ed-del')?.addEventListener('change', (e) => {
      syncForm();
      state.delivery_type = (e.target as HTMLSelectElement).value as 'pickup' | 'delivery';
      render();
    });

    panel.querySelector('#add-item-row')?.addEventListener('click', () => {
      syncForm();
      if (!defaultMenu) return;
      state.items.push({
        menu_id: defaultMenu.id,
        variant_id: defaultMenu.variants[0].id,
        qty: 1,
        sauce_choice: defaultMenu.sauce_options[0] || '',
        addons: [],
      });
      render();
    });

    panel.querySelectorAll<HTMLSelectElement>('[data-item-menu]').forEach((sel) => {
      sel.addEventListener('change', () => {
        syncForm();
        const idx = Number(sel.dataset.itemMenu);
        const mid = Number(sel.value);
        const m = catalog.menus.find((x) => x.id === mid);
        if (m && m.variants[0]) {
          state.items[idx].menu_id = m.id;
          state.items[idx].variant_id = m.variants[0].id;
          state.items[idx].sauce_choice = m.sauce_options[0] || '';
        }
        render();
      });
    });

    panel.querySelectorAll<HTMLSelectElement>('[data-item-var]').forEach((sel) => {
      sel.addEventListener('change', () => {
        syncForm();
        state.items[Number(sel.dataset.itemVar)].variant_id = Number(sel.value);
        render();
      });
    });

    panel.querySelectorAll<HTMLInputElement>('[data-item-qty]').forEach((inp) => {
      inp.addEventListener('change', () => {
        syncForm();
        state.items[Number(inp.dataset.itemQty)].qty = Math.max(1, Number(inp.value || 1));
        render();
      });
    });

    panel.querySelectorAll<HTMLSelectElement>('[data-item-sauce]').forEach((sel) => {
      sel.addEventListener('change', () => {
        state.items[Number(sel.dataset.itemSauce)].sauce_choice = sel.value;
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-item-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncForm();
        state.items.splice(Number(btn.dataset.itemDel), 1);
        render();
      });
    });

    panel.querySelector<HTMLFormElement>('#order-editor-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (saving) return;
      const btn = panel.querySelector<HTMLButtonElement>('#ed-submit-btn');
      if (!btn) return;
      syncForm();
      saving = true;
      try {
        await runMorphButton(
          btn,
          async () => {
            if (mode === 'edit' && state.id) {
              await apiFetch(`/api/staff/orders/${state.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  order_type: state.order_type,
                  batch_id: state.order_type === 'po' ? state.batch_id : null,
                  customer_name: state.customer_name,
                  customer_wa: state.customer_wa,
                  delivery_type: state.delivery_type,
                  delivery_address: state.delivery_address,
                  delivery_fee: state.delivery_fee,
                  notes: state.notes,
                  items: state.items,
                }),
              });
            } else {
              await apiFetch('/api/staff/orders', {
                method: 'POST',
                body: JSON.stringify({
                  source: state.source,
                  order_type: state.order_type,
                  batch_id: state.order_type === 'po' ? state.batch_id : null,
                  customer_name: state.customer_name,
                  customer_wa: state.customer_wa,
                  delivery_type: state.delivery_type,
                  delivery_address: state.delivery_address,
                  delivery_fee: state.delivery_fee,
                  notes: state.notes,
                  initial_payment_amount: initPayment,
                  payment_method: initPayment > 0 ? payMethod : null,
                  items: state.items,
                }),
              });
            }
          },
          mode === 'edit' ? 'Perubahan Tersimpan!' : 'Order Tersimpan!'
        );
        saving = false;
        closeSheet();
        onSaved();
      } catch (err) {
        saving = false;
        showToast(err instanceof Error ? err.message : 'Gagal menyimpan order');
      }
    });
  };

  render();
  document.body.appendChild(backdrop);
}
