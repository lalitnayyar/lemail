export type MailboxType = 'gmail_api' | 'gmail_imap' | 'imap';

export interface ImapConfig {
  host: string;
  port: number;
  secure: boolean;           // SSL/TLS vs STARTTLS/plain
  user: string;
  password: string;          // or app password
  tlsRejectUnauthorized?: boolean;
}

export interface GmailApiConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  email: string;
}

export type MailboxConfig = ImapConfig | GmailApiConfig;

export interface Mailbox {
  id: number;
  name: string;
  type: MailboxType;
  email: string;
  color: string;
  config_enc: string;
  enabled: boolean;
  sync_interval: number;
  status: string;
  status_detail: string;
  last_sync_at: string | null;
  checkpoint: Record<string, any>;
}

export interface NormalizedMessage {
  mailboxId: number;
  rfc822Id?: string;
  threadId?: string;
  folder: string;
  uid?: number;
  subject: string;
  senderName: string;
  senderEmail: string;
  recipients: string;
  snippet: string;
  bodyText: string;
  bodyHtml: string;
  labels: string[];
  isRead: boolean;
  isStarred: boolean;
  hasAttachment: boolean;
  receivedAt: Date;
  rawHeaders?: Record<string, any>;
}
