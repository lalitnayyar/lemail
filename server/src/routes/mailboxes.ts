import { Router } from 'express';
import { requireAuth } from '../auth';
import { decryptJson, encryptJson } from '../crypto';
import { query } from '../db';
import { exchangeGmailCode, gmailAuthUrl, listGmailLabels, testGmailApi } from '../mail/gmailSync';
import { listImapFolders, testImap } from '../mail/imapSync';
import { syncMailbox } from '../mail/syncEngine';
import { GmailApiConfig, ImapConfig, MailboxType } from '../types';

export const mailboxesRouter = Router();
mailboxesRouter.use(requireAuth);

const publicView = (r: any) => ({
  id: r.id, name: r.name, type: r.type, email: r.email, color: r.color,
  enabled: r.enabled, syncInterval: r.sync_interval, status: r.status,
  statusDetail: r.status_detail, lastSyncAt: r.last_sync_at, checkpoint: r.checkpoint,
});

mailboxesRouter.get('/', async (_req, res) => {
  const r = await query(`
    SELECT m.*, (SELECT count(*)::int FROM messages WHERE mailbox_id=m.id) AS total,
      (SELECT count(*)::int FROM messages WHERE mailbox_id=m.id AND NOT is_read) AS unread
    FROM mailboxes m ORDER BY m.id`);
  res.json({ mailboxes: r.rows.map((x) => ({ ...publicView(x), total: x.total, unread: x.unread })) });
});

mailboxesRouter.get('/:id', async (req, res) => {
  const r = await query('SELECT * FROM mailboxes WHERE id=$1', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'not found' });
  res.json({ mailbox: publicView(r.rows[0]) });
});

