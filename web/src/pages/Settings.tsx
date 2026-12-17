import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { del, get, post, put } from '../api';
import { FlapText } from '../components/FlapText';
import { Logo } from '../components/Logo';
import { AiProvider, Mailbox } from '../types';
import { setToastMs, toast, toastMs, toastUpdate } from '../toast';

const TABS = ['MAILBOXES', 'ACCESS REQUESTS', 'AI PROVIDERS', 'APPEARANCE', 'SECURITY'] as const;
type Tab = (typeof TABS)[number];

const inputCls = 'w-full bg-board-bg border border-board-edge rounded px-3 py-2 text-sm focus:border-board-amber outline-none';
const btnCls = 'bg-board-amber/90 hover:bg-board-amber text-board-bg font-bold tracking-widest px-4 py-2 rounded text-xs disabled:opacity-50';

export default function Settings() {
  const [tab, setTab] = useState<Tab>('MAILBOXES');
  return (
    <div className="min-h-screen board-glow scanlines">
      <header className="flex items-center gap-4 px-4 py-3 border-b border-board-edge">
        <Link to="/"><Logo size={34} /></Link>
        <FlapText text="SETTINGS" className="text-lg flap-amber" />
        <Link to="/" className="ml-auto badge text-slate-400 hover:text-white">← BOARD</Link>
      </header>
      <nav className="flex gap-1 px-4 py-2 border-b border-board-edge">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`badge ${tab === t ? 'text-board-amber border-board-amber' : 'text-slate-400'}`}>{t}</button>
        ))}
      </nav>
      <main className="p-4 max-w-4xl">
        {tab === 'MAILBOXES' && <MailboxesTab />}
        {tab === 'ACCESS REQUESTS' && <AccessTab />}
        {tab === 'AI PROVIDERS' && <AiTab />}
        {tab === 'APPEARANCE' && <AppearanceTab />}
        {tab === 'SECURITY' && <SecurityTab />}
      </main>
    </div>
  );
}

// ---------------- Mailboxes ----------------
function MailboxesTab() {
  const [boxes, setBoxes] = useState<Mailbox[]>([]);
  const [wizard, setWizard] = useState(false);
  const load = () => get('/mailboxes').then((r) => setBoxes(r.mailboxes));
  useEffect(() => { load(); }, []);

  const act = async (id: number, action: string) => {
    const tid = action === 'sync' || action === 'test' ? toast(`${action.toUpperCase()} IN PROGRESS…`, 'busy') : 0;
    try {
      await post(`/mailboxes/${id}/${action}`);
      if (tid) toastUpdate(tid, `✓ ${action.toUpperCase()} OK`, 'ok');
      else toast(`${action.toUpperCase()} APPLIED`, 'ok');
    } catch (e: any) {
      if (tid) toastUpdate(tid, `✗ ${e.message}`, 'err'); else toast(`✗ ${e.message}`, 'err');
    }
    load();
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-board-amber tracking-widest text-sm">CONFIGURED MAILBOXES</h2>
        <button className={btnCls} onClick={() => setWizard(true)}>+ ADD MAILBOX</button>
      </div>
      {wizard && <MailboxWizard onDone={() => { setWizard(false); load(); }} onCancel={() => setWizard(false)} />}
      <div className="space-y-2">
        {boxes.map((m) => (
          <div key={m.id} className="bg-board-tile border border-board-edge rounded p-3 flex flex-wrap items-center gap-3">
            <span className="w-3 h-3 rounded-sm" style={{ background: m.color }} />
            <div className="min-w-[10rem]">
              <div className="text-sm">{m.name}</div>
              <div className="text-xs text-slate-500">{m.email} · {m.type}</div>
            </div>
            <span className={`badge ${m.status === 'connected' ? 'text-board-green' : m.status === 'paused' ? 'text-slate-500' : 'text-board-red'}`}>
              {m.status.toUpperCase()}
            </span>
            <span className="text-xs text-slate-500">{m.unread} unread / {m.total} total</span>
            <div className="ml-auto flex gap-1">
              <button className="badge text-board-cyan" onClick={() => act(m.id, 'test')}>TEST</button>
              <button className="badge text-board-cyan" onClick={() => act(m.id, 'sync')}>SYNC</button>
              {m.enabled
                ? <button className="badge text-board-amber" onClick={() => act(m.id, 'pause')}>PAUSE</button>
                : <button className="badge text-board-green" onClick={() => act(m.id, 'resume')}>RESUME</button>}
              <button className="badge text-board-red" onClick={() => confirm(`Remove ${m.name}?`) && del(`/mailboxes/${m.id}`).then(load)}>REMOVE</button>
            </div>
            {m.statusDetail && <div className="w-full text-xs text-board-red/80">{m.statusDetail}</div>}
          </div>
        ))}
        {!boxes.length && <div className="text-slate-500 text-sm">No mailboxes yet — add one to see departures.</div>}
      </div>
    </div>
  );
}

