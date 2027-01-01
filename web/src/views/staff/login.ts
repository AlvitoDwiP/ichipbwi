import type { AuthUser } from '../../lib/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { showToast } from '../../components/toast.ts';
import { navigate } from '../../router.ts';

export function renderStaffLogin(
  container: HTMLElement,
  needsBootstrap: boolean,
  onSuccess: (user: AuthUser) => void
): void {
  let busy = false;

  const render = (): void => {
    container.innerHTML = `
      <div style="max-width:400px;margin:28px auto 0;">
        <div class="card">
          <div class="checkered-strip" style="margin-bottom:14px;"></div>
          <div class="brand-lockup" style="margin-bottom:14px;">
            <div class="brand-badge"><img src="/logo-ichip.jpg" alt="ichip" /></div>
            <div>
              <div class="brand-title">ichip · Portal Internal</div>
              <div class="brand-sub">${needsBootstrap ? 'Setup Akun Owner Pertama Kali' : 'Masuk sebagai Admin atau Kasir'}</div>
            </div>
          </div>

          <form id="auth-form">
            <div class="field">
              <label for="auth-user">Username</label>
              <input class="input" id="auth-user" required autocomplete="username" placeholder="Contoh: owner" />
            </div>
            ${
              needsBootstrap
                ? `
              <div class="field">
                <label for="auth-display">Nama Tampilan</label>
                <input class="input" id="auth-display" required placeholder="Contoh: Owner ichip" />
              </div>`
                : ''
            }
            <div class="field">
              <label for="auth-pass">Password</label>
              <input class="input" id="auth-pass" type="password" required minlength="6" autocomplete="current-password" placeholder="Minimal 6 karakter" />
            </div>
            <button type="submit" class="btn-primary" ${busy ? 'disabled' : ''}>
              ${busy ? 'Memproses...' : needsBootstrap ? 'Buat Akun Owner & Masuk' : 'Masuk'}
            </button>
          </form>

          <button type="button" class="btn-secondary" id="back-shop-btn" style="width:100%;margin-top:10px;">
            Kembali ke Halaman Pelanggan
          </button>
        </div>
      </div>
    `;

    container.querySelector('#back-shop-btn')?.addEventListener('click', () => navigate('/'));
    container.querySelector<HTMLFormElement>('#auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const username = (container.querySelector<HTMLInputElement>('#auth-user')?.value || '').trim();
      const display_name = (container.querySelector<HTMLInputElement>('#auth-display')?.value || '').trim();
      const password = container.querySelector<HTMLInputElement>('#auth-pass')?.value || '';

      busy = true;
      render();
      try {
        if (needsBootstrap) {
          await apiFetch('/api/auth/bootstrap', {
            method: 'POST',
            body: JSON.stringify({ username, display_name, password }),
          });
        }
        const res = await apiFetch<{ user: AuthUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        });
        showToast(`Halo, ${res.user.display_name}!`);
        onSuccess(res.user);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Login gagal');
      } finally {
        busy = false;
        render();
      }
    });
  };

  render();
}
