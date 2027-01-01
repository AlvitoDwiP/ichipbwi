import type { PublicTrackingResponse } from '../../lib/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { loadLastOrderCode, saveLastOrderCode } from '../../lib/cart.ts';
import { esc, formatRupiah, paymentLabel, statusLabel } from '../../lib/format.ts';
import { attachPullToRefresh, skeletonCardsHtml } from '../../lib/gestures.ts';
import { runMorphButton } from '../../lib/morph-button.ts';
import { showToast } from '../../components/toast.ts';
import { navigate } from '../../router.ts';

export function renderPublicTracking(container: HTMLElement): void {
  const params = new URLSearchParams(window.location.search);
  let codeInput = (params.get('code') || loadLastOrderCode()).trim().toUpperCase();
  let tracking: PublicTrackingResponse | null = null;
  let errorMsg = '';
  let loading = false;
  const ratingStars = new Map<number, number>();
  const ratingComments = new Map<number, string>();
  let submittingRating = false;

  const fetchTracking = async (code: string): Promise<void> => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    loading = true;
    errorMsg = '';
    render();
    try {
      tracking = await apiFetch<PublicTrackingResponse>(
        `/api/public/tracking/${encodeURIComponent(clean)}`
      );
      saveLastOrderCode(tracking.code);
    } catch (err) {
      tracking = null;
      errorMsg = err instanceof Error ? err.message : 'Kode pesanan tidak ditemukan';
    } finally {
      loading = false;
      render();
    }
  };

  const render = (): void => {
    let progressPct = 20;
    let headline = 'Pesanan diterima';
    let subline = 'Menunggu dapur mulai menyiapkan dimsum kamu.';
    if (tracking?.status === 'disiapkan') {
      progressPct = 62;
      headline = 'Lagi disiapkan';
      subline = 'Dimsum kamu sedang dikukus / disiapkan dapur ichip.';
    } else if (tracking?.status === 'selesai') {
      progressPct = 100;
      headline = 'Pesanan selesai!';
      subline = 'Terima kasih sudah jajan di ichip. Yuk beri rating!';
    } else if (tracking?.status === 'dibatalkan') {
      progressPct = 0;
      headline = 'Pesanan dibatalkan';
      subline = 'Hubungi WA ichip jika ada pertanyaan.';
    }

    const unratedMenus = tracking
      ? Array.from(
          new Map(
            tracking.items
              .filter((i) => i.menu_id !== null && !tracking!.rated_menu_ids.includes(i.menu_id))
              .map((i) => [i.menu_id!, i.menu_name])
          ).entries()
        )
      : [];

    container.innerHTML = `
      <h1 class="hero-headline" style="font-size:26px;">Pesanan</h1>

      <form class="card" id="track-form" style="display:flex;gap:8px;align-items:center;padding:10px 12px;margin-bottom:14px;">
        <input class="input mono" id="track-code-input" placeholder="Masukkan kode (DSM-...)" value="${esc(codeInput)}" style="min-height:40px;" />
        <button type="submit" class="btn-primary" style="width:auto;min-height:40px;padding:0 18px;" ${loading ? 'disabled' : ''}>
          ${loading ? '...' : 'Cek'}
        </button>
      </form>

      ${loading ? skeletonCardsHtml(2) : ''}
      ${errorMsg ? `<div class="card" style="color:var(--brand-maroon);font-weight:600;">${esc(errorMsg)}</div>` : ''}

      ${
        tracking
          ? `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <span class="mono" style="font-weight:700;font-size:13px;color:var(--brand-maroon);">${esc(tracking.code)}</span>
            <span class="tag tag-${esc(tracking.status)}">${esc(statusLabel(tracking.status))}</span>
          </div>
          <h2 style="margin:6px 0 4px;font-size:24px;font-weight:800;">${headline}</h2>
          <p style="margin:0;font-size:13px;color:var(--ink-secondary);">${subline}</p>

          ${
            tracking.status !== 'dibatalkan'
              ? `
            <div class="track-bar"><div class="track-bar-fill" style="width:${progressPct}%;"></div></div>
            <div class="track-steps">
              <span class="done">Baru</span>
              <span class="${tracking.status === 'disiapkan' || tracking.status === 'selesai' ? 'done' : ''}">Disiapkan</span>
              <span class="${tracking.status === 'selesai' ? 'done' : ''}">Selesai</span>
            </div>`
              : ''
          }

          <hr style="border:none;border-top:1px solid var(--border-subtle);margin:14px 0;" />

          <div style="font-size:13px;display:flex;flex-direction:column;gap:6px;">
            <div style="display:flex;justify-content:space-between;">
              <span style="color:var(--ink-secondary);">Pemesan</span>
              <strong>${esc(tracking.customer_name)} (${esc(tracking.customer_wa_masked)})</strong>
            </div>
            <div style="display:flex;justify-content:space-between;">
              <span style="color:var(--ink-secondary);">Sesi & Ambil</span>
              <strong>${tracking.order_type === 'po' ? `PO ${esc(tracking.batch_name || '')}` : 'Ready Hari Ini'} · ${tracking.delivery_type === 'delivery' ? 'Diantar' : 'Ambil Sendiri'}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;">
              <span style="color:var(--ink-secondary);">Status Bayar</span>
              <strong>${esc(paymentLabel(tracking.payment_status))}</strong>
            </div>
          </div>

          <hr style="border:none;border-top:1px solid var(--border-subtle);margin:14px 0;" />

          ${tracking.items
            .map(
              (it) => `
            <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px;">
              <div>
                <strong>${esc(it.menu_name)}</strong> (${esc(it.variant_label)}) ×${it.qty}
                ${it.sauce_choice ? `<div style="font-size:11px;color:var(--ink-secondary);">Saos: ${esc(it.sauce_choice)}</div>` : ''}
              </div>
              <span class="mono">${formatRupiah(it.subtotal)}</span>
            </div>`
            )
            .join('')}
          ${
            tracking.delivery_fee > 0
              ? `<div style="display:flex;justify-content:space-between;font-size:13px;color:var(--ink-secondary);"><span>Ongkir</span><span class="mono">${formatRupiah(tracking.delivery_fee)}</span></div>`
              : ''
          }
          <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;margin-top:8px;">
            <span>Total</span>
            <span class="price-text">${formatRupiah(tracking.total_amount)}</span>
          </div>
        </div>

        ${
          tracking.can_rate && unratedMenus.length > 0
            ? `
          <form class="card" id="rating-form" style="margin-top:12px;">
            <h3 style="margin:0 0 4px;font-size:17px;font-weight:800;">Beri Rating Dimsum Kamu</h3>
            <p style="margin:0 0 12px;font-size:12px;color:var(--ink-secondary);">Rating kamu membantu menentukan Best Seller ichip!</p>
            ${unratedMenus
              .map(([mid, name]) => {
                const chosen = ratingStars.get(mid) || 5;
                return `
                  <div style="margin-bottom:12px;">
                    <div style="font-weight:700;font-size:14px;margin-bottom:6px;">${esc(name)}</div>
                    <div class="star-row" style="margin-bottom:6px;">
                      ${[1, 2, 3, 4, 5]
                        .map(
                          (s) =>
                            `<button type="button" class="star-btn ${s <= chosen ? 'lit' : ''}" data-rate-menu="${mid}" data-rate-star="${s}">★</button>`
                        )
                        .join('')}
                    </div>
                    <input class="input" placeholder="Komentar singkat (opsional)" value="${esc(ratingComments.get(mid) || '')}" data-rate-comment="${mid}" />
                  </div>
                `;
              })
              .join('')}
            <button type="submit" class="btn-primary" id="rating-submit-btn" ${submittingRating ? 'disabled' : ''}>
              Kirim Rating
            </button>
          </form>`
            : tracking.status === 'selesai'
              ? `<div class="card" style="margin-top:12px;text-align:center;">
                  <div class="tag tag-green" style="margin-bottom:8px;">Terima kasih sudah memberi rating!</div>
                  <button type="button" class="btn-primary" id="order-again-btn">Pesan Lagi</button>
                </div>`
              : ''
        }
      `
          : !loading && !errorMsg
            ? `<div class="card empty-state">Masukkan kode pesanan dari WhatsApp untuk memantau progres dimsum kamu.</div>`
            : ''
      }
    `;

    container.querySelector<HTMLFormElement>('#track-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      codeInput = container.querySelector<HTMLInputElement>('#track-code-input')?.value || '';
      void fetchTracking(codeInput);
    });

    container.querySelectorAll<HTMLButtonElement>('[data-rate-menu]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ratingStars.set(Number(btn.dataset.rateMenu), Number(btn.dataset.rateStar));
        render();
      });
    });

    container.querySelectorAll<HTMLInputElement>('[data-rate-comment]').forEach((inp) => {
      inp.addEventListener('input', () => {
        ratingComments.set(Number(inp.dataset.rateComment), inp.value);
      });
    });

    container.querySelector<HTMLFormElement>('#rating-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!tracking || submittingRating) return;
      const btn = container.querySelector<HTMLButtonElement>('#rating-submit-btn');
      if (!btn) return;
      submittingRating = true;
      try {
        await runMorphButton(
          btn,
          () =>
            apiFetch(`/api/public/tracking/${encodeURIComponent(tracking!.code)}/ratings`, {
              method: 'POST',
              body: JSON.stringify({
                ratings: unratedMenus.map(([mid]) => ({
                  menu_id: mid,
                  stars: ratingStars.get(mid) || 5,
                  comment: ratingComments.get(mid) || '',
                })),
              }),
            }),
          'Rating Terkirim!'
        );
        showToast('Rating terkirim, terima kasih!');
        submittingRating = false;
        await fetchTracking(tracking.code);
      } catch (err) {
        submittingRating = false;
        showToast(err instanceof Error ? err.message : 'Gagal mengirim rating');
      }
    });

    container.querySelector('#order-again-btn')?.addEventListener('click', () => navigate('/menu'));
  };

  render();
  attachPullToRefresh(async () => {
    if (codeInput) await fetchTracking(codeInput);
  });
  if (codeInput) {
    void fetchTracking(codeInput);
  }
}
