import { apiFetch } from '../../lib/api.ts';
import { esc, formatRupiah } from '../../lib/format.ts';
import { compressImageToWebp } from '../../lib/image-webp.ts';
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
  let receiptData = '';
  let submitting = false;

  const load = async (): Promise<void> => {
    try {
      const res = await apiFetch<{ expenses: MyTicket[] }>('/api/staff/expenses/mine');
      tickets = res.expenses;
    } catch {
      // ignore
    }
    render();
  };

  const render = (): void => {
    container.innerHTML = `
      <h1 class="hero-headline" style="font-size:24px;">Tiket Belanja</h1>

      <form class="card" id="kasir-ticket-form" style="margin-bottom:14px;">
        <h3 style="margin:0 0 10px;font-size:16px;font-weight:800;">+ Ajukan Tiket Pengeluaran</h3>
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
          ${receiptData ? `<div style="font-size:11px;color:var(--accent-green);margin-top:4px;">Foto struk siap dikirim</div>` : ''}
        </div>
        <button type="submit" class="btn-primary" ${submitting ? 'disabled' : ''}>
          ${submitting ? 'Mengirim Tiket...' : 'Kirim Tiket ke Admin'}
        </button>
      </form>

      <div class="card">
        <h3 style="margin:0 0 10px;font-size:15px;font-weight:800;">Riwayat Tiket Saya</h3>
        ${
          tickets.length === 0
            ? `<div style="font-size:13px;color:var(--ink-secondary);">Belum ada tiket belanja yang diajukan.</div>`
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
      </div>
    `;

    container.querySelector<HTMLInputElement>('#tk-file')?.addEventListener('change', async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      try {
        receiptData = await compressImageToWebp(f, 720, 0.65);
        render();
      } catch {
        showToast('Gagal memproses foto struk');
      }
    });

    container.querySelector<HTMLFormElement>('#kasir-ticket-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (submitting) return;
      const amount = Number(container.querySelector<HTMLInputElement>('#tk-amt')?.value || 0);
      const category = container.querySelector<HTMLSelectElement>('#tk-cat')?.value || 'Bahan';
      const description = container.querySelector<HTMLInputElement>('#tk-desc')?.value || '';
      submitting = true;
      render();
      try {
        await apiFetch('/api/staff/expenses', {
          method: 'POST',
          body: JSON.stringify({ amount, category, description, receipt_image: receiptData }),
        });
        receiptData = '';
        showToast('Tiket belanja terkirim (Menunggu Admin)');
        await load();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal mengirim tiket');
      } finally {
        submitting = false;
        render();
      }
    });
  };

  render();
  void load();
}
