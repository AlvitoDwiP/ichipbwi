export function attachSheetDrag(
  backdrop: HTMLElement,
  panel: HTMLElement,
  onClosed?: () => void
): () => void {
  let startY = 0;
  let currentY = 0;
  let dragging = false;
  let closed = false;

  // Trigger smooth CSS transition open (no CSS animation forwards lock!)
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      backdrop.classList.add('open');
      panel.classList.add('open');
    });
  });

  const closeAnimated = (): void => {
    if (closed) return;
    closed = true;
    backdrop.classList.remove('open');
    panel.classList.remove('open');
    panel.style.transition = 'transform 0.26s cubic-bezier(0.4, 0, 1, 1)';
    panel.style.transform = 'translateY(105%)';
    window.setTimeout(() => {
      backdrop.remove();
      onClosed?.();
    }, 260);
  };

  const startDrag = (clientY: number, target: EventTarget | null): void => {
    if (closed) return;
    const el = target as HTMLElement | null;
    // Don't hijack drag when interacting with form controls unless dragging the handle
    const isHandle = Boolean(el?.closest('.sheet-handle'));
    const isFormControl = Boolean(el?.closest('input, textarea, select, button, a'));
    if (isFormControl && !isHandle) return;
    if (!isHandle && panel.scrollTop > 2) return;

    startY = clientY;
    currentY = 0;
    dragging = true;
    panel.style.transition = 'none';
    backdrop.style.transition = 'none';
  };

  const moveDrag = (clientY: number): void => {
    if (!dragging || closed) return;
    const dy = clientY - startY;
    if (dy > 0) {
      currentY = dy;
      panel.style.transform = `translateY(${dy}px)`;
      const opacity = Math.max(0.15, 1 - dy / 340);
      backdrop.style.background = `rgba(74, 17, 22, ${(0.46 * opacity).toFixed(3)})`;
    } else if (dy < 0) {
      // Subtle rubber-band resistance when pulling upward
      const resist = Math.max(-18, dy * 0.12);
      panel.style.transform = `translateY(${resist}px)`;
    }
  };

  const endDrag = (): void => {
    if (!dragging || closed) return;
    dragging = false;
    backdrop.style.transition = '';
    backdrop.style.background = '';
    if (currentY > 80) {
      closeAnimated();
    } else {
      panel.style.transition = 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)';
      panel.style.transform = 'translateY(0)';
    }
  };

  // Support both touch (HP) and mouse pointer (Chrome DevTools / desktop)
  panel.addEventListener('touchstart', (e) => startDrag(e.touches[0].clientY, e.target), { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (dragging && e.touches[0].clientY - startY > 0) {
      e.preventDefault();
      moveDrag(e.touches[0].clientY);
    }
  }, { passive: false });
  panel.addEventListener('touchend', endDrag);

  panel.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    startDrag(e.clientY, e.target);
  });
  const onMouseMove = (e: MouseEvent): void => moveDrag(e.clientY);
  const onMouseUp = (): void => endDrag();
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);

  const origClose = closeAnimated;
  return () => {
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    origClose();
  };
}

