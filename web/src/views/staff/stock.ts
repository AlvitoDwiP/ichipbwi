import type { PublicCatalogResponse } from '../../lib/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { esc } from '../../lib/format.ts';
import { attachPullToRefresh, skeletonCardsHtml } from '../../lib/gestures.ts';
import { openChatbotDrawer } from '../../components/chatbot-fab.ts';
import { showToast } from '../../components/toast.ts';

export function renderKasirStock(
  container: HTMLElement,
  onCatalogMutated: () => Promise<PublicCatalogResponse>,
  onLogout: () => void
): void {
  let catalog: PublicCatalogResponse | null = null;

  const load = async (): Promise<void> => {
    catalog = await apiFetch<PublicCatalogResponse>('/api/admin/catalog');
    render();
  };

  const render = (): void => {
    if (!catalog) {
      container.innerHTML = skeletonCardsHtml(4);
      return;
    }

    container.innerHTML = `
      <div class="sticky-top">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h1 class="hero-headline" style="font-size:22px;margin:0;">Stok Ready</h1>
          <div style="display:flex;gap:6px;align-items:center;">
            <button type="button" class="icon-btn" style="width:36px;height:36px;font-weight:800;color:var(--brand-maroon);" id="ks-help-btn" aria-label="Bantuan">?</button>
            <button type="button" class="btn-sm" id="ks-logout">Keluar</button>
          </div>
        </div>
      </div>

      <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;">
        <div>
          <div style="font-weight:800;font-size:15px;">Buka Sesi Ready Hari Ini</div>
          <div style="font-size:12px;color:var(--ink-secondary);">Matikan jika toko hari ini hanya menerima PO</div>
        </div>
        <button type="button" class="switch-btn ${catalog.ready_open ? 'on' : ''}" id="ks-ready-open"></button>
      </div>

      <div class="card">
        <h3 style="margin:0 0 6px;font-size:16px;font-weight:800;">Ketersediaan Menu Ready</h3>
        <p style="margin:0 0 10px;font-size:12px;color:var(--ink-secondary);">
          Mematikan menu di sini hanya menutup <strong>Ready Hari Ini</strong> — pelanggan tetap bisa pesan untuk Batch PO berikutnya.
        </p>
        ${catalog.menus
          .filter((m) => m.is_active)
          .map(
            (m) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid var(--border-subtle);">
            <div>
              <div style="font-weight:700;font-size:14px;">${esc(m.name)}</div>
              <div style="font-size:11px;color:var(--ink-secondary);">${m.is_ready_available ? 'Tersedia Ready' : 'Habis Ready (PO tetap buka)'}</div>
            </div>
            <button type="button" class="switch-btn ${m.is_ready_available ? 'on' : ''}" data-ks-menu="${m.id}" data-val="${m.is_ready_available ? '1' : '0'}"></button>
          </div>`
          )
          .join('')}
      </div>
    `;

    container.querySelector('#ks-help-btn')?.addEventListener('click', () => openChatbotDrawer('kasir'));
    container.querySelector('#ks-logout')?.addEventListener('click', onLogout);
    container.querySelector('#ks-ready-open')?.addEventListener('click', async () => {
      if (!catalog) return;
      await apiFetch('/api/staff/store/ready-open', {
        method: 'PATCH',
        body: JSON.stringify({ value: !catalog.ready_open }),
      });
      showToast(!catalog.ready_open ? 'Ready Hari Ini dibuka' : 'Ready Hari Ini ditutup');
      await onCatalogMutated();
      await load();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-ks-menu]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextVal = btn.dataset.val !== '1';
        await apiFetch(`/api/staff/menus/${btn.dataset.ksMenu}/ready`, {
          method: 'PATCH',
          body: JSON.stringify({ value: nextVal }),
        });
        showToast(nextVal ? 'Menu tersedia Ready' : 'Menu ditandai habis Ready');
        await onCatalogMutated();
        await load();
      });
    });
  };

  render();
  attachPullToRefresh(() => load());
  void load();
}
