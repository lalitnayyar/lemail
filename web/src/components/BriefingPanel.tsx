import { useCallback, useEffect, useState } from 'react';
import { post } from '../api';
import { toast } from '../toast';
import { FlapText } from './FlapText';

interface BriefAction { label: string; senders: string[]; count?: number }
interface Briefing {
  summary: string; model?: string; provider?: string;
  actions?: BriefAction[];
  stats?: { scanned: number; unread: number; mailboxes: number };
}

export default function BriefingPanel({ onClose, onChanged }: { onClose: () => void; onChanged?: () => void }) {
  const [data, setData] = useState<Briefing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmAction, setConfirmAction] = useState<BriefAction | null>(null);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState<string[]>([]);

  const run = useCallback(async () => {
    setLoading(true); setError(''); setApplied([]); setConfirmAction(null);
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

  const applyAction = async (a: BriefAction) => {
    setApplying(true);
    try {
      const r = await post('/messages/read-bulk', { senders: a.senders, isRead: true });
      setApplied((s) => [...s, `${a.label}: ${r.updated} marked read`]);
      toast(`✓ ${r.updated} MARKED READ — ${a.label.toUpperCase()}`, 'ok');
      setConfirmAction(null);
      onChanged?.();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-xl bg-board-tile border-l border-board-edge h-full flex flex-col flip-in"
        style={{ animationDuration: '.25s' }} onClick={(e) => e.stopPropagation()}>
        {/* header — fixed */}
        <div className="flex items-start justify-between p-6 pb-4 border-b border-board-edge/50 shrink-0">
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

        {/* scrollable content */}
        <div className="flex-1 overflow-y-auto p-6 pt-4 min-h-0">
          {loading && (
            <div className="text-slate-500 text-sm">
              <FlapText text="COMPILING BRIEFING…" stagger={20} />
            </div>
          )}
          {error && <div className="p-3 mb-4 border border-board-red/50 rounded bg-board-red/10 text-sm text-board-red">⚠ {error}</div>}

          {data && !loading && (
            <>
              <div className="p-4 border border-board-amber/40 rounded bg-board-amber/5 text-sm whitespace-pre-wrap leading-relaxed text-slate-200">
                {data.summary}
              </div>

              {!!data.actions?.length && (
                <div className="mt-4">
                  <div className="text-[10px] tracking-[.3em] text-slate-500 mb-2">SUGGESTED CLEAN-UP — MARK AS READ</div>
                  <div className="flex flex-wrap gap-2">
                    {data.actions.map((a, i) => (
                      <button key={i} onClick={() => setConfirmAction(a)}
                        className="badge text-board-cyan hover:bg-board-cyan/10" title={a.senders.join(', ')}>
                        {a.label} · {a.count ?? a.senders.length}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {applied.map((s, i) => (
                <div key={i} className="mt-2 text-xs text-board-green">✓ {s}</div>
              ))}
            </>
          )}
        </div>

        {/* footer — fixed */}
        <div className="p-4 px-6 border-t border-board-edge/50 flex items-center justify-between text-xs text-slate-500 shrink-0">
          {data?.provider ? <span>via {data.provider}{data.model ? ` · ${data.model}` : ''}</span> : <span />}
          <button onClick={run} disabled={loading}
            className="badge text-board-amber hover:bg-board-amber/10">
            {loading ? 'WORKING…' : '↻ REGENERATE'}
          </button>
        </div>

        {/* consent dialog */}
        {confirmAction && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/70" onClick={() => !applying && setConfirmAction(null)}>
            <div className="bg-board-tile border border-board-edge rounded p-5 max-w-sm w-full mx-4" onClick={(e) => e.stopPropagation()}>
              <div className="text-sm text-slate-200 mb-1">Mark as read?</div>
              <div className="text-xs text-slate-400 mb-1">{confirmAction.label}</div>
              <div className="text-xs text-slate-500 mb-4 max-h-24 overflow-y-auto break-all">
                {confirmAction.senders.join(', ')}
                {confirmAction.count ? ` — ${confirmAction.count} message(s) on board` : ''}
              </div>
              <div className="flex gap-2 justify-end">
                <button className="badge text-slate-400" onClick={() => setConfirmAction(null)} disabled={applying}>CANCEL</button>
                <button className="badge text-board-green border-board-green/50" onClick={() => applyAction(confirmAction)} disabled={applying}>
                  {applying ? 'APPLYING…' : 'CONFIRM MARK READ'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