export function attachSwipeToDismiss(
  rowEl: HTMLElement,
  frontEl: HTMLElement,
  onDismiss: () => void
): void {
  let startX = 0;
  let startY = 0;
  let dx = 0;
  let active = false;
  let horizontal: boolean | null = null;

  const begin = (x: number, y: number, target: EventTarget | null): void => {
    if ((target as HTMLElement | null)?.closest('button, input')) return;
    startX = x;
    startY = y;
    dx = 0;
    active = true;
    horizontal = null;
    frontEl.style.transition = 'none';
  };

  const move = (x: number, y: number): void => {
    if (!active) return;
    const mx = x - startX;
    const my = y - startY;
    if (horizontal === null && (Math.abs(mx) > 6 || Math.abs(my) > 6)) {
      horizontal = Math.abs(mx) > Math.abs(my);
    }
    if (!horizontal) return;
    if (mx < 0) {
      dx = Math.max(-140, mx);
      frontEl.style.transform = `translateX(${dx}px)`;
    }
  };

  const end = (): void => {
    if (!active) return;
    active = false;
    if (!horizontal) return;
    if (dx < -78) {
      frontEl.style.transition = 'transform 0.22s ease, opacity 0.22s ease';
      frontEl.style.transform = 'translateX(-105%)';
      frontEl.style.opacity = '0';
      rowEl.style.transition = 'max-height 0.24s ease, margin 0.24s ease';
      rowEl.style.maxHeight = `${rowEl.offsetHeight}px`;
      requestAnimationFrame(() => {
        rowEl.style.maxHeight = '0px';
        rowEl.style.marginBottom = '0px';
      });
      window.setTimeout(onDismiss, 230);
    } else {
      frontEl.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
      frontEl.style.transform = 'translateX(0)';
    }
  };

  frontEl.addEventListener('touchstart', (e) => begin(e.touches[0].clientX, e.touches[0].clientY, e.target), { passive: true });
  frontEl.addEventListener('touchmove', (e) => move(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  frontEl.addEventListener('touchend', end);

  frontEl.addEventListener('mousedown', (e) => begin(e.clientX, e.clientY, e.target));
  window.addEventListener('mousemove', (e) => move(e.clientX, e.clientY));
  window.addEventListener('mouseup', end);
}

let activePtrCleanup: (() => void) | null = null;

export function attachPullToRefresh(onRefresh: () => Promise<void> | void): void {
  activePtrCleanup?.();
  document.querySelector('.ptr-indicator')?.remove();

  const indicator = document.createElement('div');
  indicator.className = 'ptr-indicator';
  indicator.innerHTML = `
    <span class="ptr-spinner" aria-hidden="true"></span>
    <span class="ptr-text">Tarik untuk muat ulang</span>
  `;
  document.body.appendChild(indicator);

  const spinnerEl = indicator.querySelector<HTMLElement>('.ptr-spinner')!;
  const textEl = indicator.querySelector<HTMLElement>('.ptr-text')!;

  let startY = 0;
  let pulling = false;
  let dist = 0;
  let refreshing = false;

  const begin = (y: number, target: EventTarget | null): void => {
    if (refreshing || window.scrollY > 2) return;
    if ((target as HTMLElement | null)?.closest('.sheet-backdrop, .chat-drawer, input, textarea, select')) return;
    startY = y;
    pulling = true;
    dist = 0;
  };

  const move = (y: number): void => {
    if (!pulling || refreshing) return;
    const dy = y - startY;
    if (dy > 14 && window.scrollY <= 2) {
      dist = Math.min(96, dy * 0.55);
      indicator.style.transform = `translate(-50%, ${dist - 44}px)`;
      indicator.style.opacity = `${Math.min(1, dist / 48)}`;
      spinnerEl.classList.remove('spinning');
      spinnerEl.style.transform = `rotate(${Math.round(dist * 4)}deg)`;
      textEl.textContent = dist > 54 ? 'Lepas untuk muat ulang' : 'Tarik untuk muat ulang';
    }
  };

  const end = async (): Promise<void> => {
    if (!pulling) return;
    pulling = false;
    if (dist > 54 && !refreshing) {
      refreshing = true;
      spinnerEl.style.transform = '';
      spinnerEl.classList.add('spinning');
      textEl.textContent = 'Memuat ulang...';
      indicator.style.transform = 'translate(-50%, 16px)';
      indicator.style.opacity = '1';
      const minWait = new Promise((r) => window.setTimeout(r, 420));
      try {
        await Promise.all([Promise.resolve(onRefresh()), minWait]);
      } finally {
        refreshing = false;
        spinnerEl.classList.remove('spinning');
        indicator.style.transform = 'translate(-50%, -64px)';
        indicator.style.opacity = '0';
      }
    } else {
      indicator.style.transform = 'translate(-50%, -64px)';
      indicator.style.opacity = '0';
    }
  };

  const onTouchStart = (e: TouchEvent): void => begin(e.touches[0].clientY, e.target);
  const onTouchMove = (e: TouchEvent): void => move(e.touches[0].clientY);
  const onTouchEnd = (): void => void end();
  const onMouseDown = (e: MouseEvent): void => {
    if (e.button === 0) begin(e.clientY, e.target);
  };
  const onMouseMove = (e: MouseEvent): void => move(e.clientY);
  const onMouseUp = (): void => void end();

  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });
  window.addEventListener('touchend', onTouchEnd);
  window.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);

  activePtrCleanup = () => {
    window.removeEventListener('touchstart', onTouchStart);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    indicator.remove();
  };
}

