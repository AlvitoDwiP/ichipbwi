export type RouteListener = (path: string) => void;

const listeners: RouteListener[] = [];

export function currentPath(): string {
  return window.location.pathname || '/';
}

export function navigate(path: string): void {
  if (window.location.pathname + window.location.search === path) return;
  window.history.pushState({}, '', path);
  notify();
}

export function onRouteChange(fn: RouteListener): void {
  listeners.push(fn);
}

function notify(): void {
  const p = currentPath();
  for (const fn of listeners) fn(p);
}

window.addEventListener('popstate', notify);
