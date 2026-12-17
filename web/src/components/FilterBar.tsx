import { useEffect, useState } from 'react';
import { del, get, post } from '../api';
import { toast } from '../toast';
import { FilterSpec } from '../types';

interface Facets {
  senders: { sender_email: string; n: number }[];
  labels: { label: string; n: number }[];
  mailboxes: { id: number; name: string; color: string; status: string; unread: number }[];
}

export default function FilterBar({ spec, onChange }: { spec: FilterSpec; onChange: (s: FilterSpec) => void }) {
  const [facets, setFacets] = useState<Facets>({ senders: [], labels: [], mailboxes: [] });
  const [presets, setPresets] = useState<{ id: number; name: string; spec: FilterSpec }[]>([]);
  const [q, setQ] = useState(spec.q || '');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    get('/messages/facets').then(setFacets).catch(() => {});
    get('/filters').then((r) => setPresets(r.filters)).catch(() => {});
  }, []);

  const set = (patch: Partial<FilterSpec>) => onChange({ ...spec, ...patch });
  const toggleMailbox = (id: number) => {
    const cur = spec.mailboxIds || [];
    set({ mailboxIds: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
  };
  const toggleLabel = (l: string) => {
    const cur = spec.labels || [];
    set({ labels: cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l] });
  };
  const toggleSender = (s: string) => {
    const cur = spec.senders || [];
    set({ senders: cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s] });
  };
  const clearAll = () => { setQ(''); onChange({}); };

  const savePreset = async () => {
    const name = window.prompt('Preset name:');
    if (!name) return;
    const r = await post('/filters', { name, spec });
    setPresets([...presets, r.filter]);
    toast(`PRESET '${name.toUpperCase()}' SAVED`, 'ok');
  };

  return (
    <div className="border-b border-board-edge">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && set({ q })}
          placeholder="SEARCH MAIL (/) — press Enter"
          className="bg-board-bg border border-board-edge rounded px-3 py-1.5 text-sm w-64 focus:border-board-amber outline-none"
        />
        <button onClick={() => set({ unread: !spec.unread })}
          className={`badge ${spec.unread ? 'border-board-amber text-board-amber' : 'text-slate-400'}`}>
          UNREAD
        </button>
        <button onClick={() => set({ starred: !spec.starred })}
          className={`badge ${spec.starred ? 'border-board-amber text-board-amber' : 'text-slate-400'}`}>
          ★ STARRED
        </button>
        <button onClick={() => set({ hasAttachment: !spec.hasAttachment })}
          className={`badge ${spec.hasAttachment ? 'border-board-amber text-board-amber' : 'text-slate-400'}`}>
          📎 ATTACH
        </button>
        <button onClick={() => setOpen(!open)} className="badge text-slate-400">MORE ▾</button>
        <button onClick={clearAll} className="badge text-slate-500">CLEAR</button>
        <button onClick={savePreset} className="badge text-board-cyan">SAVE PRESET</button>
        <div className="flex gap-1 ml-auto">
          {presets.map((p) => (
            <button key={p.id} onClick={() => onChange(p.spec)}
              onContextMenu={(e) => { e.preventDefault(); del(`/filters/${p.id}`).then(() => { setPresets(presets.filter((x) => x.id !== p.id)); toast(`PRESET '${p.name.toUpperCase()}' DELETED`, 'ok'); }); }}
              className="badge text-board-green" title="click to apply · right-click to delete">
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {open && (
        <div className="px-4 pb-3 flex flex-wrap gap-x-8 gap-y-3 text-xs">
          <div>
            <div className="text-slate-500 mb-1 tracking-widest">MAILBOXES</div>
            <div className="flex flex-wrap gap-1">
              {facets.mailboxes.map((m) => (
                <button key={m.id} onClick={() => toggleMailbox(m.id)}
                  className={`badge ${spec.mailboxIds?.includes(m.id) ? 'text-board-amber border-board-amber' : 'text-slate-400'}`}
                  style={{ borderLeftColor: m.color, borderLeftWidth: 3 }}>
                  {m.name} ({m.unread})
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-slate-500 mb-1 tracking-widest">LABELS</div>
            <div className="flex flex-wrap gap-1">
              {facets.labels.slice(0, 15).map((l) => (
                <button key={l.label} onClick={() => toggleLabel(l.label)}
                  className={`badge ${spec.labels?.includes(l.label) ? 'text-board-amber border-board-amber' : 'text-slate-400'}`}>
                  {l.label} ({l.n})
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-slate-500 mb-1 tracking-widest">TOP SENDERS</div>
            <div className="flex flex-wrap gap-1">
              {facets.senders.slice(0, 12).map((s) => (
                <button key={s.sender_email} onClick={() => toggleSender(s.sender_email)}
                  className={`badge ${spec.senders?.includes(s.sender_email) ? 'text-board-amber border-board-amber' : 'text-slate-400'}`}>
                  {s.sender_email} ({s.n})
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-slate-500 mb-1 tracking-widest">DATE RANGE</div>
            <div className="flex gap-1 items-center">
              <input type="date" value={spec.from?.slice(0, 10) || ''}
                onChange={(e) => set({ from: e.target.value ? `${e.target.value}T00:00:00Z` : undefined })}
                className="bg-board-bg border border-board-edge rounded px-2 py-1" />
              <span className="text-slate-600">→</span>
              <input type="date" value={spec.to?.slice(0, 10) || ''}
                onChange={(e) => set({ to: e.target.value ? `${e.target.value}T23:59:59Z` : undefined })}
                className="bg-board-bg border border-board-edge rounded px-2 py-1" />
            </div>
          </div>
          <div className="w-full flex justify-end">
            <button onClick={clearAll} className="badge text-slate-500 hover:text-white">↺ RESET FILTERS</button>
          </div>
        </div>
      )}
    </div>
  );
}
