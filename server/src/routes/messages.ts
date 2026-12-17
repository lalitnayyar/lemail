import { Router } from 'express';
import { requireAuth } from '../auth';
import { query } from '../db';

export const messagesRouter = Router();
messagesRouter.use(requireAuth);

const rowView = (r: any) => ({
  id: r.id, mailboxId: r.mailbox_id, mailboxName: r.mailbox_name, mailboxColor: r.mailbox_color,
  subject: r.subject, senderName: r.sender_name, senderEmail: r.sender_email,
  snippet: r.snippet, labels: r.labels, isRead: r.is_read, isStarred: r.is_starred,
  hasAttachment: r.has_attachment, receivedAt: r.received_at, folder: r.folder,
});

/**
 * GET /api/messages — unified inbox with combinable filters.
 * Query: mailboxIds=1,2 | senders=a@b,c@d | labels=X,Y | unread=1 | starred=1
 *        hasAttachment=1 | from=ISO | to=ISO | q=text | folder=INBOX
 *        limit, offset, countOnly
 *        sort=time|sender|subject|mailbox|snippet (default time) + dir=asc|desc (default desc)
 */
messagesRouter.get('/', async (req, res) => {
  const p = req.query as Record<string, string>;
  const where: string[] = [];
  const vals: any[] = [];
  const add = (cond: string, v?: any) => { if (v !== undefined) vals.push(v); where.push(cond.replace('?', `$${vals.length}`)); };

  if (p.mailboxIds) add(`m.mailbox_id = ANY(?)`, p.mailboxIds.split(',').map(Number).filter(Boolean));
  if (p.senders) add(`m.sender_email = ANY(?)`, p.senders.split(',').map((s) => s.trim().toLowerCase()));
  if (p.labels) add(`m.labels && ?`, p.labels.split(','));
  if (p.folder) add(`m.folder = ?`, p.folder);
  if (p.unread === '1') where.push('m.is_read = false');
  if (p.starred === '1') where.push('m.is_starred = true');
  if (p.hasAttachment === '1') where.push('m.has_attachment = true');
  if (p.from) add(`m.received_at >= ?`, p.from);
  if (p.to) add(`m.received_at <= ?`, p.to);
  if (p.q) {
    vals.push(p.q);
    where.push(`(m.tsv @@ websearch_to_tsquery('english', $${vals.length})
      OR m.subject ILIKE '%' || $${vals.length} || '%'
      OR m.sender_email ILIKE '%' || $${vals.length} || '%')`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = Math.min(parseInt(p.limit || '100', 10) || 100, 500);
  const offset = parseInt(p.offset || '0', 10) || 0;

  const cnt = await query(
    `SELECT count(*)::int AS n FROM messages m ${whereSql}`, vals);

  if (p.countOnly === '1') return res.json({ total: cnt.rows[0].n });

  const SORTS: Record<string, string> = {
    time: 'm.received_at',
    sender: `lower(coalesce(nullif(m.sender_name,''), m.sender_email))`,
    subject: `lower(coalesce(m.subject,''))`,
    mailbox: 'lower(mb.name)',
    snippet: `lower(coalesce(m.snippet,''))`,
  };
  const sortCol = SORTS[p.sort] || 'm.received_at';
  const dir = p.dir === 'asc' ? 'ASC' : 'DESC';

  vals.push(limit, offset);
  const r = await query(
    `SELECT m.id, m.mailbox_id, mb.name AS mailbox_name, mb.color AS mailbox_color,
            m.subject, m.sender_name, m.sender_email, m.snippet, m.labels,
            m.is_read, m.is_starred, m.has_attachment, m.received_at, m.folder
     FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
     ${whereSql}
     ORDER BY ${sortCol} ${dir} NULLS LAST, m.received_at DESC
     LIMIT $${vals.length - 1} OFFSET $${vals.length}`, vals);

  res.json({ total: cnt.rows[0].n, messages: r.rows.map(rowView) });
});

messagesRouter.get('/facets', async (_req, res) => {
  const [senders, labels, mailboxes] = await Promise.all([
    query(`SELECT sender_email, count(*)::int AS n FROM messages
           WHERE sender_email<>'' GROUP BY sender_email ORDER BY n DESC LIMIT 50`),
    query(`SELECT unnest(labels) AS label, count(*)::int AS n FROM messages
           GROUP BY label ORDER BY n DESC LIMIT 50`),
    query(`SELECT m.id, m.name, m.color, m.status,
             (SELECT count(*)::int FROM messages WHERE mailbox_id=m.id AND NOT is_read) AS unread
           FROM mailboxes m ORDER BY m.id`),
  ]);
  res.json({ senders: senders.rows, labels: labels.rows, mailboxes: mailboxes.rows });
});

messagesRouter.get('/:id', async (req, res) => {
  const r = await query(
    `SELECT m.*, mb.name AS mailbox_name, mb.color AS mailbox_color
     FROM messages m JOIN mailboxes mb ON mb.id=m.mailbox_id WHERE m.id=$1`, [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'not found' });
  const row = r.rows[0];
  res.json({
    message: {
      ...rowView(row), recipients: row.recipients, bodyText: row.body_text,
      bodyHtml: row.body_html, threadId: row.thread_id, rfc822Id: row.rfc822_id,
    },
  });
});

messagesRouter.post('/:id/read', async (req, res) => {
  await query('UPDATE messages SET is_read=$2 WHERE id=$1', [req.params.id, req.body?.isRead !== false]);
  res.json({ ok: true });
});

/** POST /api/messages/read-bulk { ids?: number[], senders?: string[], isRead?: boolean } */
messagesRouter.post('/read-bulk', async (req, res) => {
  const isRead = req.body?.isRead !== false;
  const ids = (req.body?.ids || []).map(Number).filter(Boolean).slice(0, 1000);
  const senders = (req.body?.senders || []).map((s: any) => String(s).trim().toLowerCase()).filter(Boolean).slice(0, 200);
  if (!ids.length && !senders.length) return res.status(400).json({ error: 'ids or senders required' });
  let updated = 0;
  if (ids.length) {
    const r = await query('UPDATE messages SET is_read=$2 WHERE id = ANY($1)', [ids, isRead]);
    updated += r.rowCount || 0;
  }
  if (senders.length) {
    const r = await query('UPDATE messages SET is_read=$2 WHERE lower(sender_email) = ANY($1)', [senders, isRead]);
    updated += r.rowCount || 0;
  }
  res.json({ ok: true, updated });
});

export const filtersRouter = Router();
filtersRouter.use(requireAuth);

filtersRouter.get('/', async (_req, res) => {
  const r = await query('SELECT id, name, spec FROM saved_filters ORDER BY id');
  res.json({ filters: r.rows });
});

filtersRouter.post('/', async (req, res) => {
  const { name, spec } = req.body || {};
  if (!name || !spec) return res.status(400).json({ error: 'name + spec required' });
  const r = await query('INSERT INTO saved_filters (name, spec) VALUES ($1,$2) RETURNING *', [name, spec]);
  res.json({ filter: r.rows[0] });
});

filtersRouter.delete('/:id', async (req, res) => {
  await query('DELETE FROM saved_filters WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});
