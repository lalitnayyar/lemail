import { Router } from 'express';
import { requireAuth } from '../auth';
import { runChain } from '../ai/chain';
import { callProvider } from '../ai/providers';
import { decryptJson, encryptJson } from '../crypto';
import { query } from '../db';

export const aiRouter = Router();
aiRouter.use(requireAuth);

const pub = (r: any) => ({
  id: r.id, provider: r.provider, label: r.label, baseUrl: r.base_url,
  hasKey: !!r.api_key_enc, model: r.model, temperature: r.temperature,
  maxTokens: r.max_tokens, timeoutMs: r.timeout_ms, retries: r.retries,
  chainOrder: r.chain_order, enabled: r.enabled,
});

aiRouter.get('/providers', async (_req, res) => {
  const r = await query('SELECT * FROM ai_providers ORDER BY chain_order');
  res.json({ providers: r.rows.map(pub) });
});

aiRouter.post('/providers', async (req, res) => {
  const { provider, label, baseUrl, apiKey, model, temperature, maxTokens, timeoutMs, retries, chainOrder } = req.body || {};
  if (!provider || !model) return res.status(400).json({ error: 'provider + model required' });
  if (!['openai', 'anthropic', 'gemini', 'openai_compat'].includes(provider)) {
    return res.status(400).json({ error: 'invalid provider' });
  }
  const order = chainOrder ?? ((await query('SELECT coalesce(max(chain_order),0)+1 AS n FROM ai_providers')).rows[0].n);
  const r = await query(
    `INSERT INTO ai_providers (provider, label, base_url, api_key_enc, model, temperature, max_tokens, timeout_ms, retries, chain_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [provider, label || provider, baseUrl || '', apiKey ? encryptJson(apiKey) : '',
     model, temperature ?? 0.2, maxTokens ?? 1024, timeoutMs ?? 30000, retries ?? 1, order]);
  res.json({ provider: pub(r.rows[0]) });
});

aiRouter.put('/providers/:id', async (req, res) => {
  const b = req.body || {};
  const sets: string[] = [];
  const vals: any[] = [req.params.id];
  const push = (col: string, v: any) => { vals.push(v); sets.push(`${col}=$${vals.length}`); };
  const map: Record<string, string> = {
    label: 'label', baseUrl: 'base_url', model: 'model', temperature: 'temperature',
    maxTokens: 'max_tokens', timeoutMs: 'timeout_ms', retries: 'retries',
    chainOrder: 'chain_order', enabled: 'enabled',
  };
  for (const [k, col] of Object.entries(map)) if (b[k] !== undefined) push(col, b[k]);
  if (b.apiKey !== undefined) push('api_key_enc', b.apiKey ? encryptJson(b.apiKey) : '');
  if (!sets.length) return res.status(400).json({ error: 'nothing to update' });
  const r = await query(`UPDATE ai_providers SET ${sets.join(', ')} WHERE id=$1 RETURNING *`, vals);
  if (!r.rowCount) return res.status(404).json({ error: 'not found' });
  res.json({ provider: pub(r.rows[0]) });
});

aiRouter.delete('/providers/:id', async (req, res) => {
  await query('DELETE FROM ai_providers WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

aiRouter.post('/providers/:id/test', async (req, res) => {
  const r = await query('SELECT * FROM ai_providers WHERE id=$1', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'not found' });
  const p = r.rows[0];
  const apiKey = p.api_key_enc ? decryptJson<string>(p.api_key_enc) : (req.body?.apiKey || '');
  try {
    const result = await callProvider(p, apiKey, [{ role: 'user', content: 'Reply with exactly: OK' }]);
    res.json({ ok: true, latencyMs: result.latencyMs, reply: result.text.slice(0, 100) });
  } catch (e: any) {
    res.json({ ok: false, error: e?.message || String(e) });
  }
});

aiRouter.post('/enabled', async (req, res) => {
  await query(`INSERT INTO settings (key, value) VALUES ('ai_enabled', $1)
               ON CONFLICT (key) DO UPDATE SET value=$1`, [JSON.stringify(!!req.body?.enabled)]);
  res.json({ ok: true });
});

aiRouter.get('/enabled', async (_req, res) => {
  const r = await query(`SELECT value FROM settings WHERE key='ai_enabled'`);
  res.json({ enabled: r.rowCount ? !!r.rows[0].value : true });
});

aiRouter.get('/usage', async (_req, res) => {
  const r = await query(`
    SELECT provider, model, count(*)::int AS calls,
           sum(tokens_in)::int AS tokens_in, sum(tokens_out)::int AS tokens_out,
           avg(latency_ms)::int AS avg_latency_ms,
           sum(CASE WHEN ok THEN 0 ELSE 1 END)::int AS failures
    FROM ai_usage GROUP BY provider, model ORDER BY provider`);
  res.json({ usage: r.rows });
});

aiRouter.post('/summarize', async (req, res) => {
  const { messageId } = req.body || {};
  if (!messageId) return res.status(400).json({ error: 'messageId required' });
  const r = await query('SELECT subject, sender_name, sender_email, body_text FROM messages WHERE id=$1', [messageId]);
  if (!r.rowCount) return res.status(404).json({ error: 'not found' });
  const m = r.rows[0];
  const res2 = await runChain([
    { role: 'system', content: 'Summarize this email in 2-3 concise bullet points. Be brief.' },
    { role: 'user', content: `Subject: ${m.subject}\nFrom: ${m.sender_name} <${m.sender_email}>\n\n${(m.body_text || '').slice(0, 8000)}` },
  ], 'summarize');
  if (!res2) return res.status(503).json({ error: 'AI disabled or no providers configured' });
  res.json({ summary: res2.text, model: res2.model, provider: res2.provider });
});

/** POST /api/ai/briefing — executive summary over ALL unread mail (chunked when large). */
aiRouter.post('/briefing', async (_req, res) => {
  const MAX_LLM_ROWS = 600;
  const CHUNK = 150;

  const totalUnread = (await query('SELECT count(*)::int AS n FROM messages WHERE NOT is_read')).rows[0].n;
  const r = await query(
    `SELECT m.subject, m.sender_name, m.sender_email, m.snippet,
            m.received_at, mb.name AS mailbox_name
     FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
     WHERE m.is_read = false
     ORDER BY m.received_at DESC
     LIMIT $1`, [MAX_LLM_ROWS]);
  let rows = r.rows;
  // board nearly read? top up with recent read mail so the briefing isn't empty
  if (rows.length < 10) {
    const extra = await query(
      `SELECT m.subject, m.sender_name, m.sender_email, m.snippet,
              m.received_at, mb.name AS mailbox_name
       FROM messages m JOIN mailboxes mb ON mb.id = m.mailbox_id
       WHERE m.is_read = true ORDER BY m.received_at DESC LIMIT $1`, [10 - rows.length]);
    rows = rows.concat(extra.rows);
  }
  if (!rows.length) return res.json({ summary: 'NO DEPARTURES — the board is empty.', actions: [] });

  const mailboxes = [...new Set(rows.map((m) => m.mailbox_name))];
  const line = (m: any, i: number) =>
    `${i + 1}. ${m.mailbox_name} | ${m.sender_name || ''} <${m.sender_email}> | ${m.subject || '(no subject)'} | ${(m.snippet || '').slice(0, 100)}`;
  const lines = rows.map(line);
  const contextNote = totalUnread > rows.length
    ? `${rows.length} most recent of ${totalUnread} unread messages across ${mailboxes.length} mailbox(es) (${mailboxes.join(', ')})`
    : `${rows.length} messages (${totalUnread} unread total) across ${mailboxes.length} mailbox(es) (${mailboxes.join(', ')})`;

  const finalPrompt = (context: string) => [
    { role: 'system' as const, content:
      'You are the operations controller of an airport-style email departure board. ' +
      'Write an executive briefing of this inbox in markdown:\n' +
      '## HEADLINE — one line capturing the state of the inbox\n' +
      '## KEY THEMES — cluster the mail into 2-5 themes with counts\n' +
      '## ACTION REQUIRED — anything looking urgent/important (bills, security alerts, replies owed)\n' +
      '## PER-MAILBOX — one short line per mailbox\n' +
      'Use short bullet points, stay under 300 words, no fluff.\n\n' +
      'After the briefing, append ONE fenced ```json block suggesting bulk clean-up actions — ' +
      'groups of low-value senders (promotions, newsletters, automated alerts, marketing) the user ' +
      'may want to mark as read in one click. Use exact sender email addresses seen in the input:\n' +
      '```json\n{"actions":[{"label":"Promotions & marketing","senders":["a@b.com","c@d.com"]}]}\n```\n' +
      'Group sensibly (e.g. Promotions, Newsletters, Automated alerts). Omit the block if nothing qualifies.' },
    { role: 'user' as const, content: `${contextNote}:\n\n${context}` },
  ];

  // map-reduce: chunk large unread sets, summarize each, then synthesize
  let res2;
  if (lines.length <= CHUNK) {
    res2 = await runChain(finalPrompt(lines.join('\n')), 'briefing');
  } else {
    const partials: string[] = [];
    for (let c = 0; c < lines.length; c += CHUNK) {
      const part = await runChain([
        { role: 'system', content:
          'Summarize this batch of unread emails into compact bullets: themes w/ counts, ' +
          'notable senders (include their email addresses), and anything urgent. Under 150 words.' },
        { role: 'user', content: lines.slice(c, c + CHUNK).join('\n') },
      ], 'briefing-part');
      if (part) partials.push(part.text);
    }
    res2 = await runChain(finalPrompt(`Combined batch summaries:\n${partials.join('\n---\n')}`), 'briefing');
  }
  if (!res2) return res.status(503).json({ error: 'AI disabled or no providers configured' });

  // extract the fenced JSON action block (if any) out of the displayed summary
  let actions: { label: string; senders: string[]; count?: number }[] = [];
  let summary = res2.text;
  const m = summary.match(/```(?:json)?\s*(\{[\s\S]*?"actions"[\s\S]*?\})\s*```/);
  if (m) {
    try {
      const parsed = JSON.parse(m[1]);
      if (Array.isArray(parsed.actions)) {
        const valid = new Set(rows.map((x) => (x.sender_email || '').toLowerCase()));
        actions = parsed.actions
          .filter((a: any) => a?.label && Array.isArray(a.senders))
          .map((a: any) => ({
            label: String(a.label),
            senders: a.senders.map((s: any) => String(s).toLowerCase()).filter((s: string) => valid.has(s)),
          }))
          .filter((a: any) => a.senders.length)
          .slice(0, 5)
          .map((a: { label: string; senders: string[] }) => ({ ...a, count: rows.filter((x) => a.senders.includes((x.sender_email || '').toLowerCase())).length }));
      }
      summary = summary.replace(m[0], '').trim();
    } catch { /* keep summary as-is */ }
  }
  // fallback: no AI actions → suggest top noisy senders
  if (!actions.length) {
    const bySender = new Map<string, number>();
    rows.forEach((x) => { const e = (x.sender_email || '').toLowerCase(); if (e) bySender.set(e, (bySender.get(e) || 0) + 1); });
    const top = [...bySender.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 3);
    actions = top.map(([email, n]) => ({ label: `All from ${email}`, senders: [email], count: n }));
  }

  res.json({
    summary, actions, model: res2.model, provider: res2.provider,
    stats: { scanned: rows.length, unread: totalUnread, mailboxes: mailboxes.length },
  });
});
