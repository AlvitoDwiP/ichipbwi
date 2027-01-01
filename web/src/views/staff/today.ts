import type { AuthUser, PublicCatalogResponse } from '../../lib/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { esc, formatRupiah } from '../../lib/format.ts';
import { attachPullToRefresh, skeletonCardsHtml } from '../../lib/gestures.ts';
import { openChatbotDrawer } from '../../components/chatbot-fab.ts';
import { openOrderEditorSheet } from '../../components/order-editor-sheet.ts';
import { navigate } from '../../router.ts';

interface RekapResponse {
  total_boxes: number;
  items: Array<{ menu_name: string; variant_label: string; total_qty: number }>;
  sauces: Record<string, number>;
  special_notes: Array<{ order_code: string; customer_name: string; addon_name: string; note: string }>;
}

interface ReportSummaryResponse {
  summary: { omzet_makanan: number; total_ongkir: number; pengeluaran_approved: number; laba_bersih: number };
  piutang: { ready: number; ready_count: number; po: number; po_count: number; total: number };
  pending_expense_tickets: number;
  best_sellers: Array<{ menu_name: string; total_qty: number; avg_rating: number | null }>;
}

export function renderStaffToday(
  container: HTMLElement,
  user: AuthUser,
  catalog: PublicCatalogResponse
): void {
  let rekapFilter: 'ready' | 'po' = 'ready';
  let selectedBatchId: number | null = catalog.open_batches[0]?.id ?? null;
  let rekap: RekapResponse | null = null;
  let report: ReportSummaryResponse | null = null;

  const loadData = async (): Promise<void> => {
    const qs =
      rekapFilter === 'po' && selectedBatchId
        ? `?order_type=po&batch_id=${selectedBatchId}`
        : '?order_type=ready';

    const tasks: Array<Promise<void>> = [
      apiFetch<RekapResponse>(`/api/staff/rekap-masak${qs}`).then((r) => {
        rekap = r;
      }),
    ];
    if (user.role === 'admin') {
      const today = new Date().toISOString().slice(0, 10);
      tasks.push(
        apiFetch<ReportSummaryResponse>(`/api/admin/reports/summary?date_from=${today}&date_to=${today}`).then(
          (r) => {
            report = r;
          }
        )
      );
    }
    await Promise.allSettled(tasks);
    render();
  };

  const render = (): void => {
    const sauceList = rekap
      ? Object.entries(rekap.sauces)
          .map(([k, v]) => `<span class="tag tag-green">${esc(k)}: ${v}</span>`)
          .join(' ')
      : '';

    document.querySelector('.fab-primary')?.remove();
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'fab-primary';
    fab.textContent = '+ Scan WA';
    fab.addEventListener('click', () => {
      openOrderEditorSheet(catalog, 'scan', null, () => void loadData());
    });
    document.body.appendChild(fab);

    container.innerHTML = `
      <div class="sticky-top">
        <header class="topbar" style="margin-bottom:0;">
          <div class="brand-lockup">
            <div class="brand-badge"><img src="/logo-ichip.jpg" alt="ichip" /></div>
            <div>
              <div class="brand-title">ichip · ${user.role === 'admin' ? 'Admin' : 'Kasir'}</div>
              <div class="brand-sub">Halo, ${esc(user.display_name)}</div>
            </div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <button type="button" class="icon-btn" style="width:36px;height:36px;font-weight:800;color:var(--brand-maroon);" id="open-help-btn" aria-label="Bantuan">?</button>
            <button type="button" class="btn-sm" id="open-client-btn">Web</button>
          </div>
        </header>
      </div>

      <div class="action-pair">
        <button type="button" class="btn-primary" id="btn-scan-wa">Scan Chat WA</button>
        <button type="button" class="btn-secondary" id="btn-manual-order">+ Manual</button>
      </div>

      ${
        user.role === 'admin' && report
          ? `
        <div class="kpi-snap-row">
          <div class="kpi-card">
            <div class="kpi-label">Omzet Hari Ini</div>
            <div class="kpi-val price-text">${formatRupiah(report.summary.omzet_makanan)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Belum Lunas</div>
            <div class="kpi-val mono" style="color:var(--brand-maroon);">${formatRupiah(report.piutang.total)}</div>
            <div style="font-size:11px;color:var(--ink-secondary);">Ready: ${report.piutang.ready_count} · PO: ${report.piutang.po_count}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Laba Hari Ini</div>
            <div class="kpi-val price-text">${formatRupiah(report.summary.laba_bersih)}</div>
          </div>
        </div>
        ${
          report.pending_expense_tickets > 0
            ? `<div class="card" style="background:var(--status-baru-bg);margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;">
                <span style="font-size:13px;font-weight:700;color:var(--status-baru-fg);">${report.pending_expense_tickets} tiket belanja kasir menunggu persetujuan</span>
                <button type="button" class="btn-sm btn-sm-maroon" id="go-review-tickets">Cek</button>
              </div>`
            : ''
        }`
          : ''
      }

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
          <div>
            <h2 style="margin:0;font-size:17px;font-weight:800;">Rekap Masak Dapur</h2>
            <div style="font-size:12px;color:var(--ink-secondary);">Total order aktif (Baru + Disiapkan)</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn-sm ${rekapFilter === 'ready' ? 'btn-sm-maroon' : ''}" id="rk-ready">Ready</button>
            <button type="button" class="btn-sm ${rekapFilter === 'po' ? 'btn-sm-maroon' : ''}" id="rk-po" ${catalog.open_batches.length ? '' : 'disabled'}>Batch PO</button>
          </div>
        </div>

        ${
          rekapFilter === 'po' && catalog.open_batches.length > 0
            ? `
          <div class="field">
            <select class="select" id="rk-batch-sel">
              ${catalog.open_batches
                .map(
                  (b) =>
                    `<option value="${b.id}" ${b.id === selectedBatchId ? 'selected' : ''}>${esc(b.name)} (${esc(b.batch_date)})</option>`
                )
                .join('')}
            </select>
          </div>`
            : ''
        }

        ${
          !rekap
            ? skeletonCardsHtml(2)
            : rekap.items.length === 0
              ? `<div style="font-size:13px;color:var(--ink-secondary);padding:8px 0;">Belum ada antrean masak untuk sesi ini.</div>`
              : `
            <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:10px;">
              ${rekap.items
                .map(
                  (it) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;background:var(--bg-canvas);border-radius:12px;">
                  <div><strong>${esc(it.menu_name)}</strong> <span style="font-size:12px;color:var(--ink-secondary);">(${esc(it.variant_label)})</span></div>
                  <span class="mono" style="font-weight:800;color:var(--brand-maroon);font-size:15px;">${it.total_qty}x</span>
                </div>`
                )
                .join('')}
            </div>
            ${sauceList ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">${sauceList}</div>` : ''}
            ${
              rekap.special_notes.length > 0
                ? `<div style="background:var(--brand-maroon-soft);padding:10px;border-radius:12px;font-size:12px;">
                    <strong style="color:var(--brand-maroon);">Catatan Khusus (Huruf Keju, dll):</strong>
                    ${rekap.special_notes
                      .map((n) => `<div>• ${esc(n.customer_name)}: ${esc(n.addon_name)} — "${esc(n.note)}"</div>`)
                      .join('')}
                  </div>`
                : ''
            }`
        }
      </div>

      ${
        user.role === 'admin' && report && report.best_sellers.length > 0
          ? `
        <div class="card" style="margin-top:12px;">
          <h3 style="margin:0 0 10px;font-size:16px;font-weight:800;">Best Seller (Rating + Terjual)</h3>
          ${report.best_sellers
            .slice(0, 5)
            .map(
              (b, idx) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border-subtle);font-size:13px;">
              <div><strong>#${idx + 1} ${esc(b.menu_name)}</strong></div>
              <div class="mono" style="font-size:12px;">
                ${b.avg_rating ? `★${b.avg_rating.toFixed(1)} · ` : ''}${b.total_qty} terjual
              </div>
            </div>`
            )
            .join('')}
        </div>`
          : ''
      }
    `;

    container.querySelector('#open-help-btn')?.addEventListener('click', () => openChatbotDrawer(user.role));
    container.querySelector('#open-client-btn')?.addEventListener('click', () => navigate('/'));
    container.querySelector('#go-review-tickets')?.addEventListener('click', () => navigate('/admin/uang'));
    container.querySelector('#btn-scan-wa')?.addEventListener('click', () => {
      openOrderEditorSheet(catalog, 'scan', null, () => void loadData());
    });
    container.querySelector('#btn-manual-order')?.addEventListener('click', () => {
      openOrderEditorSheet(catalog, 'manual', null, () => void loadData());
    });
    container.querySelector('#rk-ready')?.addEventListener('click', () => {
      rekapFilter = 'ready';
      void loadData();
    });
    container.querySelector('#rk-po')?.addEventListener('click', () => {
      rekapFilter = 'po';
      void loadData();
    });
    container.querySelector<HTMLSelectElement>('#rk-batch-sel')?.addEventListener('change', (e) => {
      selectedBatchId = Number((e.target as HTMLSelectElement).value);
      void loadData();
    });
  };

  render();
  attachPullToRefresh(() => loadData());
  void loadData();
}
