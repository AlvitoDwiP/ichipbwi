import { esc } from './format.ts';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}

export async function runMorphButton<T>(
  btn: HTMLButtonElement,
  task: () => Promise<T>,
  successText = 'Selesai'
): Promise<T> {
  if (btn.dataset.morphBusy === '1') {
    throw new Error('Sedang memproses');
  }

  const originalHtml = btn.innerHTML;
  const fullWidth = btn.offsetWidth || 280;
  btn.dataset.morphBusy = '1';
  btn.disabled = true;

  // Lock explicit pixel width so CSS width transition animates smoothly to 48px circle
  btn.classList.add('morph-btn');
  btn.style.width = `${fullWidth}px`;
  btn.style.marginInline = 'auto';
  btn.style.display = 'flex';

  // Phase 1 (0.3s ease-in-out): fade out text + shrink to centered 48px circle
  btn.classList.add('morph-fade-out');
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  btn.style.width = '48px';
  btn.style.padding = '0';
  await sleep(300);

  // Phase 2 (0.7s per spin): show centered white spinner
  btn.innerHTML = `<span class="morph-spinner" aria-hidden="true"></span>`;
  btn.classList.remove('morph-fade-out');

  const spinStartedAt = performance.now();
  try {
    const result = await task();
    const elapsed = performance.now() - spinStartedAt;
    if (elapsed < 700) {
      await sleep(700 - elapsed);
    }

    // Phase 3a: transition circle to Forest Green (#1D5A2D) + white animated checkmark
    btn.classList.add('morph-success');
    btn.innerHTML = `
      <svg class="morph-check" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M5 13l4 4L19 7" />
      </svg>
    `;
    await sleep(320);

    // Phase 3b: expand smoothly (ease-in-out) to show confirmation text
    btn.style.width = `${fullWidth}px`;
    btn.style.padding = '12px 20px';
    btn.innerHTML = `
      <svg class="morph-check-inline" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M5 13l4 4L19 7" />
      </svg>
      <span class="morph-done-text">${esc(successText)}</span>
    `;
    await sleep(650);
    return result;
  } catch (err) {
    // Error recovery: expand back to maroon + micro-shake
    btn.style.width = `${fullWidth}px`;
    btn.style.padding = '12px 20px';
    btn.innerHTML = originalHtml;
    btn.classList.add('morph-error-shake');
    await sleep(340);
    btn.classList.remove('morph-error-shake', 'morph-success', 'morph-btn');
    btn.style.width = '';
    btn.style.padding = '';
    btn.style.marginInline = '';
    btn.style.display = '';
    btn.disabled = false;
    delete btn.dataset.morphBusy;
    throw err;
  }
}
