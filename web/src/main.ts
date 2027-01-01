import './styles/tokens.css';
import './styles/app.css';

import type { PublicCatalogResponse } from './lib/types.ts';
import { apiFetch } from './lib/api.ts';
import { loadCart } from './lib/cart.ts';
import { currentPath, navigate, onRouteChange } from './router.ts';
import { publicNavTabs, renderBottomNav } from './components/bottom-nav.ts';
import { renderPublicHome } from './views/public/home.ts';
import { renderPublicMenu } from './views/public/menu.ts';
import { renderPublicCart } from './views/public/cart.ts';
import { renderPublicTracking } from './views/public/tracking.ts';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

const appRoot = document.getElementById('app')!;
let cachedCatalog: PublicCatalogResponse | null = null;

async function ensureCatalog(): Promise<PublicCatalogResponse> {
  if (!cachedCatalog) {
    cachedCatalog = await apiFetch<PublicCatalogResponse>('/api/public/catalog');
  }
  return cachedCatalog;
}

async function renderApp(): Promise<void> {
  const path = currentPath();

  if (path.startsWith('/admin')) {
    appRoot.innerHTML = `
      <main class="app-shell">
        <div class="card empty-state">
          <h2 style="margin:0 0 8px;">Portal Admin & Kasir</h2>
          <p style="margin:0 0 16px;">Tampilan Portal Admin & Kasir sedang disiapkan di Task 8.</p>
          <button type="button" class="btn-primary" id="back-public">Kembali ke Beranda Pelanggan</button>
        </div>
      </main>
    `;
    appRoot.querySelector('#back-public')?.addEventListener('click', () => navigate('/'));
    return;
  }

  appRoot.innerHTML = `<main class="app-shell" id="view-root"><div class="card empty-state">Memuat menu ichip...</div></main>`;
  const viewRoot = document.getElementById('view-root')!;

  const mountBottomNav = (): void => {
    const existing = document.querySelector('.bottom-nav-wrap');
    if (existing) existing.remove();
    const cartCount = loadCart().reduce((s, i) => s + i.qty, 0);
    document.body.appendChild(renderBottomNav(publicNavTabs(cartCount), currentPath(), navigate));
  };

  try {
    if (path === '/pantau') {
      renderPublicTracking(viewRoot);
      mountBottomNav();
      return;
    }

    const catalog = await ensureCatalog();
    if (path === '/menu') {
      renderPublicMenu(viewRoot, catalog, mountBottomNav);
    } else if (path === '/keranjang') {
      renderPublicCart(viewRoot, catalog, mountBottomNav);
    } else {
      renderPublicHome(viewRoot, catalog, mountBottomNav);
    }
    mountBottomNav();
  } catch (err) {
    viewRoot.innerHTML = `
      <div class="card empty-state">
        <p style="margin:0 0 12px;color:var(--brand-maroon);font-weight:700;">
          ${err instanceof Error ? err.message : 'Gagal memuat katalog'}
        </p>
        <button type="button" class="btn-primary" id="retry-btn">Coba Lagi</button>
      </div>
    `;
    viewRoot.querySelector('#retry-btn')?.addEventListener('click', () => {
      cachedCatalog = null;
      void renderApp();
    });
  }
}

onRouteChange(() => {
  void renderApp();
});
void renderApp();
