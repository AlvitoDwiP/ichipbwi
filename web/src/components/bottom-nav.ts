import { esc } from '../lib/format.ts';

export interface NavTab {
  id: string;
  label: string;
  path: string;
  iconSvg: string;
  badge?: number;
}

const ICONS = {
  home: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>`,
  menu: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11h16"/><path d="M5 11a7 7 0 0 1 14 0"/><path d="M6 15h12l-1 4H7l-1-4Z"/></svg>`,
  cart: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8h12l-1 12H7L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>`,
  clock: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  orders: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>`,
  wallet: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M16 12h2"/></svg>`,
  sliders: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.2" fill="currentColor"/><circle cx="15" cy="17" r="2.2" fill="currentColor"/></svg>`,
  ticket: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4V8Z"/></svg>`,
};

export function publicNavTabs(cartCount: number): NavTab[] {
  return [
    { id: 'home', label: 'Beranda', path: '/', iconSvg: ICONS.home },
    { id: 'menu', label: 'Menu', path: '/menu', iconSvg: ICONS.menu },
    { id: 'cart', label: 'Keranjang', path: '/keranjang', iconSvg: ICONS.cart, badge: cartCount },
    { id: 'track', label: 'Pesanan', path: '/pantau', iconSvg: ICONS.clock },
  ];
}

export function staffNavTabs(role: 'admin' | 'kasir'): NavTab[] {
  if (role === 'admin') {
    return [
      { id: 'today', label: 'Hari Ini', path: '/admin/hari-ini', iconSvg: ICONS.home },
      { id: 'orders', label: 'Pesanan', path: '/admin/pesanan', iconSvg: ICONS.orders },
      { id: 'finance', label: 'Uang', path: '/admin/uang', iconSvg: ICONS.wallet },
      { id: 'manage', label: 'Kelola', path: '/admin/kelola', iconSvg: ICONS.sliders },
    ];
  }
  return [
    { id: 'today', label: 'Hari Ini', path: '/admin/hari-ini', iconSvg: ICONS.home },
    { id: 'orders', label: 'Pesanan', path: '/admin/pesanan', iconSvg: ICONS.orders },
    { id: 'tickets', label: 'Tiket', path: '/admin/tiket', iconSvg: ICONS.ticket },
    { id: 'stock', label: 'Stok', path: '/admin/stok', iconSvg: ICONS.sliders },
  ];
}

// Remember previous pill rect across re-renders so the maroon pill glides smoothly sideways
let lastPillRect: { left: number; width: number; groupKey: string } | null = null;

export function renderBottomNav(
  tabs: NavTab[],
  activePath: string,
  onNavigate: (path: string) => void
): HTMLElement {
  const groupKey = tabs.map((t) => t.id).join('|');
  const wrap = document.createElement('div');
  wrap.className = 'bottom-nav-wrap';

  const nav = document.createElement('nav');
  nav.className = 'bottom-nav';
  nav.setAttribute('aria-label', 'Navigasi Utama');

  nav.innerHTML =
    `<span class="nav-slider" aria-hidden="true"></span>` +
    tabs
      .map((tab) => {
        const active = activePath === tab.path || (tab.path !== '/' && activePath.startsWith(tab.path));
        const badgeHtml =
          tab.badge && tab.badge > 0
            ? `<span class="badge-count">${tab.badge}</span>`
            : '';
        return `
          <button type="button" class="nav-item ${active ? 'active' : ''}" data-path="${esc(tab.path)}">
            ${tab.iconSvg}
            <span class="nav-label">${esc(tab.label)}</span>
            ${badgeHtml}
          </button>
        `;
      })
      .join('');

  const slider = nav.querySelector<HTMLElement>('.nav-slider')!;

  const syncSlider = (animate: boolean): void => {
    const activeBtn = nav.querySelector<HTMLButtonElement>('.nav-item.active');
    if (!activeBtn) return;
    const targetLeft = activeBtn.offsetLeft;
    const targetWidth = activeBtn.offsetWidth;

    if (animate && lastPillRect && lastPillRect.groupKey === groupKey) {
      // Start at previous tab's position without transition, then glide smoothly to the new tab
      slider.style.transition = 'none';
      slider.style.transform = `translateX(${lastPillRect.left}px)`;
      slider.style.width = `${lastPillRect.width}px`;
      void slider.offsetWidth; // force reflow
      slider.style.transition = '';
      slider.style.transform = `translateX(${targetLeft}px)`;
      slider.style.width = `${targetWidth}px`;
    } else {
      slider.style.transition = 'none';
      slider.style.transform = `translateX(${targetLeft}px)`;
      slider.style.width = `${targetWidth}px`;
      requestAnimationFrame(() => {
        slider.style.transition = '';
      });
    }

    lastPillRect = { left: targetLeft, width: targetWidth, groupKey };
  };

  requestAnimationFrame(() => syncSlider(true));

  nav.querySelectorAll<HTMLButtonElement>('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const path = btn.dataset.path;
      if (!path) return;
      // Capture current active rect right before navigation
      const currentActive = nav.querySelector<HTMLButtonElement>('.nav-item.active');
      if (currentActive) {
        lastPillRect = {
          left: currentActive.offsetLeft,
          width: currentActive.offsetWidth,
          groupKey,
        };
      }
      onNavigate(path);
    });
  });

  wrap.appendChild(nav);
  return wrap;
}