export function skeletonCardsHtml(count = 3): string {
  return Array.from({ length: count })
    .map(
      () => `
      <div class="skeleton-card" aria-hidden="true">
        <div class="skeleton-thumb"></div>
        <div style="flex:1;display:flex;flex-direction:column;gap:8px;">
          <div class="skeleton-line" style="width:58%;height:14px;"></div>
          <div class="skeleton-line" style="width:88%;height:11px;"></div>
          <div class="skeleton-line" style="width:36%;height:13px;"></div>
        </div>
      </div>`
    )
    .join('');
}

let activeHideHeaderCleanup: (() => void) | null = null;

export function attachHideOnScrollHeader(headerEl: HTMLElement | null): void {
  activeHideHeaderCleanup?.();
  activeHideHeaderCleanup = null;
  if (!headerEl) return;

  headerEl.classList.add('hide-on-scroll');
  let lastY = window.scrollY;
  let ticking = false;

  const onScroll = (): void => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY;
      const delta = y - lastY;
      if (y <= 16) {
        headerEl.classList.remove('header-hidden');
      } else if (delta > 6 && y > 64) {
        headerEl.classList.add('header-hidden');
      } else if (delta < -6) {
        headerEl.classList.remove('header-hidden');
      }
      lastY = y;
      ticking = false;
    });
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  activeHideHeaderCleanup = () => {
    window.removeEventListener('scroll', onScroll);
  };
}

export function flyToCart(sourceEl: HTMLElement | null, imageOrInitials?: string): void {
  const target =
    document.querySelector<HTMLElement>('.floating-cart-bar') ||
    document.querySelector<HTMLElement>('.nav-item[data-path="/keranjang"]') ||
    document.querySelector<HTMLElement>('#top-cart-btn');
  if (!target) return;

  const startRect = sourceEl
    ? sourceEl.getBoundingClientRect()
    : {
        left: window.innerWidth / 2 - 20,
        top: window.innerHeight * 0.55,
        width: 40,
        height: 40,
      };
  const endRect = target.getBoundingClientRect();

  const dot = document.createElement('div');
  dot.className = 'fly-dot';
  if (imageOrInitials && imageOrInitials.startsWith('data:')) {
    dot.innerHTML = `<img src="${imageOrInitials}" alt="" />`;
  } else {
    dot.textContent = (imageOrInitials || '+1').slice(0, 2).toUpperCase();
  }

  const sx = startRect.left + startRect.width / 2 - 22;
  const sy = startRect.top + startRect.height / 2 - 22;
  const ex = endRect.left + endRect.width / 2 - 22;
  const ey = endRect.top + endRect.height / 2 - 22;

  dot.style.left = `${sx}px`;
  dot.style.top = `${sy}px`;
  document.body.appendChild(dot);

  const midX = (sx + ex) / 2;
  const midY = Math.min(sy, ey) - 70;

  if (typeof dot.animate === 'function') {
    const anim = dot.animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${midX - sx}px, ${midY - sy}px) scale(0.92)`, opacity: 0.95, offset: 0.45 },
        { transform: `translate(${ex - sx}px, ${ey - sy}px) scale(0.32)`, opacity: 0.25 },
      ],
      { duration: 540, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
    );
    anim.onfinish = () => {
      dot.remove();
      const liveTarget =
        document.querySelector<HTMLElement>('.floating-cart-bar') ||
        document.querySelector<HTMLElement>('.nav-item[data-path="/keranjang"]');
      if (liveTarget) {
        liveTarget.classList.remove('cart-bump');
        void liveTarget.offsetWidth;
        liveTarget.classList.add('cart-bump');
      }
    };
  } else {
    dot.remove();
  }
}
