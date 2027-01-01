import { apiFetch } from '../lib/api.ts';
import { esc } from '../lib/format.ts';

export function mountChatbotFab(role: 'admin' | 'kasir'): void {
  document.querySelector('.chat-fab')?.remove();
  document.querySelector('.chat-drawer')?.remove();

  const quickQuestions =
    role === 'admin'
      ? ['Cara scan SS WA?', 'Cara buka PO baru?', 'Cara lihat laba bersih?', 'Cara kirim WA?']
      : ['Cara scan SS WA?', 'Cara tutup stok Ready?', 'Cara ajukan tiket belanja?', 'Cara kirim WA?'];

  const history: Array<{ from: 'bot' | 'user'; text: string }> = [
    {
      from: 'bot',
      text:
        role === 'admin'
          ? 'Halo Owner! Pilih pertanyaan cepat di bawah atau ketik apa saja soal cara pakai aplikasi ichip.'
          : 'Halo Kasir! Pilih pertanyaan cepat di bawah atau ketik kalau bingung cara pakai fitur di sini.',
    },
  ];

  let open = false;
  let sending = false;

  const fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'chat-fab';
  fab.setAttribute('aria-label', 'Bantuan & Panduan Aplikasi');
  fab.textContent = '?';

  const renderDrawer = (): void => {
    document.querySelector('.chat-drawer')?.remove();
    if (!open) return;

    const drawer = document.createElement('section');
    drawer.className = 'chat-drawer';
    drawer.innerHTML = `
      <div style="background:var(--brand-maroon);color:#FFFDF9;padding:12px 14px;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-weight:800;font-size:14px;">Pemandu Aplikasi ichip</div>
          <div style="font-size:11px;opacity:.85;">Mode ${role === 'admin' ? 'Admin (Owner)' : 'Kasir'}</div>
        </div>
        <button type="button" id="close-chat-btn" style="background:transparent;border:none;color:#fff;font-size:20px;cursor:pointer;">×</button>
      </div>
      <div class="chat-messages" id="chat-msg-list">
        ${history
          .map((m) => `<div class="chat-bubble ${m.from}">${esc(m.text)}</div>`)
          .join('')}
      </div>
      <div style="padding:8px 12px 4px;display:flex;gap:6px;flex-wrap:wrap;border-top:1px solid var(--border-subtle);">
        ${quickQuestions
          .map((q) => `<button type="button" class="btn-sm" data-quick-q="${esc(q)}">${esc(q)}</button>`)
          .join('')}
      </div>
      <form id="chat-help-form" style="padding:8px 12px 12px;display:flex;gap:8px;">
        <input class="input" id="chat-help-input" placeholder="Tanya cara pakai..." style="min-height:40px;" ${sending ? 'disabled' : ''} />
        <button type="submit" class="btn-primary" style="width:auto;min-height:40px;padding:0 16px;" ${sending ? 'disabled' : ''}>
          ${sending ? '...' : 'Kirim'}
        </button>
      </form>
    `;

    const ask = async (question: string): Promise<void> => {
      const q = question.trim();
      if (!q || sending) return;
      history.push({ from: 'user', text: q });
      sending = true;
      renderDrawer();
      try {
        const res = await apiFetch<{ answer: string }>('/api/staff/ai/help', {
          method: 'POST',
          body: JSON.stringify({ question: q }),
        });
        history.push({ from: 'bot', text: res.answer });
      } catch {
        history.push({
          from: 'bot',
          text: 'Maaf, koneksi sedang gangguan. Coba klik pertanyaan cepat di atas ya.',
        });
      } finally {
        sending = false;
        renderDrawer();
      }
    };

    drawer.querySelector('#close-chat-btn')?.addEventListener('click', () => {
      open = false;
      renderDrawer();
    });

    drawer.querySelectorAll<HTMLButtonElement>('[data-quick-q]').forEach((btn) => {
      btn.addEventListener('click', () => void ask(btn.dataset.quickQ || ''));
    });

    drawer.querySelector<HTMLFormElement>('#chat-help-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = drawer.querySelector<HTMLInputElement>('#chat-help-input');
      if (inp) void ask(inp.value);
    });

    document.body.appendChild(drawer);
    const list = drawer.querySelector('#chat-msg-list');
    if (list) list.scrollTop = list.scrollHeight;
  };

  fab.addEventListener('click', () => {
    open = !open;
    renderDrawer();
  });

  document.body.appendChild(fab);
}
