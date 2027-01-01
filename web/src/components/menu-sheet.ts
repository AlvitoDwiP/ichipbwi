import type { CartAddon, CartItem, CatalogAddon, CatalogMenu } from '../lib/types.ts';
import { esc, formatRupiah } from '../lib/format.ts';
import { attachSheetDrag, flyToCart } from '../lib/gestures.ts';

export function openMenuSheet(
  menu: CatalogMenu,
  allAddons: CatalogAddon[],
  onConfirm: (item: CartItem) => void
): void {
  const eligibleAddons = allAddons.filter(
    (a) =>
      a.is_active &&
      (!a.applicable_category_ids || a.applicable_category_ids.includes(menu.category_id))
  );

  let selectedVariant = menu.variants[0];
  let selectedSauce = menu.has_sauce_option && menu.sauce_options.length > 0 ? menu.sauce_options[0] : '';
  let qty = 1;
  const addonQty = new Map<number, number>();
  const addonNote = new Map<number, string>();

  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';

  const panel = document.createElement('div');
  panel.className = 'sheet-panel';
  backdrop.appendChild(panel);

  const closeSheet = attachSheetDrag(backdrop, panel);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeSheet();
  });

  const calcTotal = (): number => {
    let addonSum = 0;
    for (const a of eligibleAddons) {
      const q = addonQty.get(a.id) || 0;
      addonSum += a.price * q;
    }
    return (selectedVariant ? selectedVariant.price : 0) * qty + addonSum;
  };

  const render = (): void => {
    const thumbHtml = menu.image_data
      ? `<img class="qv-hero-img" src="${esc(menu.image_data)}" alt="${esc(menu.name)}" />`
      : `<div class="qv-hero-placeholder">${esc(menu.name.slice(0, 2).toUpperCase())}</div>`;

    const metaBadges = [
      menu.is_best_seller ? `<span class="tag tag-maroon">Best Seller</span>` : '',
      menu.avg_rating ? `<span class="tag tag-green">★ ${menu.avg_rating.toFixed(1)} (${menu.rating_count})</span>` : '',
      menu.total_qty > 0 ? `<span class="tag tag-dibatalkan">${menu.total_qty} terjual</span>` : '',
    ]
      .filter(Boolean)
      .join(' ');

    panel.innerHTML = `
      <div class="sheet-handle"></div>
      <div class="qv-header">
        ${thumbHtml}
        <div style="flex:1;min-width:0;">
          ${metaBadges ? `<div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6px;">${metaBadges}</div>` : ''}
          <h2 style="margin:0 0 4px;font-size:21px;font-weight:800;">${esc(menu.name)}</h2>
          <div class="price-text" style="font-size:17px;">${formatRupiah(selectedVariant?.price || 0)}</div>
          <p style="margin:6px 0 0;font-size:12px;color:var(--ink-secondary);line-height:1.45;">${esc(menu.description)}</p>
        </div>
      </div>

      ${
        menu.variants.length > 1
          ? `
        <div class="field">
          <label>Ukuran / Isi</label>
          <div class="option-grid">
            ${menu.variants
              .map(
                (v) => `
              <button type="button" class="option-pill ${v.id === selectedVariant.id ? 'selected' : ''}" data-variant="${v.id}">
                <div>${esc(v.label)}</div>
                <div class="mono" style="font-size:11px;opacity:.85;">${formatRupiah(v.price)}</div>
              </button>
            `
              )
              .join('')}
          </div>
        </div>`
          : ''
      }

      ${
        menu.has_sauce_option && menu.sauce_options.length > 0
          ? `
        <div class="field">
          <label>Pilihan Saos (Include Gratis)</label>
          <div class="option-grid">
            ${menu.sauce_options
              .map(
                (s) => `
              <button type="button" class="option-pill ${s === selectedSauce ? 'selected' : ''}" data-sauce="${esc(s)}">
                ${esc(s)}
              </button>
            `
              )
              .join('')}
          </div>
        </div>`
          : ''
      }

      ${
        eligibleAddons.length > 0
          ? `
        <div class="field">
          <label>Add-On Tambahan (Opsional)</label>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${eligibleAddons
              .map((a) => {
                const q = addonQty.get(a.id) || 0;
                const note = addonNote.get(a.id) || '';
                return `
                  <div style="background:#fff;border:1px solid var(--border-subtle);border-radius:14px;padding:10px 12px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                      <div>
                        <div style="font-weight:700;font-size:13px;">${esc(a.name)}</div>
                        <div class="mono" style="font-size:12px;color:var(--accent-green);">+${formatRupiah(a.price)}</div>
                      </div>
                      <div style="display:flex;align-items:center;gap:8px;">
                        <button type="button" class="icon-btn" style="width:34px;height:34px;" data-addon-dec="${a.id}">−</button>
                        <span class="mono" style="min-width:20px;text-align:center;font-weight:700;">${q}</span>
                        <button type="button" class="icon-btn" style="width:34px;height:34px;" data-addon-inc="${a.id}">+</button>
                      </div>
                    </div>
                    ${
                      a.requires_note && q > 0
                        ? `<input class="input" style="margin-top:8px;min-height:38px;" placeholder="Tulis huruf / ucapan keju (misal: HBD RINA)" value="${esc(note)}" data-addon-note="${a.id}" />`
                        : ''
                    }
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>`
          : ''
      }

      <div style="display:flex;align-items:center;justify-content:space-between;margin:14px 0;">
        <span style="font-weight:700;font-size:14px;">Jumlah Porsi</span>
        <div style="display:flex;align-items:center;gap:10px;">
          <button type="button" class="icon-btn" id="sheet-qty-dec">−</button>
          <span class="mono" style="min-width:24px;text-align:center;font-size:16px;font-weight:800;">${qty}</span>
          <button type="button" class="icon-btn" id="sheet-qty-inc">+</button>
        </div>
      </div>

      <button type="button" class="btn-primary" id="sheet-add-btn">
        <span>Tambah ke Keranjang</span>
        <span class="mono">${formatRupiah(calcTotal())}</span>
      </button>
    `;

    panel.querySelectorAll<HTMLButtonElement>('[data-variant]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vid = Number(btn.dataset.variant);
        const found = menu.variants.find((v) => v.id === vid);
        if (found) {
          selectedVariant = found;
          render();
        }
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-sauce]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedSauce = btn.dataset.sauce || '';
        render();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-addon-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = Number(btn.dataset.addonInc);
        addonQty.set(aid, (addonQty.get(aid) || 0) + 1);
        render();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-addon-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aid = Number(btn.dataset.addonDec);
        const next = Math.max(0, (addonQty.get(aid) || 0) - 1);
        addonQty.set(aid, next);
        render();
      });
    });

    panel.querySelectorAll<HTMLInputElement>('[data-addon-note]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const aid = Number(inp.dataset.addonNote);
        addonNote.set(aid, inp.value);
      });
    });

    panel.querySelector('#sheet-qty-dec')?.addEventListener('click', () => {
      qty = Math.max(1, qty - 1);
      render();
    });
    panel.querySelector('#sheet-qty-inc')?.addEventListener('click', () => {
      qty += 1;
      render();
    });

    panel.querySelector<HTMLButtonElement>('#sheet-add-btn')?.addEventListener('click', (e) => {
      if (!selectedVariant) return;
      const btnEl = e.currentTarget as HTMLElement;
      const addons: CartAddon[] = [];
      for (const a of eligibleAddons) {
        const q = addonQty.get(a.id) || 0;
        if (q > 0) {
          addons.push({
            addon_id: a.id,
            name: a.name,
            price: a.price,
            qty: q,
            note: (addonNote.get(a.id) || '').trim(),
          });
        }
      }
      const addonKey = addons.map((a) => `${a.addon_id}:${a.qty}:${a.note}`).join('|');
      const key = `${menu.id}-${selectedVariant.id}-${selectedSauce}-${addonKey}`;
      onConfirm({
        key,
        menu_id: menu.id,
        menu_name: menu.name,
        variant_id: selectedVariant.id,
        variant_label: selectedVariant.label,
        unit_price: selectedVariant.price,
        qty,
        sauce_choice: selectedSauce,
        addons,
      });
      flyToCart(btnEl, menu.image_data || menu.name.slice(0, 2));
      closeSheet();
    });
  };

  render();
  document.body.appendChild(backdrop);
}
