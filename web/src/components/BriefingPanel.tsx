import { useCallback, useEffect, useState } from 'react';
import { post } from '../api';
import { FlapText } from './FlapText';

interface Briefing {
  summary: string; model?: string; provider?: string;
  stats?: { scanned: number; unread: number; mailboxes: number };
}

export default function BriefingPanel({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<Briefing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const run = useCallback(async () => {
    setLoading(true); setError('');
    try {
      setData(await post('/ai/briefing'));
    } catch (e: any) {
      setError(e.message || 'briefing failed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { run(); }, [run]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-xl bg-board-tile border-l border-board-edge h-full overflow-y-auto p-6 flip-in"
        style={{ animationDuration: '.25s' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-5">
          <div>
            <FlapText text="EXECUTIVE BRIEFING" className="text-lg flap-amber" stagger={15} />
            {data?.stats && (
              <div className="text-xs text-slate-500 mt-2 tracking-widest">
                {data.stats.unread} UNREAD · {data.stats.scanned} SCANNED · {data.stats.mailboxes} MAILBOX{data.stats.mailboxes === 1 ? '' : 'ES'}
              </div>
            )}
          </div>
          <button onClick={onClose} className="text-slate-500 hover:text-white text-xl px-2">×</button>
        </div>

        {loading && (
          <div className="text-slate-500 text-sm">
            <FlapText text="COMPILING BRIEFING…" stagger={20} />
          </div>
        )}
        {error && <div className="p-3 border border-board-red/50 rounded bg-board-red/10 text-sm text-board-red">⚠ {error}</div>}
        {data && !loading && (
          <div className="p-4 border border-board-amber/40 rounded bg-board-amber/5 text-sm whitespace-pre-wrap leading-relaxed text-slate-200">
            {data.summary}
          </div>
        )}

        <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
          {data?.provider && <span>via {data.provider}{data.model ? ` · ${data.model}` : ''}</span>}
          <button onClick={run} disabled={loading}
            className="badge text-board-amber hover:bg-board-amber/10 ml-auto">
            {loading ? 'WORKING…' : '↻ REGENERATE'}
          </button>
        </div>
      </div>
    </div>
  );
}
