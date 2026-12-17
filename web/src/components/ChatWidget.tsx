import { useEffect, useRef, useState } from 'react';
import { post } from '../api';

interface Citation {
  n: number; id: number; subject: string; senderName: string;
  senderEmail: string; mailboxName: string; mailboxColor: string; receivedAt: string;
}
interface Turn { role: 'user' | 'assistant'; content: string; citations?: Citation[]; model?: string }

export default function ChatWidget({ onOpenMessage }: { onOpenMessage: (id: number) => void }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [turns, open]);

  async function send() {
    const message = input.trim();
    if (!message || busy) return;
    setInput(''); setBusy(true);
    setTurns((t) => [...t, { role: 'user', content: message }]);
    try {
      const r = await post('/chat', { message, sessionId });
      setSessionId(r.sessionId);
      setTurns((t) => [...t, { role: 'assistant', content: r.answer, citations: r.citations, model: r.model }]);
    } catch (e: any) {
      setTurns((t) => [...t, { role: 'assistant', content: `⚠ ${e.message}` }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button onClick={() => setOpen(!open)}
        className="fixed bottom-5 right-5 z-50 w-14 h-14 rounded-full bg-board-amber text-board-bg text-2xl font-bold glow-pulse hover:scale-105 transition"
        title="Ask Lemail">✈</button>

      {open && (
        <div className="fixed bottom-24 right-5 z-50 w-[26rem] max-h-[70vh] flex flex-col bg-board-tile border border-board-edge rounded-lg shadow-2xl flip-in" style={{ animationDuration: '.2s' }}>
          <div className="px-4 py-2 border-b border-board-edge flex justify-between items-center">
            <span className="text-xs tracking-[.25em] text-board-amber">LEMAIL ASSISTANT</span>
            <button onClick={() => setOpen(false)} className="text-slate-500 hover:text-white">×</button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-sm">
            {!turns.length && (
              <div className="text-slate-500 text-xs leading-relaxed">
                Ask me to find mail across all your mailboxes:<br />
                · "invoice from AWS last month"<br />
                · "unread from sarah this week"<br />
                · "anything about the contract renewal"
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className={t.role === 'user' ? 'text-right' : ''}>
                <div className={`inline-block max-w-[90%] px-3 py-2 rounded text-left whitespace-pre-wrap ${
                  t.role === 'user' ? 'bg-board-amber/15 text-board-amber' : 'bg-board-bg border border-board-edge'}`}>
                  {t.content}
                  {t.citations?.length ? (
                    <div className="mt-2 space-y-1 border-t border-board-edge pt-2">
                      {t.citations.slice(0, 6).map((c) => (
                        <button key={c.id} onClick={() => onOpenMessage(c.id)}
                          className="block w-full text-left text-xs text-board-cyan hover:underline">
                          [{c.n}] {c.subject || '(no subject)'} — {c.senderName || c.senderEmail}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                {t.model && <div className="text-[10px] text-slate-600 mt-0.5">via {t.model}</div>}
              </div>
            ))}
            {busy && <div className="text-slate-500 text-xs">searching…</div>}
            <div ref={endRef} />
          </div>
          <div className="p-2 border-t border-board-edge flex gap-2">
            <input value={input} onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && send()}
              placeholder="find mail…" autoFocus
              className="flex-1 bg-board-bg border border-board-edge rounded px-3 py-1.5 text-sm outline-none focus:border-board-amber" />
            <button onClick={send} disabled={busy} className="px-3 bg-board-amber text-board-bg rounded font-bold disabled:opacity-50">➤</button>
          </div>
        </div>
      )}
    </>
  );
}
