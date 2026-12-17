import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { config } from '../config';
import { decryptJson } from '../crypto';
import { query } from '../db';
import { ImapConfig, Mailbox } from '../types';
import { addrName, insertMessage, logSync, setMailboxStatus } from './normalize';

const PAGE = 50;

function makeClient(cfg: ImapConfig): ImapFlow {
  return new ImapFlow({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.password },
    tls: { rejectUnauthorized: cfg.tlsRejectUnauthorized !== false },
    logger: false as any,
    socketTimeout: 60_000,
  } as any);
}

export async function testImap(cfg: ImapConfig): Promise<{ ok: boolean; error?: string; email?: string }> {
  const client = makeClient(cfg);
  try {
    await client.connect();
    await client.logout();
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  } finally {
    try { await client.close(); } catch { /* noop */ }
  }
}

/** Incremental sync: fetch messages with UID > checkpoint.lastUid across watched folders. */
export async function syncImapMailbox(mb: Mailbox): Promise<number> {
  const cfg = decryptJson<ImapConfig>(mb.config_enc);
  const client = makeClient(cfg);
  let inserted = 0;
  const folders: string[] = mb.checkpoint.folders?.length ? mb.checkpoint.folders : ['INBOX'];
  const lookback = new Date(Date.now() - config.syncLookbackDays * 86400e3);

  try {
    await client.connect();
    let maxUid = mb.checkpoint.lastUid || 0;

    for (const folder of folders) {
      const lock = await client.getMailboxLock(folder);
      try {
        const box = client.mailbox;
        if (!box || !box.exists) continue;

        // First sync: seed from recent window only.
        let uidSet: number[] = [];
        if (!maxUid) {
          const since = await client.search({ since: lookback }, { uid: true });
          uidSet = (Array.isArray(since) ? since : []).slice(-500);
        } else {
          const range = `${maxUid + 1}:*`;
          const found = await client.search({ uid: range }, { uid: true });
          uidSet = Array.isArray(found) ? found : [];
          // search may return the last message again when range exceeds max
          uidSet = uidSet.filter((u) => u > maxUid);
        }

        for (const chunk of chunks(uidSet, PAGE)) {
          for await (const msg of client.fetch(chunk.join(','), {
            uid: true, envelope: true, flags: true, internalDate: true, source: true,
          }, { uid: true })) {
            if (!msg.uid || msg.uid <= maxUid || !msg.source) continue;
            const parsed = await simpleParser(msg.source as Buffer);
            const from = addrName(parsed.from?.value?.[0]);
            const to = (parsed.to as any)?.value?.map((a: any) => a.address).join(', ') || '';
            const flags = [...(msg.flags || [])];
            await insertMessage({
              mailboxId: mb.id,
              rfc822Id: parsed.messageId || msg.envelope?.messageId || '',
              threadId: parsed.references?.[0] || '',
              folder,
              uid: msg.uid,
              subject: parsed.subject || msg.envelope?.subject || '',
              senderName: from.name,
              senderEmail: from.email,
              recipients: to,
              snippet: (parsed.text || '').replace(/\s+/g, ' ').slice(0, 300),
              bodyText: parsed.text || '',
              bodyHtml: typeof parsed.html === 'string' ? parsed.html : '',
              labels: [folder],
              isRead: flags.includes('\\Seen'),
              isStarred: flags.includes('\\Flagged'),
              hasAttachment: (parsed.attachments?.length || 0) > 0,
              receivedAt: parsed.date ? new Date(parsed.date) : (msg.internalDate ? new Date(msg.internalDate) : new Date()),
            }) && inserted++;
            maxUid = Math.max(maxUid, msg.uid);
          }
        }
      } finally {
        lock.release();
      }
    }

    await query('UPDATE mailboxes SET checkpoint = checkpoint || $2::jsonb WHERE id=$1', [
      mb.id, JSON.stringify({ lastUid: maxUid }),
    ]);
    await setMailboxStatus(mb.id, 'connected');
    if (inserted) await logSync(mb.id, 'info', `synced ${inserted} new message(s)`);
    return inserted;
  } catch (e: any) {
    const msg = e?.message || String(e);
    const isAuth = /auth|credential|login/i.test(msg);
    await setMailboxStatus(mb.id, isAuth ? 'auth-expired' : 'error', msg);
    await logSync(mb.id, 'error', msg);
    throw e;
  } finally {
    try { await client.logout(); } catch { /* noop */ }
    try { await client.close(); } catch { /* noop */ }
  }
}

function* chunks<T>(arr: T[], n: number): Generator<T[]> {
  for (let i = 0; i < arr.length; i += n) yield arr.slice(i, i + n);
}

/** List selectable folders for the UI (settings → mailbox folders). */
export async function listImapFolders(cfg: ImapConfig): Promise<string[]> {
  const client = makeClient(cfg);
  try {
    await client.connect();
    const tree = await client.list();
    return tree.map((f: any) => f.path);
  } finally {
    try { await client.logout(); } catch { /* noop */ }
  }
}
