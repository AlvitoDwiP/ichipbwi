import type { PublicCatalogResponse } from '../../lib/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { esc, formatRupiah } from '../../lib/format.ts';
import { compressImageToWebp } from '../../lib/image-webp.ts';
import { showToast } from '../../components/toast.ts';

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  role: string;
  is_active: number;
}

export function renderAdminManage(
  container: HTMLElement,
  onCatalogMutated: () => Promise<PublicCatalogResponse>,
  onLogout: () => void
): void {
  let catalog: PublicCatalogResponse | null = null;
  let users: UserRow[] = [];
  let newMenuImg = '';

  const load = async (): Promise<void> => {
    try {
      const [cat, usr] = await Promise.all([
        apiFetch<PublicCatalogResponse>('/api/admin/catalog'),
        apiFetch<{ users: UserRow[] }>('/api/admin/users'),
      ]);
      catalog = cat;
      users = usr.users;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat data kelola');
    }
    render();
  };

  const render = (): void => {
    if (!catalog) {
      container.innerHTML = `<div class="card empty-state">Memuat pengaturan...</div>`;
      return;
    }

    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <h1 class="hero-headline" style="font-size:24px;margin:0;">Kelola Toko</h1>
        <button type="button" class="btn-sm" id="btn-logout">Keluar</button>
      </div>

      <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;">
        <div>
          <div style="font-weight:800;font-size:15px;">Sesi Ready Hari Ini</div>
          <div style="font-size:12px;color:var(--ink-secondary);">Matikan jika hari ini hanya buka Batch PO</div>
        </div>
        <button type="button" class="switch-btn ${catalog.ready_open ? 'on' : ''}" id="sw-ready-open" aria-label="Toggle Ready Hari Ini"></button>
      </div>

      <div class="card" style="margin-bottom:12px;">
        <h3 style="margin:0 0 10px;font-size:16px;font-weight:800;">Batch PO / Event</h3>
        <form id="new-batch-form" style="display:grid;grid-template-columns:1.2fr 1fr auto;gap:6px;margin-bottom:10px;">
          <input class="input" id="bt-name" required placeholder="Nama PO (mis: PO Jumat)" />
          <input class="input" id="bt-date" type="date" required />
          <button type="submit" class="btn-sm btn-sm-maroon" style="min-height:44px;">+ Buka</button>
        </form>
        ${catalog.open_batches
          .map(
            (b) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border-subtle);font-size:13px;">
            <div><strong>${esc(b.name)}</strong> <span class="mono" style="font-size:11px;color:var(--ink-secondary);">(${esc(b.batch_date)})</span></div>
            <button type="button" class="btn-sm ${b.status === 'open' ? 'btn-sm-green' : ''}" data-toggle-batch="${b.id}" data-status="${b.status}" data-name="${esc(b.name)}" data-date="${esc(b.batch_date)}">
              ${b.status === 'open' ? 'Buka (Tutup?)' : 'Tutup (Buka?)'}
            </button>
          </div>`
          )
          .join('')}
      </div>

      <div class="card" style="margin-bottom:12px;">
        <h3 style="margin:0 0 10px;font-size:16px;font-weight:800;">Daftar Menu & Stok Ready</h3>
        ${catalog.menus
          .filter((m) => m.is_active)
          .map(
            (m) => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border-subtle);">
            <div>
              <div style="font-weight:700;font-size:14px;">${esc(m.name)}</div>
              <div class="mono" style="font-size:11px;color:var(--ink-secondary);">
                ${m.variants.map((v) => `${esc(v.label)} ${formatRupiah(v.price)}`).join(' · ')}
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" class="switch-btn ${m.is_ready_available ? 'on' : ''}" data-menu-ready="${m.id}" data-val="${m.is_ready_available ? '1' : '0'}" title="Stok Ready"></button>
              <button type="button" class="btn-sm" style="color:var(--brand-maroon);" data-archive-menu="${m.id}">Arsip</button>
            </div>
          </div>`
          )
          .join('')}

        <form id="new-menu-form" style="margin-top:12px;padding-top:12px;border-top:1px dashed var(--border-subtle);">
          <div style="font-weight:800;font-size:14px;margin-bottom:8px;">+ Tambah Menu Baru</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="field"><label>Nama Menu</label><input class="input" id="nm-name" required placeholder="Misal: Dimsum Keju" /></div>
            <div class="field">
              <label>Kategori</label>
              <select class="select" id="nm-cat">
                ${catalog.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="field"><label>Label Varian 1</label><input class="input" id="nm-v1-lbl" required value="Isi 6" /></div>
            <div class="field"><label>Harga Varian 1 (Rp)</label><input class="input mono" id="nm-v1-prc" type="number" min="0" required placeholder="25000" /></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="field"><label>Varian 2 (Opsional)</label><input class="input" id="nm-v2-lbl" placeholder="Isi 16" /></div>
            <div class="field"><label>Harga Varian 2</label><input class="input mono" id="nm-v2-prc" type="number" min="0" placeholder="65000" /></div>
          </div>
          <div class="field"><label>Deskripsi Singkat</label><input class="input" id="nm-desc" placeholder="Deskripsi menu di halaman pelanggan" /></div>
          <div class="field"><label>Foto Menu (Opsional, auto-kompres WebP)</label><input class="input" type="file" accept="image/*" id="nm-img" style="padding:8px;" /></div>
          <button type="submit" class="btn-primary">Simpan Menu Baru</button>
        </form>
      </div>

      <div class="card" style="margin-bottom:12px;">
        <h3 style="margin:0 0 10px;font-size:16px;font-weight:800;">Akun Kasir & Admin</h3>
        ${users
          .map(
            (u) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border-subtle);font-size:13px;">
            <div><strong>${esc(u.display_name)}</strong> <span class="mono" style="font-size:11px;color:var(--ink-secondary);">@${esc(u.username)} · ${esc(u.role)}</span></div>
            <span class="tag ${u.is_active ? 'tag-green' : 'tag-dibatalkan'}">${u.is_active ? 'Aktif' : 'Nonaktif'}</span>
          </div>`
          )
          .join('')}
        <form id="new-kasir-form" style="margin-top:10px;display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <input class="input" id="uk-user" required placeholder="Username kasir" />
          <input class="input" id="uk-name" required placeholder="Nama kasir" />
          <input class="input" id="uk-pass" type="password" required minlength="6" placeholder="Password (min 6)" />
          <button type="submit" class="btn-primary" style="min-height:44px;">+ Buat Kasir</button>
        </form>
      </div>
    `;

    container.querySelector('#btn-logout')?.addEventListener('click', onLogout);

    container.querySelector('#sw-ready-open')?.addEventListener('click', async () => {
      if (!catalog) return;
      await apiFetch('/api/staff/store/ready-open', {
        method: 'PATCH',
        body: JSON.stringify({ value: !catalog.ready_open }),
      });
      showToast(!catalog.ready_open ? 'Ready Hari Ini DIBUKA' : 'Ready Hari Ini DITUTUP');
      await onCatalogMutated();
      await load();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-menu-ready]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextVal = btn.dataset.val !== '1';
        await apiFetch(`/api/staff/menus/${btn.dataset.menuReady}/ready`, {
          method: 'PATCH',
          body: JSON.stringify({ value: nextVal }),
        });
        showToast(nextVal ? 'Stok Ready aktif' : 'Stok Ready dimatikan (PO tetap buka)');
        await onCatalogMutated();
        await load();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-archive-menu]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!window.confirm('Arsipkan menu ini dari katalog pelanggan?')) return;
        await apiFetch(`/api/admin/menus/${btn.dataset.archiveMenu}`, { method: 'DELETE' });
        showToast('Menu diarsipkan');
        await onCatalogMutated();
        await load();
      });
    });

    container.querySelector<HTMLInputElement>('#nm-img')?.addEventListener('change', async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) newMenuImg = await compressImageToWebp(f, 400, 0.72);
    });

    container.querySelector<HTMLFormElement>('#new-menu-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const variants = [
        {
          label: container.querySelector<HTMLInputElement>('#nm-v1-lbl')?.value || 'Porsi',
          price: Number(container.querySelector<HTMLInputElement>('#nm-v1-prc')?.value || 0),
        },
      ];
      const v2Lbl = (container.querySelector<HTMLInputElement>('#nm-v2-lbl')?.value || '').trim();
      const v2Prc = Number(container.querySelector<HTMLInputElement>('#nm-v2-prc')?.value || 0);
      if (v2Lbl && v2Prc > 0) variants.push({ label: v2Lbl, price: v2Prc });

      try {
        await apiFetch('/api/admin/menus', {
          method: 'POST',
          body: JSON.stringify({
            category_id: Number(container.querySelector<HTMLSelectElement>('#nm-cat')?.value || 1),
            name: container.querySelector<HTMLInputElement>('#nm-name')?.value || '',
            description: container.querySelector<HTMLInputElement>('#nm-desc')?.value || '',
            image_data: newMenuImg,
            has_sauce_option: true,
            sauce_options: ['Chili Oil', 'Hot Lava'],
            variants,
          }),
        });
        newMenuImg = '';
        showToast('Menu baru ditambahkan ke katalog pelanggan!');
        await onCatalogMutated();
        await load();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal tambah menu');
      }
    });

    container.querySelector<HTMLFormElement>('#new-batch-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = container.querySelector<HTMLInputElement>('#bt-name')?.value || '';
      const batch_date = container.querySelector<HTMLInputElement>('#bt-date')?.value || '';
      try {
        await apiFetch('/api/admin/batches', {
          method: 'POST',
          body: JSON.stringify({ name, batch_date }),
        });
        showToast('Batch PO dibuka!');
        await onCatalogMutated();
        await load();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal buka PO');
      }
    });

    container.querySelectorAll<HTMLButtonElement>('[data-toggle-batch]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextStatus = btn.dataset.status === 'open' ? 'closed' : 'open';
        await apiFetch(`/api/admin/batches/${btn.dataset.toggleBatch}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: btn.dataset.name,
            batch_date: btn.dataset.date,
            status: nextStatus,
          }),
        });
        showToast(`Batch PO ${nextStatus === 'open' ? 'dibuka' : 'ditutup'}`);
        await onCatalogMutated();
        await load();
      });
    });

    container.querySelector<HTMLFormElement>('#new-kasir-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            username: container.querySelector<HTMLInputElement>('#uk-user')?.value || '',
            display_name: container.querySelector<HTMLInputElement>('#uk-name')?.value || '',
            password: container.querySelector<HTMLInputElement>('#uk-pass')?.value || '',
            role: 'kasir',
          }),
        });
        showToast('Akun kasir berhasil dibuat');
        await load();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal membuat akun kasir');
      }
    });
  };

  render();
  void load();
}
