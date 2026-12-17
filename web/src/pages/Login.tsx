import { FormEvent, useEffect, useState } from 'react';
import { get, post } from '../api';
import { FlapText } from '../components/FlapText';
import { Logo } from '../components/Logo';

const TICKER = 'LHR→JFK · ALL MAILBOXES ON TIME · UNIFIED INBOX BOARDING NOW · SFO→TYO · SPLIT-FLAP SYNCHRONIZED · ';

type Status = { kind: 'info' | 'ok' | 'err'; text: string };
const statusColor = (s: Status) => s.kind === 'ok' ? 'text-board-green' : s.kind === 'err' ? 'text-board-red' : 'text-board-cyan';

export default function Login({ onLogin }: { onLogin: () => void }) {
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [accessOpen, setAccessOpen] = useState(false);

  // sign-in / setup card — independent state
  const [lEmail, setLEmail] = useState('');
  const [lPass, setLPass] = useState('');
  const [lName, setLName] = useState('');
  const [lBusy, setLBusy] = useState(false);
  const [lStatus, setLStatus] = useState<Status>({ kind: 'info', text: 'ALL SYSTEMS OPERATIONAL' });
  const [lShake, setLShake] = useState(false);

  // early access card — independent state
  const [aName, setAName] = useState('');
  const [aEmail, setAEmail] = useState('');
  const [aBusy, setABusy] = useState(false);
  const [aStatus, setAStatus] = useState<Status | null>(null);
  const [aShake, setAShake] = useState(false);

  useEffect(() => {
    get('/auth/bootstrap').then((r) => setNeedsSetup(r.needsSetup)).catch(() => setNeedsSetup(false));
  }, []);

  async function submitLogin(e: FormEvent) {
    e.preventDefault();
    if (lBusy) return;
    setLBusy(true);
    try {
      const path = needsSetup ? '/auth/bootstrap' : '/auth/login';
      await post(path, { email: lEmail, password: lPass, name: lName });
      setLStatus({ kind: 'ok', text: 'BOARDING — WELCOME ABOARD' });
      setTimeout(onLogin, 700);
    } catch (err: any) {
      setLStatus({ kind: 'err', text: (err?.message === 'invalid credentials' ? 'ACCESS DENIED' : (err?.message || 'ERROR')).toUpperCase() });
      setLShake(true);
      setTimeout(() => setLShake(false), 450);
    } finally {
      setLBusy(false);
    }
  }

  async function submitAccess(e: FormEvent) {
    e.preventDefault();
    if (aBusy) return;
    setABusy(true);
    setAStatus(null);
    try {
      await post('/access/request', { name: aName, email: aEmail });
      setAStatus({ kind: 'ok', text: "REQUEST LOGGED — YOU'RE ON THE LIST" });
      setAName(''); setAEmail('');
    } catch (err: any) {
      setAStatus({ kind: 'err', text: (err?.message || 'ERROR').toUpperCase() });
      setAShake(true);
      setTimeout(() => setAShake(false), 450);
    } finally {
      setABusy(false);
    }
  }

  return (
    <div className="min-h-screen board-glow scanlines flex flex-col items-center justify-center p-6 relative overflow-hidden">
      {/* ambient ticker */}
      <div className="ticker-strip absolute top-6 left-0 right-0 text-board-amber/40 text-xs tracking-[.25em]">
        <div className="ticker-inner">{TICKER.repeat(4)}</div>
      </div>

      <div className="flip-in mb-10"><Logo size={72} /></div>

      <div className="flex flex-col md:flex-row gap-6 w-full max-w-3xl items-stretch">
        {/* login / setup card */}
        <div className={`flip-in flex-1 bg-board-tile border border-board-edge rounded-lg p-6 ${lShake ? 'shake' : ''}`}>
          <div className="text-xs text-slate-500 tracking-[.3em] mb-1">
            {needsSetup ? 'FIRST DEPARTURE — CREATE ADMIN' : 'BOARDING PASS'}
          </div>
          <FlapText text={needsSetup ? 'SETUP' : 'SIGN IN'} className="text-3xl mb-5 block flap-amber" />

          <form onSubmit={submitLogin} className="space-y-3" autoComplete="off">
            {needsSetup && (
              <input value={lName} onChange={(e) => setLName(e.target.value)} placeholder="NAME" required
                className="w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-amber outline-none" />
            )}
            <input value={lEmail} onChange={(e) => setLEmail(e.target.value)} placeholder="EMAIL" type="email" required
              autoComplete="username"
              className="w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-amber outline-none" />
            <input value={lPass} onChange={(e) => setLPass(e.target.value)} placeholder="PASSWORD" type="password" required minLength={8}
              autoComplete={needsSetup ? 'new-password' : 'current-password'}
              className="w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-amber outline-none" />
            <button disabled={lBusy}
              className="w-full bg-board-amber/90 hover:bg-board-amber text-board-bg font-bold tracking-widest py-2 rounded transition disabled:opacity-50">
              {lBusy ? '…' : needsSetup ? 'CREATE ADMIN' : 'BOARD →'}
            </button>
          </form>

          <div className={`mt-4 text-xs tracking-[.2em] min-h-[1.5rem] ${statusColor(lStatus)}`}>
            <FlapText text={lStatus.text} stagger={12} />
          </div>
        </div>

        {/* early access card */}
        <div className={`flip-in flex-1 bg-board-tile/60 border border-board-edge rounded-lg p-6 flex flex-col ${aShake ? 'shake' : ''}`}
          style={{ animationDelay: '.15s' }}>
          <div className="text-xs text-slate-500 tracking-[.3em] mb-1">EARLY ACCESS</div>
          <FlapText text="GET ON LIST" className="text-3xl mb-4 block flap-amber" stagger={40} />
          <p className="text-sm text-slate-400 leading-relaxed mb-4">
            Your mailboxes. One departure board.{' '}
            <span className="text-board-amber">Be first on the tarmac.</span>
          </p>
          {accessOpen ? (
            <form onSubmit={submitAccess} className="space-y-3 flex-1 flex flex-col" autoComplete="off">
              <input value={aName} onChange={(e) => setAName(e.target.value)} placeholder="NAME" required
                autoComplete="off"
                className="w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-cyan outline-none" />
              <input value={aEmail} onChange={(e) => setAEmail(e.target.value)} placeholder="EMAIL" type="email" required
                autoComplete="off"
                className="w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-cyan outline-none" />
              <div className="flex gap-2">
                <button disabled={aBusy} className="flex-1 bg-board-cyan/90 hover:bg-board-cyan text-board-bg font-bold tracking-widest py-2 rounded transition disabled:opacity-50">
                  {aBusy ? '…' : 'REQUEST ACCESS'}
                </button>
                <button type="button" onClick={() => { setAccessOpen(false); setAStatus(null); }}
                  className="px-4 border border-board-edge rounded text-slate-400 hover:text-white">×</button>
              </div>
              <div className={`text-xs tracking-[.2em] min-h-[1.5rem] ${aStatus ? statusColor(aStatus) : 'text-transparent'}`}>
                {aStatus && <FlapText text={aStatus.text} stagger={12} />}
              </div>
            </form>
          ) : (
            <div className="flex-1 flex flex-col justify-end">
              <div className="text-xs text-slate-500 mb-3 leading-relaxed">
                Accounts are provisioned by request only — an admin reviews every boarding request.
              </div>
              <button onClick={() => setAccessOpen(true)}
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
