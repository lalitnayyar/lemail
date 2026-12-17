export interface Mailbox {
  id: number; name: string; type: 'gmail_api' | 'gmail_imap' | 'imap';
  email: string; color: string; enabled: boolean; syncInterval: number;
  status: string; statusDetail: string; lastSyncAt: string | null;
  total?: number; unread?: number;
}

export interface MessageRow {
  id: number; mailboxId: number; mailboxName: string; mailboxColor: string;
  subject: string; senderName: string; senderEmail: string; snippet: string;
  labels: string[]; isRead: boolean; isStarred: boolean; hasAttachment: boolean;
  receivedAt: string; folder: string;
}

export interface MessageDetail extends MessageRow {
  recipients: string; bodyText: string; bodyHtml: string; threadId: string; rfc822Id: string;
}

export interface FilterSpec {
  mailboxIds?: number[]; senders?: string[]; labels?: string[];
  unread?: boolean; starred?: boolean; hasAttachment?: boolean;
  from?: string; to?: string; q?: string;
}

export interface AiProvider {
  id: number; provider: string; label: string; baseUrl: string; hasKey: boolean;
  model: string; temperature: number; maxTokens: number; timeoutMs: number;
  retries: number; chainOrder: number; enabled: boolean;
}
