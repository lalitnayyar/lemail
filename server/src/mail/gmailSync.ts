import { google, gmail_v1 } from 'googleapis';
import { config } from '../config';
import { decryptJson } from '../crypto';
import { query } from '../db';
import { GmailApiConfig, Mailbox } from '../types';
import { insertMessage, logSync, setMailboxStatus } from './normalize';

function oauthClient(cfg: GmailApiConfig) {
  const o = new google.auth.OAuth2(cfg.clientId, cfg.clientSecret, redirectUri());
  o.setCredentials({ refresh_token: cfg.refreshToken });
  return o;
}

export function redirectUri(): string {
  const base = config.appOrigin || `http://localhost:${config.port}`;
  return `${base.replace(/\/$/, '')}/api/mailboxes/gmail/callback`;
}

export function gmailAuthUrl(clientId: string, clientSecret: string, state: string): string {
  const o = new google.auth.OAuth2(clientId, clientSecret, redirectUri());
  return o.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/userinfo.email'],
    state,
  });
}

export async function exchangeGmailCode(clientId: string, clientSecret: string, code: string) {
  const o = new google.auth.OAuth2(clientId, clientSecret, redirectUri());
  const { tokens } = await o.getToken(code);
  o.setCredentials(tokens);
  const oauth2 = google.oauth2({ version: 'v2', auth: o });
  const info = await oauth2.userinfo.get();
  return { refreshToken: tokens.refresh_token || '', email: info.data.email || '' };
}

export async function testGmailApi(cfg: GmailApiConfig): Promise<{ ok: boolean; error?: string }> {
  try {
    const gmail = google.gmail({ version: 'v1', auth: oauthClient(cfg) });
    await gmail.users.getProfile({ userId: 'me' });
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}

function header(msg: gmail_v1.Schema$Message, name: string): string {
  return msg.payload?.headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';
}

function bodies(part: gmail_v1.Schema$MessagePart | undefined, out: { text: string; html: string }) {
  if (!part) return;
  const mime = part.mimeType || '';
  const data = part.body?.data;
  if (data && (mime === 'text/plain' || mime === 'text/html')) {
    const decoded = Buffer.from(data, 'base64url').toString('utf8');
    if (mime === 'text/plain') out.text += decoded;
    else out.html += decoded;
  }
  for (const p of part.parts || []) bodies(p, out);
}

function hasAttachment(part: gmail_v1.Schema$MessagePart | undefined): boolean {
  if (!part) return false;
  if (part.filename && part.body?.attachmentId) return true;
  return (part.parts || []).some(hasAttachment);
}

export async function syncGmailApiMailbox(mb: Mailbox): Promise<number> {
  const cfg = decryptJson<GmailApiConfig>(mb.config_enc);
  const gmail = google.gmail({ version: 'v1', auth: oauthClient(cfg) });
  let inserted = 0;

  try {
    const cp = mb.checkpoint || {};
    const afterEpoch = cp.lastInternalDate
      ? Math.floor(new Date(cp.lastInternalDate).getTime() / 1000) + 1
      : Math.floor((Date.now() - config.syncLookbackDays * 86400e3) / 1000);

    let pageToken: string | undefined;
    let maxInternal = cp.lastInternalDate || new Date(0).toISOString();
    const ids: string[] = [];

    do {
      const list = await gmail.users.messages.list({
        userId: 'me',
        q: `after:${afterEpoch}`,
        maxResults: 500,
        pageToken,
      });
      ids.push(...(list.data.messages || []).map((m) => m.id!).filter(Boolean));
      pageToken = list.data.nextPageToken || undefined;
      if (ids.length >= 1000) break;
    } while (pageToken);

    for (const id of ids) {
      const res = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
      const msg = res.data;
      const out = { text: '', html: '' };
      bodies(msg.payload, out);
      const internal = new Date(parseInt(msg.internalDate || '0', 10) || Date.now());
      const labels = (msg.labelIds || []).map((l) => l.replace(/^CATEGORY_/, ''));
      const fromRaw = header(msg, 'from');
      const m = fromRaw.match(/^(?:"?([^"<]*)"?\s*)?<?([^<>\s]+@[^<>\s]+)>?/);
      const ok = await insertMessage({
        mailboxId: mb.id,
        rfc822Id: header(msg, 'message-id'),
        threadId: msg.threadId || '',
        folder: 'INBOX',
        uid: undefined,
        subject: header(msg, 'subject'),
        senderName: (m?.[1] || '').trim(),
        senderEmail: (m?.[2] || '').toLowerCase(),
        recipients: header(msg, 'to'),
        snippet: msg.snippet || '',
        bodyText: out.text,
        bodyHtml: out.html,
        labels,
        isRead: !labels.includes('UNREAD'),
        isStarred: labels.includes('STARRED'),
        hasAttachment: hasAttachment(msg.payload),
        receivedAt: internal,
      });
      if (ok) inserted++;
      if (internal.toISOString() > maxInternal) maxInternal = internal.toISOString();
    }

    await query('UPDATE mailboxes SET checkpoint = checkpoint || $2::jsonb WHERE id=$1', [
      mb.id, JSON.stringify({ lastInternalDate: maxInternal }),
    ]);
    await setMailboxStatus(mb.id, 'connected');
    if (inserted) await logSync(mb.id, 'info', `synced ${inserted} new message(s)`);
    return inserted;
  } catch (e: any) {
    const msg = e?.message || String(e);
    const isAuth = /auth|credential|token|401|403/i.test(msg);
    await setMailboxStatus(mb.id, isAuth ? 'auth-expired' : 'error', msg);
    await logSync(mb.id, 'error', msg);
    throw e;
  }
}

export async function listGmailLabels(cfg: GmailApiConfig): Promise<string[]> {
  const gmail = google.gmail({ version: 'v1', auth: oauthClient(cfg) });
  const r = await gmail.users.labels.list({ userId: 'me' });
  return (r.data.labels || []).map((l) => l.id!).filter(Boolean);
}
