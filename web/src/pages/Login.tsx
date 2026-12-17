import { FormEvent, useEffect, useRef, useState } from 'react';
import { get, post } from '../api';
import { FlapText } from '../components/FlapText';
import { Logo } from '../components/Logo';

const TICKER = 'LHR→JFK · ALL MAILBOXES ON TIME · UNIFIED INBOX BOARDING NOW · SFO→TYO · SPLIT-FLAP SYNCHRONIZED · ';

export default function Login({ onLogin }: { onLogin: () => void }) {
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'login' | 'access'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'info' | 'ok' | 'err'; text: string }>({ kind: 'info', text: 'ALL SYSTEMS OPERATIONAL' });
  const [shake, setShake] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    get('/auth/bootstrap').then((r) => setNeedsSetup(r.needsSetup)).catch(() => setNeedsSetup(false));
  }, []);

  const fail = (msg: string) => {
    setStatus({ kind: 'err', text: msg.toUpperCase() });
    setShake(true);
    setTimeout(() => setShake(false), 450);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (mode === 'access') {
        await post('/access/request', { name, email });
        setStatus({ kind: 'ok', text: "REQUEST LOGGED — YOU'RE ON THE LIST" });
        setName(''); setEmail('');
        return;
      }
      const path = needsSetup ? '/auth/bootstrap' : '/auth/login';
      await post(path, { email, password, name });
      setStatus({ kind: 'ok', text: 'BOARDING — WELCOME ABOARD' });
      setTimeout(onLogin, 700);
    } catch (err: any) {
      fail(err?.message === 'invalid credentials' ? 'ACCESS DENIED' : (err?.message || 'ERROR'));
    } finally {
      setBusy(false);
    }
  }

  const statusColor = status.kind === 'ok' ? 'text-board-green' : status.kind === 'err' ? 'text-board-red' : 'text-board-cyan';

  return (
    <div className="min-h-screen board-glow scanlines flex flex-col items-center justify-center p-6 relative overflow-hidden">
      {/* ambient ticker */}
      <div className="ticker-strip absolute top-6 left-0 right-0 text-board-amber/40 text-xs tracking-[.25em]">
        <div className="ticker-inner">{TICKER.repeat(4)}</div>
      </div>

      <div className="flip-in mb-10"><Logo size={72} /></div>

      <div className="flex flex-col md:flex-row gap-6 w-full max-w-3xl items-stretch">
        {/* login / setup card */}
        <div ref={cardRef} className={`flip-in flex-1 bg-board-tile border border-board-edge rounded-lg p-6 ${shake ? 'shake' : ''}`}>
          <div className="text-xs text-slate-500 tracking-[.3em] mb-1">
            {needsSetup ? 'FIRST DEPARTURE — CREATE ADMIN' : 'BOARDING PASS'}
          </div>
          <FlapText text={needsSetup ? 'SETUP' : 'SIGN IN'} className="text-3xl mb-5 block flap-amber" />

          <form onSubmit={submit} className="space-y-3">
            {needsSetup && (
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="NAME"
                className="w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-amber outline-none" />
            )}
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="EMAIL" type="email" required
              className="w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-amber outline-none" />
            <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="PASSWORD" type="password" required minLength={8}
              className="w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-amber outline-none" />
            <button disabled={busy}
              className="w-full bg-board-amber/90 hover:bg-board-amber text-board-bg font-bold tracking-widest py-2 rounded transition disabled:opacity-50">
              {busy ? '…' : needsSetup ? 'CREATE ADMIN' : 'BOARD →'}
            </button>
          </form>

          <div className={`mt-4 text-xs tracking-[.2em] ${statusColor}`}>
            <FlapText text={status.text} stagger={12} />
          </div>
        </div>

        {/* early access card */}
        <div className="flip-in flex-1 bg-board-tile/60 border border-board-edge rounded-lg p-6 flex flex-col" style={{ animationDelay: '.15s' }}>
          <div className="text-xs text-slate-500 tracking-[.3em] mb-1">EARLY ACCESS</div>
          <FlapText text="GET ON LIST" className="text-3xl mb-4 block flap-amber" stagger={40} />
          <p className="text-sm text-slate-400 leading-relaxed mb-4">
            Your mailboxes. One departure board.{' '}
            <span className="text-board-amber">Be first on the tarmac.</span>
          </p>
          {mode === 'access' ? (
            <form onSubmit={submit} className="space-y-3 flex-1">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="NAME" required
                className="w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-cyan outline-none" />
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="EMAIL" type="email" required
                className="w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-cyan outline-none" />
              <div className="flex gap-2">
                <button disabled={busy} className="flex-1 bg-board-cyan/90 hover:bg-board-cyan text-board-bg font-bold tracking-widest py-2 rounded transition disabled:opacity-50">
                  {busy ? '…' : 'REQUEST ACCESS'}
                </button>
                <button type="button" onClick={() => setMode('login')} className="px-4 border border-board-edge rounded text-slate-400 hover:text-white">×</button>
              </div>
            </form>
          ) : (
            <div className="flex-1 flex flex-col justify-end">
              <div className="text-xs text-slate-500 mb-3 leading-relaxed">
                Accounts are provisioned by request only — an admin reviews every boarding request.
              </div>
              <button onClick={() => setMode('access')}
                className="border border-board-cyan/60 text-board-cyan hover:bg-board-cyan/10 tracking-widest py-2 rounded transition">
                REQUEST EARLY ACCESS →
              </button>
            </div>
          )}
        </div>
      </div>

      {/* departures footer */}
      <div className="absolute bottom-6 left-0 right-0 ticker-strip text-slate-600 text-xs tracking-[.25em]">
        <div className="ticker-inner" style={{ animationDuration: '40s' }}>
          {'GATE A1 · GMAIL API CONNECTED · GATE B2 · IMAP IDLE WATCHING · GATE C3 · AI CHAIN READY · '.repeat(4)}
        </div>
      </div>
    </div>
  );
}
