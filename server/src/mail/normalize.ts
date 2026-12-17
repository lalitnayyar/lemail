import { query } from '../db';
import { NormalizedMessage } from '../types';

export async function insertMessage(m: NormalizedMessage): Promise<boolean> {
  const r = await query(
    `INSERT INTO messages
      (mailbox_id, rfc822_id, thread_id, folder, uid, subject, sender_name, sender_email,
       recipients, snippet, body_text, body_html, labels, is_read, is_starred,
       has_attachment, received_at, raw_headers)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [
      m.mailboxId, m.rfc822Id || null, m.threadId || null, m.folder, m.uid ?? null,
      m.subject || '', m.senderName || '', m.senderEmail || '', m.recipients || '',
      (m.snippet || '').slice(0, 300), m.bodyText || '', m.bodyHtml || '',
      m.labels || [], m.isRead, m.isStarred, m.hasAttachment, m.receivedAt,
      JSON.stringify(m.rawHeaders || {}),
    ]
  );
  return (r.rowCount ?? 0) > 0;
}

export async function logSync(mailboxId: number, level: string, message: string): Promise<void> {
  await query('INSERT INTO sync_log (mailbox_id, level, message) VALUES ($1,$2,$3)', [
    mailboxId, level, message.slice(0, 2000),
  ]);
}

export async function setMailboxStatus(id: number, status: string, detail = ''): Promise<void> {
  await query('UPDATE mailboxes SET status=$2, status_detail=$3, last_sync_at=CASE WHEN $2=$4 THEN now() ELSE last_sync_at END WHERE id=$1',
    [id, status, detail.slice(0, 500), 'connected']);
}

export function addrName(addr?: { name?: string; address?: string } | null) {
  return { name: addr?.name || '', email: (addr?.address || '').toLowerCase() };
}
