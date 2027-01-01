import { apiFetch } from '../../lib/api.ts';
import { exportFinanceToExcel } from '../../lib/export-report.ts';
import { esc, formatRupiah } from '../../lib/format.ts';
import { attachPullToRefresh, attachSheetDrag, skeletonCardsHtml } from '../../lib/gestures.ts';
import { runMorphButton } from '../../lib/morph-button.ts';
import { openChatbotDrawer } from '../../components/chatbot-fab.ts';
import { showToast } from '../../components/toast.ts';

interface ExpenseItem {
  id: number;
  amount: number;
  category: string;
  description: string;
  receipt_image: string;
  status: 'pending' | 'approved' | 'rejected';
  reject_reason: string;
  submitted_by_name: string | null;
  expense_date: string;
}

interface ReportData {
  summary: {
    omzet_makanan: number;
    total_ongkir: number;
    pengeluaran_approved: number;
    laba_bersih: number;
  };
  piutang: { ready: number; po: number; total: number; ready_count: number; po_count: number };
  best_sellers: Array<{ menu_name: string; total_qty: number; avg_rating: number | null; rating_count: number }>;
}

export function renderAdminFinance(container: HTMLElement): void {
  const today = new Date().toISOString().slice(0, 10);
  let dateFrom = `${today.slice(0, 7)}-01`;
  let dateTo = today;
  let report: ReportData | null = null;
  let expenses: ExpenseItem[] = [];
  let loading = true;

  const load = async (): Promise<void> => {
    loading = true;
    render();
    try {
      const [rep, exp] = await Promise.all([
        apiFetch<ReportData>(`/api/admin/reports/summary?date_from=${dateFrom}&date_to=${dateTo}`),
        apiFetch<{ expenses: ExpenseItem[] }>('/api/admin/expenses'),
      ]);
      report = rep;
      expenses = exp.expenses;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat laporan');
    } finally {
      loading = false;
      render();
    }
  };

  const openExpenseSheet = (): void => {
    const backdrop = document.createElement('div');
    backdrop.className = 'sheet-backdrop';
    backdrop.innerHTML = `
      <div class="sheet-panel">
        <div class="sheet-handle"></div>
        <h3 style="margin:0 0 12px;font-size:18px;font-weight:800;">Catat Pengeluaran Langsung</h3>
        <form id="admin-exp-sheet-form">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="field">
              <label>Nominal (Rp)</label>
              <input class="input mono" id="exp-amt" type="number" min="1" required placeholder="50000" />
            </div>
            <div class="field">
              <label>Kategori</label>
              <select class="select" id="exp-cat">
                <option value="Bahan">Bahan Baku</option>
                <option value="Kemasan">Kemasan / Box</option>
                <option value="Gas">Gas / Listrik</option>
                <option value="Lainnya">Lainnya</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label>Keterangan</label>
            <input class="input" id="exp-desc" required placeholder="Misal: Beli ayam giling 2kg" />
          </div>
          <button type="submit" class="btn-primary" id="exp-submit-btn">Simpan Pengeluaran</button>
        </form>
      </div>
    `;
    const panel = backdrop.querySelector<HTMLElement>('.sheet-panel')!;
    const closeSheet = attachSheetDrag(backdrop, panel);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeSheet();
    });
    backdrop.querySelector<HTMLFormElement>('#admin-exp-sheet-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = backdrop.querySelector<HTMLButtonElement>('#exp-submit-btn');
      if (!btn) return;
      const amount = Number(backdrop.querySelector<HTMLInputElement>('#exp-amt')?.value || 0);
      const category = backdrop.querySelector<HTMLSelectElement>('#exp-cat')?.value || 'Bahan';
      const description = backdrop.querySelector<HTMLInputElement>('#exp-desc')?.value || '';
      try {
        await runMorphButton(
          btn,
          () =>
            apiFetch('/api/staff/expenses', {
              method: 'POST',
              body: JSON.stringify({ amount, category, description }),
            }),
          'Pengeluaran Tercatat!'
        );
        closeSheet();
        void load();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal catat pengeluaran');
      }
    });
    document.body.appendChild(backdrop);
  };

  const render = (): void => {
    const pendingTickets = expenses.filter((e) => e.status === 'pending');

    document.querySelector('.fab-primary')?.remove();
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'fab-primary';
    fab.textContent = '+ Belanja';
    fab.addEventListener('click', openExpenseSheet);
    document.body.appendChild(fab);

    container.innerHTML = `
      <div class="sticky-top">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h1 class="hero-headline" style="font-size:22px;margin:0;">Keuangan</h1>
          <div style="display:flex;gap:6px;align-items:center;">
            <button type="button" class="btn-sm btn-sm-green" id="btn-export-xlsx" ${!report ? 'disabled' : ''}>Excel</button>
            <button type="button" class="icon-btn" style="width:36px;height:36px;font-weight:800;color:var(--brand-maroon);" id="fin-help-btn" aria-label="Bantuan">?</button>
          </div>
        </div>
      </div>

      <form class="card" id="period-form" style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:end;margin-bottom:12px;">
        <div class="field" style="margin:0;">
          <label>Dari</label>
          <input class="input" type="date" id="dt-from" value="${esc(dateFrom)}" />
        </div>
        <div class="field" style="margin:0;">
          <label>Sampai</label>
          <input class="input" type="date" id="dt-to" value="${esc(dateTo)}" />
        </div>
        <button type="submit" class="btn-primary" style="width:auto;min-height:44px;padding:0 16px;">Filter</button>
      </form>

      ${
        loading || !report
          ? skeletonCardsHtml(3)
          : `
        <div class="kpi-snap-row">
          <div class="kpi-card">
            <div class="kpi-label">Omzet Makanan</div>
            <div class="kpi-val price-text">${formatRupiah(report.summary.omzet_makanan)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Laba Bersih</div>
            <div class="kpi-val price-text">${formatRupiah(report.summary.laba_bersih)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Pengeluaran</div>
            <div class="kpi-val mono" style="color:var(--brand-maroon);">${formatRupiah(report.summary.pengeluaran_approved)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Ongkir (Terpisah)</div>
            <div class="kpi-val mono">${formatRupiah(report.summary.total_ongkir)}</div>
          </div>
        </div>

        <div class="card" style="margin-bottom:12px;">
          <div style="font-size:13px;font-weight:700;margin-bottom:4px;">Piutang (Belum Lunas)</div>
          <div style="display:flex;justify-content:space-between;font-size:13px;">
            <span>Ready (${report.piutang.ready_count}): <strong class="mono">${formatRupiah(report.piutang.ready)}</strong></span>
            <span>PO (${report.piutang.po_count}): <strong class="mono">${formatRupiah(report.piutang.po)}</strong></span>
          </div>
        </div>`
      }

      ${
        pendingTickets.length > 0
          ? `
        <div class="card" style="border-color:var(--brand-maroon);margin-bottom:12px;">
          <h3 style="margin:0 0 10px;font-size:16px;font-weight:800;color:var(--brand-maroon);">
            Tiket Belanja Kasir Menunggu (${pendingTickets.length})
          </h3>
          ${pendingTickets
            .map(
              (t) => `
            <div style="padding:10px;background:var(--bg-canvas);border-radius:14px;margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;font-size:14px;">
                <strong>${esc(t.category)} — ${esc(t.description)}</strong>
                <span class="mono" style="font-weight:800;">${formatRupiah(t.amount)}</span>
              </div>
              <div style="font-size:11px;color:var(--ink-secondary);margin:3px 0 8px;">
                Diajukan oleh ${esc(t.submitted_by_name || 'Kasir')} · ${esc(t.expense_date)}
              </div>
              ${t.receipt_image ? `<img src="${esc(t.receipt_image)}" alt="Struk" style="max-width:100%;max-height:160px;border-radius:10px;margin-bottom:8px;" />` : ''}
              <div style="display:flex;gap:8px;">
                <button type="button" class="btn-sm btn-sm-green" data-approve="${t.id}">Setujui</button>
                <button type="button" class="btn-sm" style="color:var(--brand-maroon);" data-reject="${t.id}">Tolak</button>
              </div>
            </div>`
            )
            .join('')}
        </div>`
          : ''
      }

      <div class="card">
        <h3 style="margin:0 0 10px;font-size:15px;font-weight:800;">Riwayat Pengeluaran Terbaru</h3>
        ${
          expenses.length === 0
            ? `<div style="font-size:13px;color:var(--ink-secondary);">Belum ada pengeluaran tercatat. Tap tombol <strong>+ Belanja</strong> di kanan bawah.</div>`
            : expenses
                .slice(0, 15)
                .map(
                  (e) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border-subtle);font-size:13px;">
                  <div>
                    <strong>${esc(e.description)}</strong>
                    <div style="font-size:11px;color:var(--ink-secondary);">${esc(e.expense_date)} · ${esc(e.category)} · ${esc(e.submitted_by_name || '-')}</div>
                  </div>
                  <div style="text-align:right;">
                    <div class="mono" style="font-weight:700;">${formatRupiah(e.amount)}</div>
                    <span class="tag ${e.status === 'approved' ? 'tag-green' : e.status === 'pending' ? 'tag-baru' : 'tag-dibatalkan'}">${esc(e.status)}</span>
                  </div>
                </div>`
                )
                .join('')
        }
      </div>
    `;

    container.querySelector('#fin-help-btn')?.addEventListener('click', () => openChatbotDrawer('admin'));
    container.querySelector<HTMLFormElement>('#period-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      dateFrom = container.querySelector<HTMLInputElement>('#dt-from')?.value || dateFrom;
      dateTo = container.querySelector<HTMLInputElement>('#dt-to')?.value || dateTo;
      void load();
    });

    container.querySelector('#btn-export-xlsx')?.addEventListener('click', () => {
      if (!report) return;
      exportFinanceToExcel({
        periodLabel: `${dateFrom}_sd_${dateTo}`,
        summary: report.summary,
        piutang: report.piutang,
        bestSellers: report.best_sellers,
        expenses: expenses.map((e) => ({ ...e, submitted_by_name: e.submitted_by_name || '-' })),
      });
      showToast('File Excel laporan diunduh');
    });

    container.querySelectorAll<HTMLButtonElement>('[data-approve]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/admin/expenses/${b.dataset.approve}/review`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'approved' }),
          });
          showToast('Tiket disetujui');
          void load();
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Gagal menyetujui');
        }
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-reject]').forEach((b) => {
      b.addEventListener('click', async () => {
        const reason = window.prompt('Alasan penolakan tiket:') || '';
        try {
          await apiFetch(`/api/admin/expenses/${b.dataset.reject}/review`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'rejected', reject_reason: reason }),
          });
          showToast('Tiket ditolak');
          void load();
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Gagal menolak');
        }
      });
    });
  };

  render();
  attachPullToRefresh(() => load());
  void load();
}
