CREATE TABLE users (
  id            serial PRIMARY KEY,
  email         text UNIQUE NOT NULL,
  name          text DEFAULT '',
  password_hash text NOT NULL,
  is_admin      boolean DEFAULT true,
  locked        boolean DEFAULT false,
  created_at    timestamptz DEFAULT now()
);

CREATE TABLE mailboxes (
  id             serial PRIMARY KEY,
  name           text NOT NULL,
  type           text NOT NULL CHECK (type IN ('gmail_api','gmail_imap','imap')),
  email          text NOT NULL,
  color          text DEFAULT '#f5c542',
  config_enc     text NOT NULL,          -- AES-256-GCM JSON blob (creds/connection)
  enabled        boolean DEFAULT true,
  sync_interval  int DEFAULT 0,          -- 0 = use global
  status         text DEFAULT 'pending', -- pending|connected|auth-expired|error|paused
  status_detail  text DEFAULT '',
  last_sync_at   timestamptz,
  checkpoint     jsonb DEFAULT '{}',     -- historyId / lastUid / lastInternalDate
  created_at     timestamptz DEFAULT now()
);

CREATE TABLE messages (
  id              bigserial PRIMARY KEY,
  mailbox_id      int NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
  rfc822_id       text,
  thread_id       text,
  folder          text DEFAULT 'INBOX',
  uid             bigint,
  subject         text DEFAULT '',
  sender_name     text DEFAULT '',
  sender_email    text DEFAULT '',
  recipients      text DEFAULT '',
  snippet         text DEFAULT '',
  body_text       text DEFAULT '',
  body_html       text DEFAULT '',
  labels          text[] DEFAULT '{}',
  is_read         boolean DEFAULT false,
  is_starred      boolean DEFAULT false,
  has_attachment  boolean DEFAULT false,
  received_at     timestamptz NOT NULL DEFAULT now(),
  raw_headers     jsonb DEFAULT '{}',
  tsv             tsvector GENERATED ALWAYS AS (
                    to_tsvector('english',
                      coalesce(subject,'') || ' ' ||
                      coalesce(sender_name,'') || ' ' ||
                      coalesce(sender_email,'') || ' ' ||
                      coalesce(body_text,''))) STORED,
  UNIQUE (mailbox_id, folder, uid)
);
CREATE INDEX idx_messages_received ON messages (received_at DESC);
CREATE INDEX idx_messages_mailbox ON messages (mailbox_id, received_at DESC);
CREATE INDEX idx_messages_tsv ON messages USING gin(tsv);
CREATE INDEX idx_messages_labels ON messages USING gin(labels);
CREATE INDEX idx_messages_sender ON messages (sender_email);
CREATE UNIQUE INDEX idx_messages_dedup ON messages (mailbox_id, rfc822_id) WHERE rfc822_id IS NOT NULL AND rfc822_id <> '';

CREATE TABLE saved_filters (
  id         serial PRIMARY KEY,
  name       text NOT NULL,
  spec       jsonb NOT NULL,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE ai_providers (
  id          serial PRIMARY KEY,
  provider    text NOT NULL,   -- openai|anthropic|gemini|openai_compat
  label       text NOT NULL,
  base_url    text DEFAULT '',
  api_key_enc text DEFAULT '',
  model       text NOT NULL,
  temperature real DEFAULT 0.2,
  max_tokens  int DEFAULT 1024,
  timeout_ms  int DEFAULT 30000,
  retries     int DEFAULT 1,
  chain_order int NOT NULL,    -- 1 = primary, 2+ = fallbacks
  enabled     boolean DEFAULT true,
  created_at  timestamptz DEFAULT now()
);

CREATE TABLE ai_usage (
  id         bigserial PRIMARY KEY,
  provider_id int REFERENCES ai_providers(id) ON DELETE SET NULL,
  provider   text,
  model      text,
  feature    text,
  tokens_in  int DEFAULT 0,
  tokens_out int DEFAULT 0,
  latency_ms int DEFAULT 0,
  ok         boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE settings (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE sync_log (
  id         bigserial PRIMARY KEY,
  mailbox_id int REFERENCES mailboxes(id) ON DELETE CASCADE,
  level      text DEFAULT 'info',
  message    text NOT NULL,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX idx_sync_log_mailbox ON sync_log (mailbox_id, created_at DESC);

CREATE TABLE chat_sessions (
  id         serial PRIMARY KEY,
  title      text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE chat_messages (
  id          bigserial PRIMARY KEY,
  session_id  int REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role        text NOT NULL,
  content     text NOT NULL,
  citations   jsonb DEFAULT '[]',
  model       text DEFAULT '',
  created_at  timestamptz DEFAULT now()
);
