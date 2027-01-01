import type { CatalogMenu, PublicCatalogResponse } from '../../lib/types.ts';
import { addToCart, calcCartTotal, loadCart } from '../../lib/cart.ts';
import { esc, formatRupiah } from '../../lib/format.ts';
import { attachHideOnScrollHeader } from '../../lib/gestures.ts';
import { openMenuSheet } from '../../components/menu-sheet.ts';
import { showToast } from '../../components/toast.ts';
import { navigate } from '../../router.ts';

export function renderPublicHome(
  container: HTMLElement,
  catalog: PublicCatalogResponse,
  onCartUpdated: () => void
): void {
  let activeCategory: number | 'all' = 'all';

  const canOrderMenu = (m: CatalogMenu): boolean =>
    (catalog.ready_open && m.is_ready_available) ||
    (catalog.open_batches.length > 0 && m.is_po_available);

  const render = (): void => {
    const cart = loadCart();
    const cartCount = cart.reduce((s, i) => s + i.qty, 0);
    const cartTotal = calcCartTotal(cart);
    document.querySelector('.floating-cart-bar')?.remove();
    if (cartCount > 0) {
      const bar = document.createElement('button');
      bar.type = 'button';
      bar.className = 'floating-cart-bar';
      bar.innerHTML = `
        <span>${cartCount} item di keranjang</span>
        <span class="mono">${formatRupiah(cartTotal)} · Pesan →</span>
      `;
      bar.addEventListener('click', () => navigate('/keranjang'));
      document.body.appendChild(bar);
    }
    const featured = catalog.menus.filter((m) => m.is_best_seller);
    const heroMenus = featured.length > 0 ? featured : catalog.menus.slice(0, 3);
    const listMenus =
      activeCategory === 'all'
        ? catalog.menus
        : catalog.menus.filter((m) => m.category_id === activeCategory);

    const sessionStatusHtml = catalog.ready_open
      ? `<span class="tag tag-green">Ready Hari Ini Buka</span>`
      : `<span class="tag tag-dibatalkan">Ready Tutup</span>`;
    const poBadges = catalog.open_batches
      .map((b) => `<span class="tag tag-maroon">PO: ${esc(b.name)}</span>`)
      .join(' ');

    container.innerHTML = `
      <div class="sticky-top" id="home-sticky-header">
        <header class="topbar" style="margin-bottom:0;">
          <div class="brand-lockup">
            <button type="button" class="brand-badge" id="go-admin-btn" title="Portal Admin & Kasir" aria-label="Masuk Portal Admin & Kasir" style="cursor:pointer;">
              <img src="/logo-ichip.jpg" alt="ichip" />
            </button>
            <div>
              <div class="brand-title">${esc(catalog.store.store_name || 'ichip')}</div>
              <div class="brand-sub">${esc(catalog.store.tagline || 'definitely delicious')}</div>
            </div>
          </div>
          <button type="button" class="icon-btn" id="top-cart-btn" aria-label="Keranjang">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M6 8h12l-1 12H7L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>
            ${cartCount > 0 ? `<span class="badge-count">${cartCount}</span>` : ''}
          </button>
        </header>
      </div>

      <h1 class="hero-headline">Mau dimsum apa<br/>hari ini?</h1>

      <div class="session-banner">
        <div class="checkered-strip"></div>
        <div class="session-banner-body">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            ${sessionStatusHtml}
            ${poBadges}
          </div>
          <div style="font-size:11px;color:var(--ink-secondary);">${esc(catalog.store.address)}</div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <span style="font-weight:800;font-size:14px;">Paling Laris</span>
        <span style="font-size:12px;color:var(--ink-secondary);">Geser untuk lihat</span>
      </div>

      <div class="featured-scroll" id="home-featured-scroll">
        ${heroMenus
          .map((m) => {
            const minPrice = Math.min(...m.variants.map((v) => v.price));
            const ratingHtml = m.avg_rating
              ? `<span class="tag tag-green">★ ${m.avg_rating.toFixed(1)}</span>`
              : m.is_best_seller
                ? `<span class="tag tag-maroon">Best Seller</span>`
                : `<span class="tag tag-green">Favorit</span>`;
            const thumb = m.image_data
              ? `<img class="menu-thumb" style="width:78px;height:78px;" src="${esc(m.image_data)}" alt="${esc(m.name)}" />`
              : `<div class="menu-thumb" style="width:78px;height:78px;">${esc(m.name.slice(0, 2).toUpperCase())}</div>`;
            return `
              <article class="featured-card" data-open-menu="${m.id}">
                <div class="featured-card-top">
                  <div>
                    ${ratingHtml}
                    <h3 style="margin:8px 0 4px;font-size:19px;font-weight:800;">${esc(m.name)}</h3>
                    <p style="margin:0;font-size:12px;color:var(--ink-secondary);">${esc(m.description.slice(0, 56))}${m.description.length > 56 ? '…' : ''}</p>
                  </div>
                  ${thumb}
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span style="background:#fff;padding:6px 12px;border-radius:999px;border:1px solid var(--border-subtle);" class="price-text">${formatRupiah(minPrice)}</span>
                  <span style="font-size:12px;font-weight:700;color:var(--brand-maroon);">Pesan →</span>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
      <div class="snap-dots" id="home-snap-dots">
        ${heroMenus.map((_, i) => `<span class="snap-dot ${i === 0 ? 'active' : ''}"></span>`).join('')}
      </div>

      <div class="pill-row">
        <button type="button" class="pill ${activeCategory === 'all' ? 'active' : ''}" data-cat="all">Semua</button>
        ${catalog.categories
          .map(
            (c) => `
          <button type="button" class="pill ${activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}">
            ${esc(c.name)}
          </button>`
          )
          .join('')}
      </div>

      <div>
        ${listMenus
          .map((m) => {
            const minPrice = Math.min(...m.variants.map((v) => v.price));
            const available = canOrderMenu(m);
            const stockNote =
              !m.is_ready_available && m.is_po_available
                ? `<span class="tag tag-maroon">Khusus PO</span>`
                : !available
                  ? `<span class="tag tag-dibatalkan">Habis</span>`
                  : m.avg_rating
                    ? `<span class="tag tag-green">★ ${m.avg_rating.toFixed(1)}</span>`
                    : '';
            const thumb = m.image_data
              ? `<img class="menu-thumb" src="${esc(m.image_data)}" alt="${esc(m.name)}" />`
              : `<div class="menu-thumb">${esc(m.name.slice(0, 2).toUpperCase())}</div>`;
            return `
              <div class="menu-row-card">
                ${thumb}
                <div class="menu-row-info">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <h4 class="menu-row-title">${esc(m.name)}</h4>
                    ${stockNote}
                  </div>
                  <p class="menu-row-desc">${esc(m.description)}</p>
                  <div class="price-text">${formatRupiah(minPrice)}${m.variants.length > 1 ? '+' : ''}</div>
                </div>
                <button type="button" class="add-circle-btn" data-open-menu="${m.id}" ${available ? '' : 'disabled'} aria-label="Tambah ${esc(m.name)}">+</button>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    attachHideOnScrollHeader(container.querySelector<HTMLElement>('#home-sticky-header'));

    container.querySelector('#top-cart-btn')?.addEventListener('click', () => navigate('/keranjang'));
    container.querySelector('#go-admin-btn')?.addEventListener('click', () => navigate('/admin/hari-ini'));

    const scroller = container.querySelector<HTMLElement>('#home-featured-scroll');
    const dots = container.querySelectorAll<HTMLElement>('#home-snap-dots .snap-dot');
    scroller?.addEventListener(
      'scroll',
      () => {
        const idx = Math.min(dots.length - 1, Math.round(scroller.scrollLeft / 258));
        dots.forEach((d, i) => d.classList.toggle('active', i === idx));
      },
      { passive: true }
    );

    container.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.cat;
        activeCategory = val === 'all' ? 'all' : Number(val);
        render();
      });
    });

    container.querySelectorAll<HTMLElement>('[data-open-menu]').forEach((el) => {
      el.addEventListener('click', () => {
        const mid = Number(el.dataset.openMenu);
        const menu = catalog.menus.find((m) => m.id === mid);
        if (!menu || !canOrderMenu(menu)) return;
        openMenuSheet(menu, catalog.addons, (item) => {
          addToCart(item);
          showToast(`${item.menu_name} masuk keranjang`);
          onCartUpdated();
          render();
        });
      });
    });
  };

  render();
}
