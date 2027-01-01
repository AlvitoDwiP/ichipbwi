import './styles/tokens.css';
import './styles/app.css';

import type { AuthUser, PublicCatalogResponse } from './lib/types.ts';
import { apiFetch, ApiError } from './lib/api.ts';
import { loadCart } from './lib/cart.ts';
import { attachPullToRefresh, skeletonCardsHtml } from './lib/gestures.ts';
import { currentPath, navigate, onRouteChange } from './router.ts';
import { publicNavTabs, renderBottomNav, staffNavTabs } from './components/bottom-nav.ts';
import { mountChatbotFab } from './components/chatbot-fab.ts';
import { showToast } from './components/toast.ts';
import { renderPublicHome } from './views/public/home.ts';
import { renderPublicMenu } from './views/public/menu.ts';
import { renderPublicCart } from './views/public/cart.ts';
import { renderPublicTracking } from './views/public/tracking.ts';
import { renderStaffLogin } from './views/staff/login.ts';
import { renderStaffToday } from './views/staff/today.ts';
import { renderStaffOrders } from './views/staff/orders.ts';
import { renderAdminFinance } from './views/staff/finance.ts';
import { renderKasirTickets } from './views/staff/tickets.ts';
import { renderAdminManage } from './views/staff/manage.ts';
import { renderKasirStock } from './views/staff/stock.ts';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

const appRoot = document.getElementById('app')!;
let cachedCatalog: PublicCatalogResponse | null = null;
let currentUser: AuthUser | null = null;
let authChecked = false;
let needsBootstrap = false;

async function ensureCatalog(force = false): Promise<PublicCatalogResponse> {
  if (force || !cachedCatalog) {
    cachedCatalog = await apiFetch<PublicCatalogResponse>('/api/public/catalog');
  }
  return cachedCatalog;
}

async function checkAuth(): Promise<AuthUser | null> {
  if (authChecked) return currentUser;
  try {
    const res = await apiFetch<{ user: AuthUser | null; needs_bootstrap: boolean }>('/api/auth/me', {}, 0);
    currentUser = res.user;
    needsBootstrap = res.needs_bootstrap;
  } catch (err) {
    currentUser = null;
    if (err instanceof ApiError && err.status === 401) {
      // Check bootstrap state via raw fetch since 401 body carries needs_bootstrap
      try {
        const raw = await fetch('/api/auth/me', { credentials: 'same-origin' });
        const json = (await raw.json()) as { needs_bootstrap?: boolean };
        needsBootstrap = Boolean(json.needs_bootstrap);
      } catch {
        needsBootstrap = false;
      }
    }
  }
  authChecked = true;
  return currentUser;
}

function clearFloatingChrome(): void {
  document.querySelector('.bottom-nav-wrap')?.remove();
  document.querySelector('.chat-fab')?.remove();
  document.querySelector('.chat-drawer')?.remove();
  document.querySelector('.floating-cart-bar')?.remove();
  document.querySelector('.fab-primary')?.remove();
}

async function handleLogout(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  currentUser = null;
  authChecked = true;
  showToast('Berhasil keluar');
  navigate('/admin/login');
}

async function renderApp(): Promise<void> {
  const path = currentPath();
  clearFloatingChrome();

  if (path.startsWith('/admin')) {
    const user = await checkAuth();
    appRoot.innerHTML = `<main class="app-shell staff-shell" id="view-root"></main>`;
    const viewRoot = document.getElementById('view-root')!;

    if (!user) {
      if (path !== '/admin/login') {
        window.history.replaceState({}, '', '/admin/login');
      }
      renderStaffLogin(viewRoot, needsBootstrap, (loggedIn) => {
        currentUser = loggedIn;
        authChecked = true;
        needsBootstrap = false;
        navigate('/admin/hari-ini');
      });
      return;
    }

    // RBAC route guard on client (server also enforces 403)
    if (user.role === 'kasir' && (path === '/admin/uang' || path === '/admin/kelola')) {
      navigate('/admin/hari-ini');
      return;
    }

    const catalog = await ensureCatalog();
    if (path === '/admin/pesanan') {
      renderStaffOrders(viewRoot, user, catalog);
    } else if (path === '/admin/uang' && user.role === 'admin') {
      renderAdminFinance(viewRoot);
    } else if (path === '/admin/kelola' && user.role === 'admin') {
      renderAdminManage(viewRoot, () => ensureCatalog(true), () => void handleLogout());
    } else if (path === '/admin/tiket' && user.role === 'kasir') {
      renderKasirTickets(viewRoot);
    } else if (path === '/admin/stok' && user.role === 'kasir') {
      renderKasirStock(viewRoot, () => ensureCatalog(true), () => void handleLogout());
    } else {
      if (path === '/admin' || path === '/admin/login') {
        window.history.replaceState({}, '', '/admin/hari-ini');
      }
      renderStaffToday(viewRoot, user, catalog);
    }

    document.body.appendChild(renderBottomNav(staffNavTabs(user.role), currentPath(), navigate));
    mountChatbotFab(user.role);
    return;
  }

  // Public Client Portal
  appRoot.innerHTML = `<main class="app-shell" id="view-root">${skeletonCardsHtml(4)}</main>`;
  const viewRoot = document.getElementById('view-root')!;

  const mountPublicNav = (): void => {
    document.querySelector('.bottom-nav-wrap')?.remove();
    const cartCount = loadCart().reduce((s, i) => s + i.qty, 0);
    document.body.appendChild(renderBottomNav(publicNavTabs(cartCount), currentPath(), navigate));
  };

  try {
    if (path === '/pantau') {
      renderPublicTracking(viewRoot);
      mountPublicNav();
      return;
    }

    const catalog = await ensureCatalog();
    if (path === '/menu') {
      renderPublicMenu(viewRoot, catalog, mountPublicNav);
    } else if (path === '/keranjang') {
      renderPublicCart(viewRoot, catalog, mountPublicNav);
    } else {
      renderPublicHome(viewRoot, catalog, mountPublicNav);
      attachPullToRefresh(async () => {
        cachedCatalog = null;
        await renderApp();
      });
    }
    mountPublicNav();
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
