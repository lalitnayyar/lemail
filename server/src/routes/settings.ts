import { Router } from 'express';
import { requireAuth } from '../auth';
import { query } from '../db';

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

settingsRouter.get('/', async (_req, res) => {
  const r = await query('SELECT key, value FROM settings');
  res.json({ settings: Object.fromEntries(r.rows.map((x: any) => [x.key, x.value])) });
});

settingsRouter.put('/', async (req, res) => {
  const entries = Object.entries(req.body || {});
  for (const [key, value] of entries) {
    if (!/^[a-z0-9_.-]+$/i.test(key)) continue;
    await query(`INSERT INTO settings (key, value) VALUES ($1,$2)
                 ON CONFLICT (key) DO UPDATE SET value=$2`, [key, JSON.stringify(value)]);
  }
  res.json({ ok: true });
});

/** Board-level status: counts + per-mailbox health for header ticker. */
settingsRouter.get('/status', async (_req, res) => {
  const [mb, unread, total] = await Promise.all([
    query(`SELECT id, name, color, status, status_detail, last_sync_at FROM mailboxes ORDER BY id`),
    query(`SELECT count(*)::int AS n FROM messages WHERE NOT is_read`),
    query(`SELECT count(*)::int AS n FROM messages`),
  ]);
  res.json({ mailboxes: mb.rows, unread: unread.rows[0].n, total: total.rows[0].n });
});
