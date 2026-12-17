import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { get, post } from '../api';
import BriefingPanel from '../components/BriefingPanel';
import ChatWidget from '../components/ChatWidget';
import FilterBar from '../components/FilterBar';
import { FlapText } from '../components/FlapText';
import { Logo } from '../components/Logo';
import MessageDetail from '../components/MessageDetail';
import { originIcon } from '../originIcon';
import { toast, toastUpdate } from '../toast';
import { FilterSpec, MessageRow } from '../types';

const REFRESH_MS = 15_000;

function specToParams(s: FilterSpec): URLSearchParams {
  const p = new URLSearchParams();
  if (s.mailboxIds?.length) p.set('mailboxIds', s.mailboxIds.join(','));
  if (s.senders?.length) p.set('senders', s.senders.join(','));
  if (s.labels?.length) p.set('labels', s.labels.join(','));
  if (s.unread) p.set('unread', '1');
  if (s.starred) p.set('starred', '1');
  if (s.hasAttachment) p.set('hasAttachment', '1');
  if (s.from) p.set('from', s.from);
  if (s.to) p.set('to', s.to);
  if (s.q) p.set('q', s.q);
  return p;
}

function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  return <span className="text-board-amber text-sm">{now.toLocaleTimeString()}</span>;
}

export default function Board() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<{ unread: number; total: number; mailboxes: any[] }>({ unread: 0, total: 0, mailboxes: [] });
  const [selected, setSelected] = useState<number | null>(null);
  const [cursor, setCursor] = useState(0);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [briefing, setBriefing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const nav = useNavigate();
  const listRef = useRef<HTMLDivElement>(null);

  const spec: FilterSpec = useMemo(() => ({
    mailboxIds: searchParams.get('mailboxIds')?.split(',').map(Number).filter(Boolean),
    senders: searchParams.get('senders')?.split(','),
    labels: searchParams.get('labels')?.split(','),
    unread: searchParams.get('unread') === '1',
    starred: searchParams.get('starred') === '1',
    hasAttachment: searchParams.get('hasAttachment') === '1',
    from: searchParams.get('from') || undefined,
    to: searchParams.get('to') || undefined,
    q: searchParams.get('q') || undefined,
  }), [searchParams]);

  const setSpec = (s: FilterSpec) => setSearchParams(specToParams(s));

  const sort = searchParams.get('sort') || 'time';
  const dir = searchParams.get('dir') === 'asc' ? 'asc' : 'desc';
  const setSort = (col: string) => {
    const p = new URLSearchParams(searchParams);
    if (sort === col) p.set('dir', dir === 'asc' ? 'desc' : 'asc');
    else { p.set('sort', col); p.set('dir', col === 'time' ? 'desc' : 'asc'); }
    setSearchParams(p);
  };

  const load = useCallback(async () => {
    const p = specToParams(spec);
    p.set('limit', '300');
    p.set('sort', sort);
    p.set('dir', dir);
    const r = await get(`/messages?${p}`);
    setMessages(r.messages);
    setTotal(r.total);
    get('/settings/status').then(setStatus).catch(() => {});
  }, [spec, sort, dir]);

  useEffect(() => { load(); const t = setInterval(load, REFRESH_MS); return () => clearInterval(t); }, [load]);

  // keyboard nav
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'j') setCursor((c) => Math.min(c + 1, messages.length - 1));
      if (e.key === 'k') setCursor((c) => Math.max(c - 1, 0));
      if (e.key === 'Enter' && messages[cursor]) setSelected(messages[cursor].id);
      if (e.key === 'x' && messages[cursor]) toggleCheck(messages[cursor].id);
      if (e.key === 'a') setChecked((s) => s.size === messages.length ? new Set() : new Set(messages.map((m) => m.id)));
      if (e.key === '/' ) { e.preventDefault(); document.querySelector<HTMLInputElement>('.border-b input')?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [messages, cursor]);

  const toggleCheck = (id: number) =>
    setChecked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const markRead = async (isRead: boolean) => {
    if (!checked.size) return;
    const tid = toast(`MARKING ${checked.size} MESSAGE(S) ${isRead ? 'READ' : 'UNREAD'}…`, 'busy');
    try {
      const r = await post('/messages/read-bulk', { ids: [...checked], isRead });
      toastUpdate(tid, `✓ ${r.updated} MARKED ${isRead ? 'READ' : 'UNREAD'}`, 'ok');
    } catch (e: any) {
      toastUpdate(tid, `✗ ${e.message || 'FAILED'}`, 'err');
    }
    setChecked(new Set());
    load();
  };

  const healthChip = (s: string) =>
    s === 'connected' ? 'text-board-green' : s === 'auth-expired' || s === 'error' ? 'text-board-red' : 'text-board-amber';
  const healthLabel = (s: string) =>
    ({ connected: 'ON TIME', 'auth-expired': 'RE-AUTH', error: 'DELAYED', paused: 'HELD', pending: 'TAXIING' } as Record<string, string>)[s] || s.toUpperCase();

  const fmt = (iso: string) => {
    const d = new Date(iso);
    const today = new Date().toDateString() === d.toDateString();
    return today ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                 : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  return (
    <div className="min-h-screen board-glow scanlines flex flex-col">
      {/* header */}
      <header className="flex items-center gap-6 px-4 py-3 border-b border-board-edge">
        <Link to="/"><Logo size={38} /></Link>
        <div className="flex items-center gap-3 text-xs">
          {status.mailboxes.map((m: any) => (
            <span key={m.id} className="badge" style={{ borderLeftColor: m.color, borderLeftWidth: 3 }}>
              <span className="text-slate-300">{m.name}</span>{' '}
              <span className={healthChip(m.status)}>{healthLabel(m.status)}</span>
            </span>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-4">
          <span className="text-xs text-slate-400">UNREAD <span className="text-board-amber">{status.unread}</span></span>
          <Clock />
          <button className="badge text-board-cyan hover:bg-board-cyan/10 disabled:opacity-50" disabled={syncing}
            onClick={async () => {
              setSyncing(true);
              const tid = toast('SYNCING ALL MAILBOXES…', 'busy');
              try {
                const r = await post('/mailboxes/sync-all');
                const failed = (r.results || []).filter((x: any) => x.synced < 0).length;
                toastUpdate(tid, failed ? `SYNC DONE — ${r.total} NEW · ${failed} FAILED` : `SYNC COMPLETE — ${r.total} NEW`, failed ? 'err' : 'ok');
              } catch (e: any) {
                toastUpdate(tid, `✗ SYNC FAILED — ${e.message || 'ERROR'}`, 'err');
              }
              await load();
              setSyncing(false);
            }}>
            {syncing ? 'SYNCING…' : '⟳ SYNC ALL'}
          </button>
          <button className="badge text-board-amber hover:bg-board-amber/10" onClick={() => setBriefing(true)}>✦ BRIEFING</button>
          <Link to="/settings" className="badge text-slate-400 hover:text-white">SETTINGS</Link>
          <button className="badge text-slate-500 hover:text-white"
            onClick={() => post('/auth/logout').then(() => nav('/login'))}>EXIT</button>
        </div>
      </header>

      <FilterBar spec={spec} onChange={setSpec} />

      {/* column headers — click to sort */}
      <div className="grid grid-cols-[1.25rem_7rem_1fr_14rem_5rem] md:grid-cols-[1.25rem_8rem_1fr_16rem_6rem_5rem] gap-2 px-4 py-2 text-[10px] tracking-[.3em] text-slate-500 border-b border-board-edge items-center">
        <input type="checkbox" className="flap-check" title="Select all (a)"
          checked={messages.length > 0 && checked.size === messages.length}
          onChange={() => setChecked((s) => s.size === messages.length ? new Set() : new Set(messages.map((m) => m.id)))} />
        {([['ORIGIN', 'mailbox', 'text-left'], ['FLIGHT / SUBJECT', 'subject', 'text-left'], ['REMARKS', 'snippet', 'hidden md:block text-left'], ['FROM', 'sender', 'text-left'], ['TIME', 'time', 'text-right']] as const).map(([label, key, cls]) => (
          <button key={key} onClick={() => setSort(key)}
            className={`tracking-[.3em] hover:text-slate-300 ${sort === key ? 'text-board-amber' : ''} ${cls}`}>
            {label}{sort === key && <span className="ml-1">{dir === 'asc' ? '▲' : '▼'}</span>}
          </button>
        ))}
      </div>

      {/* rows */}
      <div ref={listRef} className="flex-1 overflow-y-auto">
        {!messages.length && (
          <div className="p-10 text-center text-slate-500 text-sm">
            <FlapText text={total === 0 ? 'NO DEPARTURES — ADD A MAILBOX IN SETTINGS' : 'NO MATCHING DEPARTURES'} className="text-lg flap-amber" />
          </div>
        )}
        {messages.map((m, i) => {
          const mbIcon = originIcon(m.mailboxName);
          const senderColor = originIcon(m.senderEmail || '').color;
          return (
          <div key={m.id} onClick={() => { setCursor(i); setSelected(m.id); }}
            className={`board-row ${m.isRead ? '' : 'board-row--unread'} grid grid-cols-[1.25rem_8.5rem_1fr_14rem_5rem] md:grid-cols-[1.25rem_9rem_1fr_16rem_6rem_5rem] gap-2 px-4 py-1.5 border-b border-board-edge/50 cursor-pointer text-sm items-center ${cursor === i ? 'bg-board-edge/40' : ''} ${checked.has(m.id) ? 'bg-board-edge/25' : ''}`}>
            <input type="checkbox" className="flap-check justify-self-center" checked={checked.has(m.id)}
              onClick={(e) => e.stopPropagation()} onChange={() => toggleCheck(m.id)} />
            <span className="badge justify-self-start max-w-full truncate min-w-0" style={{ borderLeftColor: m.mailboxColor, borderLeftWidth: 3, color: m.mailboxColor }}>
              <span className="mr-1" style={{ color: mbIcon.color }}>{mbIcon.glyph}</span>
              {m.mailboxName.split('@')[0].slice(0, 10).toUpperCase()}
            </span>
            <span className={`flap-subject flap-line ${m.isRead ? 'text-slate-500' : 'text-slate-100'}`}>
              {!m.isRead && <span className="text-board-amber mr-1">●</span>}
              {m.isStarred && <span className="text-board-amber mr-1">★</span>}
              <FlapText text={m.subject || '(no subject)'} stagger={6} />
              {m.hasAttachment && <span className="ml-2 text-slate-500">📎</span>}
            </span>
            <span className={`hidden md:block flap-line text-xs ${m.isRead ? 'text-slate-600' : 'text-slate-500'}`}>
              <FlapText text={m.snippet || '—'} stagger={2} />
            </span>
            <span className="truncate text-xs" style={{ color: senderColor }} title={m.senderEmail}>
              {m.senderName || m.senderEmail}
            </span>
            <span className={`text-xs text-right ${m.isRead ? 'text-slate-500' : 'text-board-amber'}`}>{fmt(m.receivedAt)}</span>
          </div>
          );
        })}
      </div>

      {/* bulk-selection action bar */}
      {checked.size > 0 && (
        <div className="flex items-center gap-3 px-4 py-2 border-t border-board-amber/40 bg-board-edge/60 text-xs">
          <span className="text-board-amber">{checked.size} SELECTED</span>
          <button className="badge text-board-green hover:text-white" onClick={() => markRead(true)}>MARK READ</button>
          <button className="badge text-slate-400 hover:text-white" onClick={() => markRead(false)}>MARK UNREAD</button>
          <button className="badge text-slate-500 hover:text-white" onClick={() => setChecked(new Set())}>CLEAR</button>
        </div>
      )}

      <footer className="px-4 py-1.5 border-t border-board-edge text-[10px] tracking-[.25em] text-slate-600 flex justify-between">
        <span>{total} DEPARTURES · j/k NAVIGATE · ENTER OPEN · X SELECT · a ALL · / SEARCH</span>
        <span>LEMAIL v0.3.6</span>
      </footer>

      {selected !== null && <MessageDetail id={selected} onClose={() => setSelected(null)} />}
      {briefing && <BriefingPanel onClose={() => setBriefing(false)} onChanged={load} />}
      <ChatWidget onOpenMessage={setSelected} />
    </div>
  );
}