/** Create mailbox. type=gmail_api expects pending OAuth config; imap/gmail_imap expect imap fields. */
mailboxesRouter.post('/', async (req, res) => {
  const { name, type, email, color, config: cfg, syncInterval } = req.body || {};
  if (!name || !type || !cfg) return res.status(400).json({ error: 'name, type, config required' });
  if (!['gmail_api', 'gmail_imap', 'imap'].includes(type)) {
    return res.status(400).json({ error: 'invalid type' });
  }
  const r = await query(
    `INSERT INTO mailboxes (name, type, email, color, config_enc, sync_interval)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [name, type as MailboxType, email || cfg.user || '', color || '#f5c542',
     encryptJson(cfg), syncInterval || 0]);
  res.json({ mailbox: publicView(r.rows[0]) });
});

mailboxesRouter.put('/:id', async (req, res) => {
  const { name, color, enabled, syncInterval, config: cfg } = req.body || {};
  const sets: string[] = [];
  const vals: any[] = [req.params.id];
  const push = (col: string, v: any) => { vals.push(v); sets.push(`${col}=$${vals.length}`); };
  if (name !== undefined) push('name', name);
  if (color !== undefined) push('color', color);
  if (enabled !== undefined) push('enabled', enabled);
  if (syncInterval !== undefined) push('sync_interval', syncInterval);
  if (cfg !== undefined) push('config_enc', encryptJson(cfg));
  if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
  const r = await query(`UPDATE mailboxes SET ${sets.join(', ')} WHERE id=$1 RETURNING *`, vals);
  if (!r.rowCount) return res.status(404).json({ error: 'not found' });
  res.json({ mailbox: publicView(r.rows[0]) });
});

mailboxesRouter.delete('/:id', async (req, res) => {
  const keep = req.query.keepData === 'true';
  if (keep) {
    await query(`DELETE FROM messages WHERE mailbox_id=$1`, [req.params.id]); // messages are mailbox-scoped; keepData retains nothing extra for now
  }
  const r = await query('DELETE FROM mailboxes WHERE id=$1', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'not found' });
  res.json({ ok: true });
});

mailboxesRouter.post('/:id/test', async (req, res) => {
  const r = await query('SELECT * FROM mailboxes WHERE id=$1', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'not found' });
  const mb = r.rows[0];
  const cfg = decryptJson<any>(mb.config_enc);
  const result = mb.type === 'gmail_api' ? await testGmailApi(cfg) : await testImap(cfg as ImapConfig);
  res.json(result);
});

mailboxesRouter.post('/:id/sync', async (req, res) => {
  const n = await syncMailbox(parseInt(req.params.id, 10));
  res.json({ synced: n });
});

/** POST /api/mailboxes/sync-all — force a sync cycle on every enabled mailbox. */
mailboxesRouter.post('/sync-all', async (_req, res) => {
  const r = await query('SELECT id, name FROM mailboxes WHERE enabled=true ORDER BY id');
  const results = await Promise.allSettled(r.rows.map((m) => syncMailbox(m.id)));
  const out = r.rows.map((m, i) => ({
    id: m.id, name: m.name,
    synced: results[i].status === 'fulfilled' ? results[i].value : -1,
  }));
  res.json({ results: out, total: out.reduce((a, x) => a + Math.max(0, x.synced || 0), 0) });
});

mailboxesRouter.post('/:id/pause', async (req, res) => {
  await query(`UPDATE mailboxes SET enabled=false, status='paused' WHERE id=$1`, [req.params.id]);
  res.json({ ok: true });
});

mailboxesRouter.post('/:id/resume', async (req, res) => {
  await query(`UPDATE mailboxes SET enabled=true, status='pending' WHERE id=$1`, [req.params.id]);
  syncMailbox(parseInt(req.params.id, 10)).catch(() => {});
  res.json({ ok: true });
});

mailboxesRouter.get('/:id/errors', async (req, res) => {
  const r = await query(
    'SELECT level, message, created_at FROM sync_log WHERE mailbox_id=$1 ORDER BY id DESC LIMIT 50',
    [req.params.id]);
  res.json({ errors: r.rows });
});

mailboxesRouter.get('/:id/folders', async (req, res) => {
  const r = await query('SELECT * FROM mailboxes WHERE id=$1', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'not found' });
  const mb = r.rows[0];
  const cfg = decryptJson<any>(mb.config_enc);
  try {
    const folders = mb.type === 'gmail_api'
      ? await listGmailLabels(cfg as GmailApiConfig)
      : await listImapFolders(cfg as ImapConfig);
    res.json({ folders });
  } catch (e: any) {
    res.status(502).json({ error: e?.message || String(e) });
  }
});

// ---- Gmail OAuth (API mode) ----
const pendingOauth = new Map<string, { clientId: string; clientSecret: string; name: string; color: string }>();

mailboxesRouter.post('/gmail/oauth/start', (req, res) => {
  const { clientId, clientSecret, name, color } = req.body || {};
  if (!clientId || !clientSecret) return res.status(400).json({ error: 'clientId + clientSecret required' });
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  pendingOauth.set(state, { clientId, clientSecret, name: name || 'Gmail', color: color || '#ea4335' });
  setTimeout(() => pendingOauth.delete(state), 15 * 60_000).unref();
  res.json({ url: gmailAuthUrl(clientId, clientSecret, state), redirectUriHint: state });
});

mailboxesRouter.get('/gmail/callback', async (req, res) => {
  const { code, state, error } = req.query as Record<string, string>;
  if (error) return res.status(400).send(`OAuth error: ${error}`);
  const pending = state ? pendingOauth.get(state) : undefined;
  if (!code || !pending) return res.status(400).send('invalid or expired OAuth state — restart the flow');
  try {
    const { refreshToken, email } = await exchangeGmailCode(pending.clientId, pending.clientSecret, code);
    if (!refreshToken) return res.status(400).send('no refresh token returned — revoke app access and retry');
    await query(
      `INSERT INTO mailboxes (name, type, email, color, config_enc)
       VALUES ($1,'gmail_api',$2,$3,$4)`,
      [pending.name, email, pending.color,
       encryptJson({ clientId: pending.clientId, clientSecret: pending.clientSecret, refreshToken, email } as GmailApiConfig)]);
    pendingOauth.delete(state!);
    res.send(`<html><body style="font-family:monospace;background:#111;color:#7ecfff;display:flex;align-items:center;justify-content:center;height:100vh">
      <div><h2>✓ ${email} connected</h2><p>You can close this tab.</p><script>setTimeout(()=>window.close(),1500)</script></div></body></html>`);
  } catch (e: any) {
    res.status(502).send(`OAuth exchange failed: ${e?.message || e}`);
  }
});
