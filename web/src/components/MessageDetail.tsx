import { useEffect, useState } from 'react';
import { get, post } from '../api';
import { MessageDetail as MD } from '../types';

export default function MessageDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const [msg, setMsg] = useState<MD | null>(null);
  const [summary, setSummary] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const [view, setView] = useState<'text' | 'html'>('text');

  useEffect(() => {
    setMsg(null); setSummary('');
    get(`/messages/${id}`).then((r) => {
      setMsg(r.message);
      if (!r.message.isRead) post(`/messages/${id}/read`, { isRead: true }).catch(() => {});
    });
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const summarize = async () => {
    setSummarizing(true);
    try {
      const r = await post('/ai/summarize', { messageId: id });
      setSummary(r.summary);
    } catch (e: any) {
      setSummary(`⚠ ${e.message}`);
    } finally {
      setSummarizing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60" />
      <div className="relative w-full max-w-2xl bg-board-tile border-l border-board-edge h-full overflow-y-auto p-6 flip-in"
        style={{ animationDuration: '.25s' }} onClick={(e) => e.stopPropagation()}>
        {!msg ? <div className="text-slate-500">loading…</div> : (
          <>
            <div className="flex items-start justify-between mb-4">
              <div>
                <div className="text-xl text-white font-semibold">{msg.subject || '(no subject)'}</div>
                <div className="text-sm text-slate-400 mt-1">
                  {msg.senderName} <span className="text-slate-600">&lt;{msg.senderEmail}&gt;</span>
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  to {msg.recipients || 'me'} · {new Date(msg.receivedAt).toLocaleString()}
                </div>
              </div>
              <button onClick={onClose} className="text-slate-500 hover:text-white text-xl px-2">×</button>
            </div>

            <div className="flex gap-2 mb-4">
              <span className="badge" style={{ borderColor: msg.mailboxColor, color: msg.mailboxColor }}>{msg.mailboxName}</span>
              {msg.labels.map((l) => <span key={l} className="badge text-slate-400">{l}</span>)}
              {msg.hasAttachment && <span className="badge text-board-cyan">📎 attachment</span>}
              <button onClick={summarize} disabled={summarizing}
                className="badge text-board-amber ml-auto hover:bg-board-amber/10">
                {summarizing ? 'SUMMARIZING…' : '✨ AI SUMMARY'}
              </button>
            </div>

            {summary && (
              <div className="mb-4 p-3 border border-board-amber/40 rounded bg-board-amber/5 text-sm whitespace-pre-wrap">
                {summary}
              </div>
            )}

            {msg.bodyHtml && (
              <div className="flex gap-2 mb-3 text-xs">
                <button onClick={() => setView('text')} className={`badge ${view === 'text' ? 'text-board-amber border-board-amber' : 'text-slate-500'}`}>TEXT</button>
                <button onClick={() => setView('html')} className={`badge ${view === 'html' ? 'text-board-amber border-board-amber' : 'text-slate-500'}`}>HTML</button>
              </div>
            )}

            {view === 'html' && msg.bodyHtml ? (
              <iframe title="mail" sandbox="" srcDoc={msg.bodyHtml}
                className="w-full min-h-[60vh] bg-white rounded border border-board-edge" />
            ) : (
              <pre className="whitespace-pre-wrap text-sm text-slate-300 leading-relaxed">
                {msg.bodyText || msg.snippet || '(empty body)'}
              </pre>
            )}
          </>
        )}
      </div>
    </div>
  );
}
