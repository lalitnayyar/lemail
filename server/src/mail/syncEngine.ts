import { config } from '../config';
import { query } from '../db';
import { Mailbox } from '../types';
import { syncGmailApiMailbox } from './gmailSync';
import { syncImapMailbox } from './imapSync';

const running = new Set<number>();
const timers = new Map<number, NodeJS.Timeout>();
let started = false;

export async function syncMailbox(id: number): Promise<number> {
  if (running.has(id)) return 0;
  running.add(id);
  try {
    const r = await query<Mailbox>('SELECT * FROM mailboxes WHERE id=$1', [id]);
    if (!r.rowCount) return 0;
    const mb = r.rows[0];
    if (!mb.enabled) return 0;
    if (mb.type === 'gmail_api') return await syncGmailApiMailbox(mb);
    return await syncImapMailbox(mb);
  } catch (e: any) {
    console.error(`[sync] mailbox ${id} failed:`, e?.message || e);
    return -1;
  } finally {
    running.delete(id);
  }
}

async function tick() {
  const r = await query<Mailbox>('SELECT id, enabled FROM mailboxes WHERE enabled=true');
  for (const mb of r.rows) schedule(mb.id);
}

function schedule(id: number) {
  if (timers.has(id) || running.has(id)) return;
  const t = setTimeout(async () => {
    timers.delete(id);
    await syncMailbox(id);
    timers.set(id, setTimeout(() => { timers.delete(id); schedule(id); }, intervalFor(id) * 1000));
  }, 1000 + Math.random() * 5000);
  timers.set(id, t);
}

let intervalCache: Record<number, number> = {};
async function refreshIntervals() {
  const r = await query('SELECT id, sync_interval FROM mailboxes');
  intervalCache = Object.fromEntries(r.rows.map((x: any) => [x.id, x.sync_interval]));
}
const intervalFor = (id: number) => intervalCache[id] || config.syncIntervalSec;

export async function startSyncEngine(): Promise<void> {
  if (started) return;
  started = true;
  await refreshIntervals();
  setInterval(refreshIntervals, 60_000);
  setInterval(tick, Math.max(10, config.syncIntervalSec) * 1000);
  await tick();
  console.log('[sync] engine started');
}

export function stopMailbox(id: number) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
}
