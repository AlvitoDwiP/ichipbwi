import type { CatalogMenu, PublicCatalogResponse } from '../../lib/types.ts';
import { addToCart } from '../../lib/cart.ts';
import { esc, formatRupiah } from '../../lib/format.ts';
import { openMenuSheet } from '../../components/menu-sheet.ts';
import { syncStickyCartBar } from '../../components/sticky-cart-bar.ts';
import { showToast } from '../../components/toast.ts';

export function renderPublicMenu(
  container: HTMLElement,
  catalog: PublicCatalogResponse,
  onCartUpdated: () => void
): void {
  const canOrderMenu = (m: CatalogMenu): boolean =>
    (catalog.ready_open && m.is_ready_available) ||
    (catalog.open_batches.length > 0 && m.is_po_available);

  syncStickyCartBar();

  container.innerHTML = `
    <h1 class="hero-headline" style="font-size:26px;">Menu ichip</h1>
    <p style="margin:-6px 0 16px;font-size:13px;color:var(--ink-secondary);">
      Semua varian dimsum include saos <strong>Chili Oil</strong> atau <strong>Hot Lava</strong>.
    </p>
    ${catalog.categories
      .map((cat) => {
        const menus = catalog.menus.filter((m) => m.category_id === cat.id);
        if (menus.length === 0) return '';
        return `
          <section style="margin-bottom:18px;">
            <h2 style="font-size:15px;font-weight:800;margin:0 0 10px;color:var(--brand-maroon);">${esc(cat.name)}</h2>
            ${menus
              .map((m) => {
                const available = canOrderMenu(m);
                const priceRange =
                  m.variants.length > 1
                    ? `${formatRupiah(m.variants[0].price)} – ${formatRupiah(m.variants[m.variants.length - 1].price)}`
                    : formatRupiah(m.variants[0]?.price || 0);
                const thumb = m.image_data
                  ? `<img class="menu-thumb" src="${esc(m.image_data)}" alt="${esc(m.name)}" />`
                  : `<div class="menu-thumb">${esc(m.name.slice(0, 2).toUpperCase())}</div>`;
                const badge = m.is_best_seller
                  ? `<span class="tag tag-maroon">Best Seller</span>`
                  : !m.is_ready_available && m.is_po_available
                    ? `<span class="tag tag-baru">Khusus PO</span>`
                    : !available
                      ? `<span class="tag tag-dibatalkan">Habis</span>`
                      : '';
                return `
                  <div class="menu-row-card" data-open-menu="${m.id}" style="cursor:pointer;">
                    ${thumb}
                    <div class="menu-row-info">
                      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                        <h3 class="menu-row-title">${esc(m.name)}</h3>
                        ${badge}
                      </div>
                      <p class="menu-row-desc">${esc(m.description)}</p>
                      <div class="price-text">${priceRange}</div>
                    </div>
                    <button type="button" class="add-circle-btn" data-open-menu="${m.id}" ${available ? '' : 'disabled'}>+</button>
                  </div>
                `;
              })
              .join('')}
          </section>
        `;
      })
      .join('')}
  `;

  container.querySelectorAll<HTMLElement>('[data-open-menu]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const mid = Number(el.dataset.openMenu);
      const menu = catalog.menus.find((m) => m.id === mid);
      if (!menu || !canOrderMenu(menu)) return;
      openMenuSheet(menu, catalog.addons, (item) => {
        addToCart(item);
        showToast(`${item.menu_name} masuk keranjang`);
        onCartUpdated();
        syncStickyCartBar();
      });
    });
  });
}
