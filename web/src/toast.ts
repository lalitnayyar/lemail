export type ToastKind = 'info' | 'ok' | 'err' | 'busy';

export interface Toast { id: number; kind: ToastKind; text: string }

type Listener = (t: Toast) => void;
const listeners = new Set<Listener>();
let seq = 1;

const KEY = 'lemail.toastMs';

/** Auto-dismiss delay in ms (default 10s); 0 = never auto-dismiss. */
export function toastMs(): number {
  const v = parseInt(localStorage.getItem(KEY) || '', 10);
  return Number.isFinite(v) ? v : 10_000;
}
export function setToastMs(ms: number) { localStorage.setItem(KEY, String(ms)); }

/** Fire a toast. 'busy' toasts stay until updated via toastUpdate(); others auto-dismiss. */
export function toast(text: string, kind: ToastKind = 'info'): number {
  const t = { id: seq++, kind, text };
  listeners.forEach((l) => l(t));
  return t.id;
}

/** Replace a toast in place (e.g. busy → ok/err). */
export function toastUpdate(id: number, text: string, kind: ToastKind = 'ok') {
  listeners.forEach((l) => l({ id, kind, text }));
}

export function onToast(l: Listener): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