function MailboxWizard({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [mode, setMode] = useState<'pick' | 'oauth' | 'gimap' | 'imap'>('pick');
  const [form, setForm] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const f = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  async function createImap(type: 'imap' | 'gmail_imap') {
    setBusy(true);
    try {
      const cfg = {
        host: form.host || 'imap.gmail.com',
        port: parseInt(form.port || '993', 10),
        secure: true,
        user: form.user, password: form.password,
      };
      await post('/mailboxes', { name: form.name || form.user, type, email: form.user, color: form.color || '#f5c542', config: cfg });
      onDone();
    } catch (e: any) { alert(e.message); } finally { setBusy(false); }
  }

  async function startOauth() {
    setBusy(true);
    try {
      const r = await post('/mailboxes/gmail/oauth/start', {
        clientId: form.clientId, clientSecret: form.clientSecret,
        name: form.name || 'Gmail', color: form.color || '#ea4335',
      });
      window.open(r.url, '_blank', 'width=600,height=700');
      onDone();
    } catch (e: any) { alert(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="bg-board-tile border border-board-cyan/40 rounded p-4 mb-4 flip-in">
      {mode === 'pick' && (
        <div className="grid md:grid-cols-3 gap-3">
          {[
            { k: 'oauth' as const, t: 'GMAIL — OAUTH API', d: 'Google sign-in, labels, history sync. Needs a Google Cloud project (guided).' },
            { k: 'gimap' as const, t: 'GMAIL — IMAP', d: 'Simple: Google app password. No Cloud project needed.' },
            { k: 'imap' as const, t: 'OTHER IMAP', d: 'Outlook, Yahoo, Fastmail, self-hosted — host + credentials.' },
          ].map((o) => (
            <button key={o.k} onClick={() => setMode(o.k)}
              className="text-left border border-board-edge rounded p-3 hover:border-board-amber transition">
              <div className="text-board-amber text-sm mb-1">{o.t}</div>
              <div className="text-xs text-slate-400">{o.d}</div>
            </button>
          ))}
          <button onClick={onCancel} className="text-slate-500 text-xs md:col-span-3">cancel</button>
        </div>
      )}

      {mode === 'oauth' && (
        <div className="space-y-3">
          <div className="text-board-amber text-sm tracking-widest">GMAIL API — GUIDED SETUP</div>
          <ol className="text-xs text-slate-400 list-decimal ml-4 space-y-1">
            <li>Go to <span className="text-board-cyan">console.cloud.google.com</span> → create a project</li>
            <li>Enable the <b>Gmail API</b></li>
            <li>OAuth consent screen → External → fill basics</li>
            <li>Credentials → Create <b>OAuth client ID</b> (Web application)</li>
            <li>Add authorized redirect URI shown below</li>
          </ol>
          <div className="text-xs bg-board-bg border border-board-edge rounded p-2 select-all">
            {location.origin}/api/mailboxes/gmail/callback
          </div>
          <input className={inputCls} placeholder="CLIENT ID" value={form.clientId || ''} onChange={f('clientId')} />
          <input className={inputCls} placeholder="CLIENT SECRET" value={form.clientSecret || ''} onChange={f('clientSecret')} />
          <input className={inputCls} placeholder="DISPLAY NAME" value={form.name || ''} onChange={f('name')} />
          <div className="flex gap-2">
            <button className={btnCls} disabled={busy} onClick={startOauth}>{busy ? '…' : 'CONNECT GOOGLE →'}</button>
            <button className="badge text-slate-500" onClick={() => setMode('pick')}>← back</button>
          </div>
        </div>
      )}

      {(mode === 'gimap' || mode === 'imap') && (
        <div className="space-y-3">
          <div className="text-board-amber text-sm tracking-widest">{mode === 'gimap' ? 'GMAIL VIA IMAP' : 'IMAP ACCOUNT'}</div>
          {mode === 'gimap' && (
            <p className="text-xs text-slate-400">
              Requires 2FA on the Google account. Generate an app password at{' '}
              <span className="text-board-cyan">myaccount.google.com/apppasswords</span>.
            </p>
          )}
          <input className={inputCls} placeholder="DISPLAY NAME" value={form.name || ''} onChange={f('name')} />
          {mode === 'imap' && (
            <div className="grid grid-cols-3 gap-2">
              <input className={`${inputCls} col-span-2`} placeholder="IMAP HOST (imap.example.com)" value={form.host || ''} onChange={f('host')} />
              <input className={inputCls} placeholder="PORT (993)" value={form.port || ''} onChange={f('port')} />
            </div>
          )}
          <input className={inputCls} placeholder="EMAIL / USERNAME" value={form.user || ''} onChange={f('user')} />
          <input className={inputCls} type="password" placeholder={mode === 'gimap' ? 'APP PASSWORD' : 'PASSWORD'} value={form.password || ''} onChange={f('password')} />
          <div className="flex gap-2">
            <button className={btnCls} disabled={busy} onClick={() => createImap(mode === 'gimap' ? 'gmail_imap' : 'imap')}>
              {busy ? '…' : 'ADD MAILBOX'}
            </button>
            <button className="badge text-slate-500" onClick={() => setMode('pick')}>← back</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- Access requests ----------------
function AccessTab() {
  const [reqs, setReqs] = useState<any[]>([]);
  const [notice, setNotice] = useState('');
  const load = () => get('/access').then((r) => setReqs(r.requests));
  useEffect(() => { load(); }, []);

  const approve = async (id: number) => {
    const r = await post(`/access/${id}/approve`);
    setNotice(`Approved ${r.email} — one-time password: ${r.oneTimePassword} (share it manually)`);
    load();
  };

  return (
    <div>
      <h2 className="text-board-amber tracking-widest text-sm mb-4">EARLY-ACCESS REQUESTS</h2>
      {notice && <div className="mb-3 p-2 border border-board-green/40 text-board-green text-xs rounded">{notice}</div>}
      <div className="space-y-2">
        {reqs.map((r) => (
          <div key={r.id} className="bg-board-tile border border-board-edge rounded p-3 flex items-center gap-3">
            <div><div className="text-sm">{r.name}</div><div className="text-xs text-slate-500">{r.email}</div></div>
            <span className={`badge ml-auto ${r.status === 'pending' ? 'text-board-amber' : r.status === 'approved' ? 'text-board-green' : 'text-board-red'}`}>
              {r.status.toUpperCase()}
            </span>
            {r.status === 'pending' && (
              <>
                <button className="badge text-board-green" onClick={() => approve(r.id)}>APPROVE</button>
                <button className="badge text-board-red" onClick={() => post(`/access/${r.id}/deny`).then(load)}>DENY</button>
              </>
            )}
          </div>
        ))}
        {!reqs.length && <div className="text-slate-500 text-sm">No requests yet.</div>}
      </div>
    </div>
  );
}

// ---------------- AI providers ----------------
function AiTab() {
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [usage, setUsage] = useState<any[]>([]);
  const [form, setForm] = useState<any>({ provider: 'openai', temperature: 0.2 });
  const [showForm, setShowForm] = useState(false);
  const f = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  const load = () => {
    get('/ai/providers').then((r) => setProviders(r.providers));
    get('/ai/enabled').then((r) => setEnabled(r.enabled));
    get('/ai/usage').then((r) => setUsage(r.usage));
  };
  useEffect(() => { load(); }, []);

  const add = async () => {
    await post('/ai/providers', form).catch((e) => alert(e.message));
    setShowForm(false); setForm({ provider: 'openai', temperature: 0.2 }); load();
  };
  const update = async (id: number, patch: any) => { await put(`/ai/providers/${id}`, patch); load(); };
  const test = async (id: number) => {
    const r = await post(`/ai/providers/${id}/test`);
    alert(r.ok ? `✓ OK (${r.latencyMs}ms): ${r.reply}` : `✗ ${r.error}`);
  };

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <h2 className="text-board-amber tracking-widest text-sm">AI PROVIDER CHAIN</h2>
        <button className={`badge ${enabled ? 'text-board-green border-board-green' : 'text-board-red border-board-red'}`}
          onClick={() => post('/ai/enabled', { enabled: !enabled }).then(load)}>
          AI {enabled ? 'ENABLED' : 'DISABLED'}
        </button>
        <button className={`${btnCls} ml-auto`} onClick={() => setShowForm(!showForm)}>+ ADD PROVIDER</button>
      </div>

      {showForm && (
        <div className="bg-board-tile border border-board-cyan/40 rounded p-4 mb-4 space-y-3 flip-in">
          <div className="grid grid-cols-2 gap-2">
            <select className={inputCls} value={form.provider} onChange={f('provider')}>
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
              <option value="gemini">Google Gemini</option>
              <option value="openai_compat">OpenAI-compatible (Ollama/Azure/…)</option>
            </select>
            <input className={inputCls} placeholder="MODEL (e.g. gpt-4o-mini, claude-sonnet-4-5, gemini-2.0-flash)" value={form.model || ''} onChange={f('model')} />
            <input className={inputCls} placeholder="LABEL" value={form.label || ''} onChange={f('label')} />
            <input className={inputCls} placeholder="API KEY" type="password" value={form.apiKey || ''} onChange={f('apiKey')} />
            {form.provider === 'openai_compat' && (
              <input className={`${inputCls} col-span-2`} placeholder="BASE URL (http://localhost:11434/v1)" value={form.baseUrl || ''} onChange={f('baseUrl')} />
            )}
          </div>
          <button className={btnCls} onClick={add}>ADD TO CHAIN</button>
        </div>
      )}

      <div className="space-y-2 mb-6">
        {providers.map((p) => (
          <div key={p.id} className="bg-board-tile border border-board-edge rounded p-3 flex flex-wrap items-center gap-3">
            <span className={`badge ${p.chainOrder === 1 ? 'text-board-amber border-board-amber' : 'text-slate-400'}`}>
              {p.chainOrder === 1 ? 'PRIMARY' : `FALLBACK ${p.chainOrder - 1}`}
            </span>
            <div>
              <div className="text-sm">{p.label} <span className="text-slate-500">· {p.provider}</span></div>
              <div className="text-xs text-slate-500">{p.model} {p.hasKey ? '· 🔑' : ''}</div>
            </div>
            <div className="ml-auto flex gap-1">
              <button className="badge text-board-cyan" onClick={() => test(p.id)}>TEST</button>
              {p.chainOrder !== 1 && <button className="badge text-board-amber" onClick={() => update(p.id, { chainOrder: 1 })}>MAKE PRIMARY</button>}
              <button className="badge text-slate-400" onClick={() => update(p.id, { enabled: !p.enabled })}>{p.enabled ? 'DISABLE' : 'ENABLE'}</button>
              <button className="badge text-board-red" onClick={() => del(`/ai/providers/${p.id}`).then(load)}>✕</button>
            </div>
          </div>
        ))}
        {!providers.length && <div className="text-slate-500 text-sm">No providers — chat search falls back to plain matching.</div>}
      </div>

      {usage.length > 0 && (
        <>
          <h3 className="text-board-amber tracking-widest text-sm mb-2">USAGE</h3>
          <div className="text-xs text-slate-400 space-y-1">
            {usage.map((u: any, i: number) => (
              <div key={i}>{u.provider}/{u.model} — {u.calls} calls, {u.tokens_in}+{u.tokens_out} tokens, ~{u.avg_latency_ms}ms, {u.failures} failures</div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------- Security ----------------
function SecurityTab() {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <div className="max-w-sm">
      <h2 className="text-board-amber tracking-widest text-sm mb-4">CHANGE PASSWORD</h2>
      <div className="space-y-3">
        <input className={inputCls} type="password" placeholder="CURRENT PASSWORD" value={cur} onChange={(e) => setCur(e.target.value)} />
        <input className={inputCls} type="password" placeholder="NEW PASSWORD (8+)" value={next} onChange={(e) => setNext(e.target.value)} />
        <button className={btnCls} onClick={() =>
          post('/auth/password', { current: cur, next }).then(() => setMsg('password updated')).catch((e) => setMsg(e.message))}>
          UPDATE
        </button>
        {msg && <div className="text-xs text-board-cyan">{msg}</div>}
      </div>
    </div>
  );
}

// ---------------- Appearance ----------------
function AppearanceTab() {
  const [ms, setMs] = useState(toastMs());
  const options = [
    { label: '3 s', v: 3000 }, { label: '5 s', v: 5000 }, { label: '10 s', v: 10000 },
    { label: '20 s', v: 20000 }, { label: '30 s', v: 30000 }, { label: 'STICKY', v: 0 },
  ];
  const save = (v: number) => { setMs(v); setToastMs(v); toast('NOTIFICATION DURATION SAVED', 'ok'); };
  return (
    <div className="max-w-md">
      <h2 className="text-board-amber tracking-widest text-sm mb-4">NOTIFICATIONS</h2>
      <div className="text-xs text-slate-500 mb-2">Toast pop-ups auto-dismiss after:</div>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.v} onClick={() => save(o.v)}
            className={`badge ${ms === o.v ? 'text-board-amber border-board-amber' : 'text-slate-400'}`}>
            {o.label}
          </button>
        ))}
      </div>
      <div className="text-xs text-slate-500 mt-3">
        Progress toasts (SYNCING…, MARKING READ…) stay visible until the action finishes. Click any toast to dismiss it early.
      </div>
    </div>
  );
}
