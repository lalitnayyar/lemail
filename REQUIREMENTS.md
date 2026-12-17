# Lemail — Requirements Document (v1.0)

## 1. Vision
A unified email portal that aggregates multiple Gmail + generic IMAP mailboxes into a
single real-time dashboard styled like an **airport departure/arrival board**
(split-flap aesthetic), with rich filtering, multi-mailbox management, multi-LLM AI
integration, and a floating chat assistant for natural-language email search.

## Locked Decisions
| Decision | Choice |
|---|---|
| Stack | React + Node/Express (TypeScript) |
| Gmail access | Both modes: OAuth 2.0 + Gmail API **or** IMAP (per-account choice) |
| Non-Gmail access | IMAP only (imapflow) |
| Phase 1 mail actions | Read-only (no send/reply) |
| Deployment | Hostinger VPS, Docker-first, `manage.sh` admin CLI |
| Reverse proxy | Traefik (existing shared instance on VPS, label-based routing + Let's Encrypt) |
| LLM config | Multiple providers, primary + fallback chain |

---

## 2. Mailbox Connectivity
1. **Gmail accounts — two connection modes** (chosen per account at add-time;
   both end up in the same unified schema):
   a. **OAuth 2.0 + Gmail API** (`users.messages`, `users.history`,
      `users.labels`). Requires a Google Cloud project + OAuth consent screen —
      the app ships a **guided live setup wizard** (step-by-step with links,
      screenshots, copy-paste fields) in the settings UI and via
      `manage.sh mail add gmail`.
   b. **Gmail via IMAP** — `imapflow`, host `imap.gmail.com:993`, username +
      Google **app password** (requires 2FA enabled). Guided wizard explains
      app-password generation.
2. **Non-Gmail accounts — IMAP only** via `imapflow`: user provides host, port,
   SSL/TLS/STARTTLS mode, username, password/app-password (e.g., Outlook, Yahoo,
   Fastmail, self-hosted). Provider presets for common hosts (auto-fill
   host/port/security).
3. Support **N mailboxes** (no hard limit; tested to ~10).
4. Per-mailbox config: display name, avatar/color tag, sync interval override,
   enabled/disabled toggle.
5. Credential storage: encrypted at rest (AES-256-GCM, key from env/secret file),
   never logged, never sent to LLM providers.
6. Connection health per mailbox: `connected` / `auth-expired` / `error` — shown in
   settings and as a board status ("DELAYED"-style theming on the dashboard).
7. Sync strategy:
   - Gmail (API mode): incremental via `history.list` (historyId checkpoint),
     fallback to full sync when history expires (404).
   - Gmail (IMAP mode) + all non-Gmail: incremental via UID + UIDVALIDITY;
     IMAP IDLE push where supported, else configurable poll (default 60s).
8. Phase 1 operations: list, view, mark-read (optional toggle). No send/reply/compose.

## 3. Dashboard — "Departure Board" UI
1. Single pane listing emails **newest-first across all mailboxes** (unified inbox).
2. **Split-flap animation**: rows flip character-by-character (Solari-board style)
   when new mail arrives or a row updates; staggered column flips; optional flip
   sound (toggleable, off by default).
3. Row fields: sender, subject, mailbox color chip, received time, snippet,
   label chips, unread indicator, attachment icon.
3a. **Row readability spec**:
   - Strict column alignment — ORIGIN chip is width-clamped + truncated
     (display-name prefix, max ~10 chars) so it never bleeds into SUBJECT;
     flap text runs inside clipped no-wrap containers per cell.
   - **Read vs unread color coding**: unread = bright subject/snippet/time +
     amber ● marker; read = dimmed slate across the row.
   - All facet chips (mailboxes, labels, senders) are toggle controls —
     click again to deselect; a **CLEAR** button in the bar and a
     **↺ RESET FILTERS** button inside the expanded panel reset every
     filter including the search box and date range.
   - **Origin icon**: deterministic glyph + color per **mailbox** (hash →
     glyph/color palettes) shown in the ORIGIN chip — identical icon for
     every row of a mailbox for instant visual segregation; the FROM column
     additionally gets a deterministic per-sender color.
3b. **Bulk selection**: per-row checkbox + select-all header checkbox;
    keyboard `x` toggles the cursor row, `a` selects/deselects all visible.
    A selection action bar offers **MARK READ / MARK UNREAD / CLEAR** —
    applied via `POST /api/messages/read-bulk` without opening messages.
3c. **Sorting**: every column header (ORIGIN/SUBJECT/REMARKS/FROM/TIME) is
    clickable — toggles asc/desc, arrow indicator on the active column,
    server-side via `sort` + `dir` params (time desc default, NULLS LAST,
    received_at tiebreak). State lives in the URL with the other filters.
3d. **Activity toasts**: board-styled popup notifications (bottom-left stack)
    report progress and results for every async event — manual sync-all,
    bulk mark read/unread, mailbox test/sync/pause/resume, preset
    save/delete, briefing clean-up actions. Long-running ops show a `busy`
    toast that persists until completion then flips to ok/err; others
    auto-dismiss after a configurable duration (default 10s, 3s–60s or
    sticky, set in Settings → APPEARANCE, stored per-browser).
4. Rows animate in-place on: new mail, read-status change, label change.
5. Board header: clock, total unread, per-mailbox unread badges, sync status
   ticker, **⟳ SYNC ALL** manual-sync button (all enabled mailboxes,
   concurrent) and **✦ BRIEFING** executive-summary button.
6. Density (compact/comfortable) + column visibility config.
7. Theme: dark terminal/amber-on-black default; light variant optional.
8. Email detail: slide-over panel or route — full body (sanitized HTML + plain text
   toggle), raw headers, attachment list (download only).
9. Keyboard navigation: `j/k` move, `Enter` open, `Esc` close, `/` focus search.
10. Virtualized rendering — smooth at 500+ rows.

### 3a. Brand & Login Screen (animated, on-theme)
0. **Logo**: eye-catching animated mark — a split-flap tile that rapidly cycles
   glyphs and snaps onto the "L"/envelope motif, beside a flapping "LEMAIL"
   wordmark. Implemented as animated SVG/CSS (crisp at any size, themeable),
   used on the login screen, board header, and as favicon (static SVG variant).
   Honors `prefers-reduced-motion`.
1. Modern animated login — the departure-board theme starts at the front door:
   - Split-flap "LEMAIL" title that flips in character-by-character on load,
     plus a live row of mock departures animating behind/under the login card.
   - Animated ambient background (subtle board-glow/scanline or drifting
     flight-status ticker), respecting `prefers-reduced-motion`.
   - Boarding-pass–styled login card with flip-in entrance animation.
   - Status ticker under the form (e.g. "ALL SYSTEMS OPERATIONAL").
2. First-run path: if no user exists, the same screen becomes the **setup**
   form (create admin account) — backend `/api/auth/bootstrap`.
3. Failed login shakes the card + red "DENIED" flap flip; success flips the
   board to "BOARDING" then transitions into the dashboard.
4. Same dark terminal theme, monospace typography as the main board.
5. **Registration = request & approval only** (no open signup):
   - An animated **"Request Early Access"** panel sits next to the login card —
     marketing copy ("Your mailboxes. One departure board. Be first on the
     tarmac.") plus a Name + Email form; submit → flap confirmation
     "REQUEST LOGGED — YOU'RE ON THE LIST".
   - Requests land in an `access_requests` queue; **admins approve/deny** via
     settings UI or `manage.sh user approve <id>` / `user deny <id>`.
   - Approval creates the user with a generated one-time password shown to
     the admin (phase 1 has no outbound email — admin shares it manually).
   - First-run bootstrap (no users at all) still offers inline admin setup.

## 4. Filtering
1. Combinable filter facets:
   - Mailbox: All / single / multi-select
   - Sender: free-text + saved sender filters
   - Labels/folders per mailbox (Gmail labels, IMAP folders) — multi-select
   - Read/unread, has-attachment, date range, starred
   - Subject/body keyword search
2. **Saved filter presets** — named combos rendered as quick-switch chips
   (like departure destinations on the board).
3. Filter state serialized to URL — shareable/bookmarkable views.
4. Facet counts shown on chips (e.g., "Work (12 unread)").

## 5. Settings Page
1. **Mailboxes tab**: add/edit/remove accounts; Gmail add wizard offers both
   modes (OAuth w/ guided Cloud-project setup **or** IMAP app-password);
   IMAP form with provider presets + test-connection; re-auth for expired
   tokens; per-mailbox sync interval + enable toggle.
2. **Labels tab**: synced labels/folders per mailbox; toggle which appear as
   filter facets.
3. **Appearance tab**: animation on/off + speed, flip sound, theme, density.
4. **Sync tab**: global poll interval, lookback window, "sync now" button,
   per-mailbox last-sync timestamp + error log.
5. **AI / LLM tab**: provider configs (see §6), key management, usage stats.
6. **Security tab**: portal login password change, export/delete all data.

## 6. AI / LLM Integration
1. **Provider-agnostic client** supporting:
   - OpenAI
   - Anthropic
   - Google Gemini
   - OpenAI-compatible endpoint (Ollama/local, Azure OpenAI, vLLM, etc.)
2. **Primary + fallback chain**: ordered list; automatic failover on error,
   rate-limit, or timeout; per-provider timeout/retry/backoff config.
3. API keys: encrypted at rest, masked in UI, per-provider "test key" button.
4. Per-provider: model dropdown + free-text override, temperature, max tokens.
5. AI features (phase 1):
   - Floating-chat natural-language search (§7)
   - One-click email summarization
   - **Executive briefing** — `✦ BRIEFING` button on the board header opens a
     slide-over with an AI-written summary of **all unread mail** (chunked
     map-reduce when unread > 150; LLM context capped at 600 rows): headline,
     key themes w/ counts, action-required items, per-mailbox highlights
     (`POST /api/ai/briefing`; regenerable; shows provider/model used).
     The briefing also proposes **bulk clean-up actions** — sender groups it
     classifies as low-value (promotions/newsletters/alerts) rendered as
     one-click chips that mark those senders' mail read **only after an
     explicit user confirmation dialog** (`POST /api/messages/read-bulk`
     accepts `senders[]`). Falls back to top-sender suggestions when the
     model returns no actions.
   - (Optional) smart label suggestions
6. Usage + cost tracking per provider in settings.
7. Global AI kill-switch — app fully functional without any LLM configured.

## 7. Floating Chat Assistant
1. Persistent floating button (bottom-right) → expandable panel; draggable,
   minimizable, remembers position/state.
2. NL queries across **all configured mailboxes**, or scoped to the active
   dashboard filter. Examples: "invoice from AWS last month", "unread from
   Sarah this week".
3. Retrieval pipeline: FTS index over synced mail (sender/subject/body/labels)
   → top-K context → LLM answer with **cited email rows**; clicking a citation
   opens the email.
4. Follow-up memory within a chat session.
5. Uses primary→fallback chain; response footer shows which model answered.
6. Phase 2: summarize thread, draft reply, apply label from chat.

## 8. Data & Sync Internals
1. Postgres (preferred for server) — SQLite acceptable for dev; messages
   normalized to a common schema (mailbox_id, rfc822_id, thread_id, from,
   to, subject, snippet, body_text, body_html, labels, flags, received_at).
2. Full-text search index (Postgres tsvector or FTS5) powering filters + chat.
3. Dedup across accounts on Message-ID.
4. Single-user app with a portal login (session/JWT); schema designed so
   multi-user can come later.
5. Background sync worker per mailbox (BullMQ/queue or in-process scheduler);
   UI never blocks on sync.

## 9. Non-Functional
1. Security: encrypted creds, session auth on all routes, HTML email
   sanitization (DOMPurify), CSRF protection, secrets via env — never committed.
2. Deployment: `docker-compose.yml` (app + Postgres); single-image goal.
3. Performance: virtualized board, paginated API, sync workers isolated from API.
4. Observability: per-mailbox sync status endpoint; structured logs; thematic
   error states on the board.
5. i18n-ready strings (English default).

## 10. Deployment & Operations — Hostinger VPS
1. **Target host**: Hostinger VPS, Ubuntu LTS, Docker + Docker Compose.
2. **Reverse proxy**: **Traefik** — joins the shared external Traefik network
   and routes via Docker labels. If the VPS has **no Traefik**, `manage.sh
   traefik install` provisions a bundled one (`ops/traefik/docker-compose.
   traefik.yml`: Traefik v3, ports 80/443, Docker provider, Let's Encrypt ACME
   with `TRAEFIK_EMAIL`); if one exists, the deploy flow auto-detects its
   network. The app itself carries only labels (no proxy service in compose):

   ```yaml
   labels:
     - traefik.enable=true
     - traefik.http.routers.${COMPOSE_PROJECT_NAME}.rule=${TRAEFIK_RULE:-Host(`${COMPOSE_PROJECT_NAME}.${TRAEFIK_HOST}`)}
     - traefik.http.routers.${COMPOSE_PROJECT_NAME}.entrypoints=websecure
     - traefik.http.routers.${COMPOSE_PROJECT_NAME}.tls.certresolver=letsencrypt
     - traefik.http.services.${COMPOSE_PROJECT_NAME}.loadbalancer.server.port=${APP_PORT:-5678}
   ```

   Configurable via `.env` (all editable, `manage.sh config set KEY=VALUE`):
   - `TRAEFIK_HOST` — default `srv1985024.hstgr.cloud`
   - `COMPOSE_PROJECT_NAME` — becomes the subdomain
     (`${COMPOSE_PROJECT_NAME}.${TRAEFIK_HOST}`, e.g. `lemail.srv1985024.hstgr.cloud`)
   - `TRAEFIK_DOMAINS` — **multi-domain support**: comma-separated list of
     hostnames the site answers on (default: the single derived domain).
     e.g. `TRAEFIK_DOMAINS=lemail.srv1985024.hstgr.cloud,lemail.lalit.cloud`
   - `TRAEFIK_RULE` — generated by `manage.sh` from `TRAEFIK_DOMAINS` on every
     command run → `Host(`a`) || Host(`b`) …`; consumed by the router label.
     All listed domains must have DNS → the VPS and be reachable for
     Let's Encrypt issuance.
   - `APP_PORT` — container port Traefik targets, default `5678`
   - `TRAEFIK_MODE` — `auto|bridge|host|none` (auto-detected + persisted)
   - `TRAEFIK_DOCKER_NETWORK` — which container network Traefik uses to reach
     the app (bridge: the shared net name; host: `${PROJECT}_internal`)
   - `TRAEFIK_ENTRYPOINT` / `TRAEFIK_CERTRESOLVER` — defaults `websecure` /
     `letsencrypt`; manage.sh warns on mismatch with the detected container
   - Traefik handles HTTPS termination + cert renewal automatically.
   - Local/dev fallback: base compose exposes `APP_PORT` directly with no
     Traefik labels.
2b. **Traefik detection** (`ensure_traefik_network` in manage.sh): before
   deploy, inspects Docker for an existing Traefik container and reports
   name/state/networks/**mode (host vs bridge)**/entrypoints/cert-resolvers,
   then asks for approval:
   - **bridge mode** → join the shared external network
     (`docker-compose.prod-shared.yml`)
   - **host mode** → labels only; app stays on its internal bridge net and
     Traefik reaches it by container IP (no shared network needed)
   - **none** → offer bundled install (`manage.sh traefik install`) or
     no-Traefik host-port mode — every consequential action is confirmed.
6. **Port management**:
   - If `APP_PORT` is unset or its port is busy, `manage.sh` picks the **next
     available port dynamically** (scans upward from 5678).
   - The resolved port is **persisted per-site** (in `.env` / `.manage-state`) —
     rebuilds and redeploys reuse the previously configured port for the same
     `COMPOSE_PROJECT_NAME` rather than allocating a new one.
   - `deploy`/`install` **prompt to confirm the port** before going live
     (shows current/proposed value; `Enter` accepts, or type a new port;
     `--yes` skips confirmation for non-interactive runs).
3. **Services** (docker-compose): `app` (API + built frontend) and `postgres`.
   Persistent volumes for DB + app data. External network: shared `traefik`
   network on the VPS.
4. **Env management**: `.env` file on VPS (generated by setup), secrets never
   in git.
5. **Data safety**: automated nightly Postgres backups (retention configurable),
   pre-deploy backup on every `deploy`.

## 11. Admin CLI — `manage.sh`
A single idempotent Bash script at repo root (works over SSH on the VPS and
locally for dev).

**Interaction & reporting contract:**
- **Interactive by default**: menus/prompts for every destructive or
  consequential action (port choice, restore, rollback, deletes); `--yes` /
  flags make any command non-interactive.
- **Live progress**: each command streams step-by-step progress to the prompt —
  timestamped steps (`[12:01:03] ▸ building image…`), spinners for waits,
  color-coded ✓/✗/⚠ per step.
- **Final report**: every command ends with a summary block — what ran,
  duration, deployed git ref, resolved URL + port, per-step ✓/✗ result,
  and next suggested action. Reports also appended to `./logs/manage.log`.
- Confirms the port before deploy/redeploy (see §10.6).

### Lifecycle / deployment
- `manage.sh install` — provision VPS: install Docker/Compose, create dirs,
  generate `.env`, pull code, first deploy.
- `manage.sh pull [branch]` — fetch + checkout latest code from GitHub
  (configurable repo/branch; default `main`); shows new commits since deployed ref.
- `manage.sh build` — build Docker images (optionally `--no-cache`).
- `manage.sh deploy` — pull + build + DB migrate + rolling restart; prints
  deployed git ref.
- `manage.sh redeploy` — rebuild + restart WITHOUT pulling (redeploy current code).
- `manage.sh rollback <ref>` — deploy a previous git tag/commit.
- `manage.sh start | stop | restart` — service control.
- `manage.sh update` — pull + deploy + prune old images.
- `manage.sh version` — deployed git commit/tag, image digests, uptime.

### Observability
- `manage.sh status` — container health, per-mailbox sync/connection state,
  LLM provider reachability, disk/CPU/mem, last backup time, deployed version.
- `manage.sh logs [service] [--follow] [--tail N]` — unified/filtered logs.
- `manage.sh doctor` — health check: ports, TLS cert expiry, env vars present,
  DB connectivity, Gmail OAuth validity per mailbox.
- `manage.sh traefik install|status` — provision the bundled Traefik stack
  (network + ACME email prompt + up) or inspect it.

### User administration
- `manage.sh user list` — list portal users.
- `manage.sh user create <email>` — create admin/user (prompts or `--password`).
- `manage.sh user passwd <email>` — reset password.
- `manage.sh user lock|unlock <email>` — disable/enable login.
- `manage.sh user delete <email>` — remove user (confirms).
- `manage.sh user requests` — list pending early-access requests.
- `manage.sh user approve <id>` — approve a request → creates user, prints a
  generated one-time password for the admin to share.
- `manage.sh user deny <id>` — deny a request.

### Mail administration
- `manage.sh mail list` — all configured mailboxes + status + unread counts.
- `manage.sh mail add gmail` — guided add, offers **both modes**: OAuth
  (guided Cloud-project setup + browser consent URL flow) or IMAP
  (app-password prompt).
- `manage.sh mail add imap` — guided add for non-Gmail IMAP accounts.
- `manage.sh mail remove <id>` — remove mailbox (optional `--keep-data`).
- `manage.sh mail test <id>` — test connection + auth.
- `manage.sh mail sync <id|all>` — force sync now.
- `manage.sh mail pause|resume <id>` — suspend/enable sync per mailbox.
- `manage.sh mail reauth <id>` — re-run Gmail OAuth for expired tokens.
- `manage.sh mail errors <id>` — recent sync error log.

### AI model administration
- `manage.sh ai list` — configured providers, models, role (primary/fallback),
  last health-check result.
- `manage.sh ai add <provider>` — guided provider setup (key, model, endpoint).
- `manage.sh ai remove <provider>` — remove provider config.
- `manage.sh ai set-primary <provider>` / `ai set-fallback <provider> [--order N]`
  — manage failover chain order.
- `manage.sh ai test <provider>` — send test prompt, report latency.
- `manage.sh ai enable|disable` — global AI kill-switch.
- `manage.sh ai usage` — token/cost usage per provider.

### Config & data
- `manage.sh config show|edit` — view/edit `.env` (secrets masked).
- `manage.sh config set KEY=VALUE` — non-interactive env update.
- `manage.sh backup` — Postgres dump + app data to `./backups/` (timestamped).
- `manage.sh restore <file>` — restore from backup (confirms).
- `manage.sh ssl status` — cert expiry + Traefik router status (renewal is
  automatic via Traefik/Let's Encrypt).
- `manage.sh shell` — shell into app container.

## 12. Suggested Stack (locked: React + Node)
- **Frontend**: React 18 + Vite + TypeScript + Tailwind + Framer Motion
  (or custom split-flap component).
- **Backend**: Node + Express (or Fastify) + TypeScript.
- **DB**: Postgres 16 (+ tsvector FTS); Prisma or Drizzle ORM.
- **Mail**: `googleapis` (Gmail), `imapflow` (IMAP).
- **LLM**: thin provider abstraction (LiteLLM-style) over OpenAI/Anthropic/
  Gemini SDKs + OpenAI-compatible fetch.
- **Queue/scheduler**: node-cron or BullMQ for sync workers.

## 13. Out of Scope (Phase 1)
- Compose/reply/send, push notifications to OS, mobile apps, calendar/contacts,
  multi-user/sharing, PGP/S-MIME, email rules automation.

## 14. Milestones (proposed)
1. **M1**: Auth + mailbox CRUD + Gmail OAuth + IMAP connect + initial sync.
2. **M2**: Unified inbox API + departure-board UI + filters.
3. **M3**: Settings pages (appearance, sync, labels) + health states.
4. **M4**: LLM provider config + primary/fallback chain + summarization.
5. **M5**: Floating chat + NL search + citations.
6. **M6**: Docker packaging, `manage.sh` admin CLI, Hostinger VPS deploy docs.
