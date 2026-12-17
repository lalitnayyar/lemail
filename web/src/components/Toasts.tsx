import { useEffect, useState } from 'react';
import { onToast, Toast, toastMs } from '../toast';

const STYLE: Record<Toast['kind'], string> = {
  info: 'border-board-cyan/50 text-board-cyan',
  ok: 'border-board-green/50 text-board-green',
  err: 'border-board-red/50 text-board-red',
  busy: 'border-board-amber/50 text-board-amber',
};

export default function Toasts() {
  const [items, setItems] = useState<Toast[]>([]);

  useEffect(() => onToast((t) => {
    setItems((s) => [...s.filter((x) => x.id !== t.id), t].slice(-6));
    const ms = toastMs();
    if (t.kind !== 'busy' && ms > 0) {
      setTimeout(() => setItems((s) => s.filter((x) => x.id !== t.id)), ms);
    }
  }), []);

  return (
    <div className="fixed bottom-4 left-4 z-[70] space-y-2 max-w-sm">
      {items.map((t) => (
        <div key={t.id} onClick={() => setItems((s) => s.filter((x) => x.id !== t.id))}
          className={`flip-in cursor-pointer border rounded px-3 py-2 text-xs tracking-widest bg-board-tile shadow-lg shadow-black/50 ${STYLE[t.kind]}`}
          style={{ animationDuration: '.2s' }}>
          {t.kind === 'busy' && <span className="inline-block animate-pulse mr-1">▸▸</span>}
          {t.text}
        </div>
      ))}
    </div>
  );
}
