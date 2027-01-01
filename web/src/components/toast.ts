let timer: number | undefined;

export function showToast(message: string): void {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  if (timer) window.clearTimeout(timer);

  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  document.body.appendChild(el);

  timer = window.setTimeout(() => {
    el.remove();
  }, 2600);
}
