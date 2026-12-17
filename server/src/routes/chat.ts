import { Router } from 'express';
import { requireAuth } from '../auth';
import { runChain } from '../ai/chain';
import { query } from '../db';

export const chatRouter = Router();
chatRouter.use(requireAuth);

/** Retrieve candidate messages via FTS + recency, return rows + a tsquery-friendly context. */
async function retrieve(q: string, mailboxIds?: number[]): Promise<any[]> {
  const vals: any[] = [q];
  let sql = `
    SELECT m.id, m.subject, m.sender_name, m.sender_email, m.snippet, m.received_at,
           m.is_read, mb.name AS mailbox_name, mb.color AS mailbox_color,
           ts_rank(m.tsv, websearch_to_tsquery('english', $1)) AS rank
    FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
    WHERE (m.tsv @@ websearch_to_tsquery('english', $1)
       OR m.subject ILIKE '%' || $1 || '%' OR m.sender_email ILIKE '%' || $1 || '%'
       OR m.body_text ILIKE '%' || $1 || '%')`;
  if (mailboxIds?.length) {
    vals.push(mailboxIds);
    sql += ` AND m.mailbox_id = ANY($${vals.length})`;
  }
  sql += ' ORDER BY rank DESC, m.received_at DESC LIMIT 12';
  const r = await query(sql, vals);
  return r.rows;
}

chatRouter.get('/sessions', async (_req, res) => {
  const r = await query('SELECT id, title, created_at FROM chat_sessions ORDER BY id DESC LIMIT 20');
  res.json({ sessions: r.rows });
});

chatRouter.get('/sessions/:id/messages', async (req, res) => {
  const r = await query(
    'SELECT role, content, citations, model, created_at FROM chat_messages WHERE session_id=$1 ORDER BY id',
    [req.params.id]);
  res.json({ messages: r.rows });
});

chatRouter.post('/', async (req, res) => {
  const { message, sessionId, mailboxIds } = req.body || {};
  if (!message) return res.status(400).json({ error: 'message required' });

  let sid = sessionId;
  if (!sid) {
    const s = await query('INSERT INTO chat_sessions (title) VALUES ($1) RETURNING id', [message.slice(0, 60)]);
    sid = s.rows[0].id;
  }
  await query('INSERT INTO chat_messages (session_id, role, content) VALUES ($1,$2,$3)', [sid, 'user', message]);

  const candidates = await retrieve(message, mailboxIds?.length ? mailboxIds : undefined);

  let answer = '';
  let model = '';
  try {
    const ctx = candidates.map((c: any, i: number) =>
      `[${i + 1}] "${c.subject}" — ${c.sender_name} <${c.sender_email}> (${c.mailbox_name}, ${c.received_at})\n${c.snippet}`
    ).join('\n\n');
    const result = await runChain([
      { role: 'system', content:
        'You are the Lemail assistant. Answer using the provided email excerpts. ' +
        'When you reference an email, cite it inline as [N] matching the excerpt number. ' +
        'If nothing is relevant, say so plainly. Be concise.' },
      { role: 'user', content: `Question: ${message}\n\nRelevant emails:\n${ctx || '(none found)'}` },
    ], 'chat');
    if (!result) {
      answer = candidates.length
        ? 'AI is disabled — here are the matching emails:'
        : 'AI is disabled and no matching emails were found.';
    } else {
      answer = result.text;
      model = `${result.provider}/${result.model}`;
    }
  } catch (e: any) {
    answer = `AI error: ${e?.message || e}. ${candidates.length ? 'Matching emails are listed below.' : ''}`;
  }

  const citations = candidates.map((c: any, i: number) => ({
    n: i + 1, id: c.id, subject: c.subject, senderName: c.sender_name,
    senderEmail: c.sender_email, mailboxName: c.mailbox_name,
    mailboxColor: c.mailbox_color, receivedAt: c.received_at,
  }));

  await query(
    'INSERT INTO chat_messages (session_id, role, content, citations, model) VALUES ($1,$2,$3,$4,$5)',
    [sid, 'assistant', answer, JSON.stringify(citations), model]);

  res.json({ sessionId: sid, answer, citations, model });
});
