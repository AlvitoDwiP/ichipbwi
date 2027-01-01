import { apiFetch } from '../../lib/api.ts';
import { esc, formatRupiah } from '../../lib/format.ts';
import { attachPullToRefresh, attachSheetDrag, skeletonCardsHtml } from '../../lib/gestures.ts';
import { compressImageToWebp } from '../../lib/image-webp.ts';
import { runMorphButton } from '../../lib/morph-button.ts';
import { openChatbotDrawer } from '../../components/chatbot-fab.ts';
import { showToast } from '../../components/toast.ts';

interface MyTicket {
  id: number;
  amount: number;
  category: string;
  description: string;
  status: 'pending' | 'approved' | 'rejected';
  reject_reason: string;
  expense_date: string;
}

export function renderKasirTickets(container: HTMLElement): void {
  let tickets: MyTicket[] = [];
  let loading = true;

  const load = async (): Promise<void> => {
    loading = true;
    render();
    try {
      const res = await apiFetch<{ expenses: MyTicket[] }>('/api/staff/expenses/mine');
      tickets = res.expenses;
    } catch {
      // ignore
    } finally {
      loading = false;
      render();
    }
  };

  const openTicketSheet = (): void => {
    let receiptData = '';
    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop';
    backdrop.innerHTML = `
      <div class="sheet-panel">
        <div class="sheet-handle"></div>
        <h3 style="margin:0 0 12px;font-size:18px;font-weight:800;">Ajukan Tiket Belanja</h3>
        <form id="kasir-ticket-sheet-form">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="field">
              <label>Nominal (Rp)</label>
              <input class="input mono" id="tk-amt" type="number" min="1" required placeholder="22000" />
            </div>
            <div class="field">
              <label>Kategori</label>
              <select class="select" id="tk-cat">
                <option value="Bahan">Bahan</option>
                <option value="Kemasan">Kemasan / Plastik</option>
                <option value="Gas">Gas / Es</option>
                <option value="Lainnya">Lainnya</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label>Keterangan Belanja</label>
            <input class="input" id="tk-desc" required placeholder="Misal: Beli gas 3kg warung sebelah" />
          </div>
          <div class="field">
            <label>Foto Struk (Opsional)</label>
            <input class="input" type="file" accept="image/*" id="tk-file" style="padding:8px;" />
            <div id="tk-file-status" style="font-size:11px;color:var(--accent-green);margin-top:4px;"></div>
          </div>
          <button type="submit" class="btn-primary" id="tk-submit-btn">Kirim Tiket ke Admin</button>
        </form>
      </div>
    `;
    const panel = backdrop.querySelector<HTMLElement>('.sheet-panel')!;
    const closeSheet = attachSheetDrag(backdrop, panel);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeSheet();
    });
    backdrop.querySelector<HTMLInputElement>('#tk-file')?.addEventListener('change', async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      try {
        receiptData = await compressImageToWebp(f, 720, 0.65);
        const st = backdrop.querySelector('#tk-file-status');
        if (st) st.textContent = 'Foto struk siap dikirim';
      } catch {
        showToast('Gagal memproses foto struk');
      }
    });
    backdrop.querySelector<HTMLFormElement>('#kasir-ticket-sheet-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = backdrop.querySelector<HTMLButtonElement>('#tk-submit-btn');
      if (!btn) return;
      const amount = Number(backdrop.querySelector<HTMLInputElement>('#tk-amt')?.value || 0);
      const category = backdrop.querySelector<HTMLSelectElement>('#tk-cat')?.value || 'Bahan';
      const description = backdrop.querySelector<HTMLInputElement>('#tk-desc')?.value || '';
      try {
        await runMorphButton(
          btn,
          () =>
            apiFetch('/api/staff/expenses', {
              method: 'POST',
              body: JSON.stringify({ amount, category, description, receipt_image: receiptData }),
            }),
          'Tiket Terkirim!'
        );
        closeSheet();
        void load();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal mengirim tiket');
      }
    });
    document.body.appendChild(backdrop);
  };

  const render = (): void => {
    document.querySelector('.fab-primary')?.remove();
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'fab-primary';
    fab.textContent = '+ Ajukan Tiket';
    fab.addEventListener('click', openTicketSheet);
    document.body.appendChild(fab);

    container.innerHTML = `
      <div class="sticky-top">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h1 class="hero-headline" style="font-size:22px;margin:0;">Tiket Belanja</h1>
          <button type="button" class="icon-btn" style="width:36px;height:36px;font-weight:800;color:var(--brand-maroon);" id="tk-help-btn" aria-label="Bantuan">?</button>
        </div>
      </div>

      ${
        loading
          ? skeletonCardsHtml(3)
          : `
        <div class="card">
          <h3 style="margin:0 0 10px;font-size:15px;font-weight:800;">Riwayat Tiket Saya</h3>
          ${
            tickets.length === 0
              ? `<div style="font-size:13px;color:var(--ink-secondary);">Belum ada tiket belanja. Tap tombol <strong>+ Ajukan Tiket</strong> di kanan bawah.</div>`
              : tickets
                  .map((t) => {
                    const label =
                      t.status === 'approved' ? 'Disetujui' : t.status === 'rejected' ? 'Ditolak' : 'Menunggu';
                    const cls =
                      t.status === 'approved' ? 'tag-green' : t.status === 'rejected' ? 'tag-dibatalkan' : 'tag-baru';
                    return `
                      <div style="padding:10px 0;border-bottom:1px solid var(--border-subtle);font-size:13px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                          <strong>${esc(t.category)} — ${esc(t.description)}</strong>
                          <span class="mono" style="font-weight:700;">${formatRupiah(t.amount)}</span>
                        </div>
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
                          <span style="font-size:11px;color:var(--ink-secondary);">${esc(t.expense_date)}</span>
                          <span class="tag ${cls}">${label}</span>
                        </div>
                        ${t.reject_reason ? `<div style="font-size:12px;color:var(--brand-maroon);margin-top:4px;">Alasan: ${esc(t.reject_reason)}</div>` : ''}
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>`
      }
    `;

    container.querySelector('#tk-help-btn')?.addEventListener('click', () => openChatbotDrawer('kasir'));
  };

  render();
  attachPullToRefresh(() => load());
  void load();
}
