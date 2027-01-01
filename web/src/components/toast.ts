let timer: number | undefined;

export function showToast(message: string): void {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  if (timer) window.clearTimeout(timer);

  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  el.style.cursor = 'pointer';

  let startY = 0;
  el.addEventListener(
    'touchstart',
    (e) => {
      startY = e.touches[0].clientY;
    },
    { passive: true }
  );
  el.addEventListener(
    'touchmove',
    (e) => {
      const dy = e.touches[0].clientY - startY;
      if (dy < -18) el.remove();
    },
    { passive: true }
  );
  el.addEventListener('click', () => el.remove());

  document.body.appendChild(el);
  timer = window.setTimeout(() => {
    el.remove();
  }, 2600);
}
