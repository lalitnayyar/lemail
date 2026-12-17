# Lemail

**One departure board for all your email.** Lemail aggregates multiple Gmail and
IMAP mailboxes into a single real-time dashboard styled like an airport
departure/arrival board — complete with split-flap animations — plus rich
filtering, multi-mailbox management, multi-LLM AI integration, and a floating
chat assistant that finds any email with natural language.

> Status: **v0.2.0 — MVP running end-to-end** (auth, mailbox sync, board UI,
> filters, AI chain, chat, manage.sh). See
> [REQUIREMENTS.md](REQUIREMENTS.md) for the full spec.

---

## Features

- **Unified inbox** — newest-first view across every configured mailbox
- **Airport departure-board UI** — split-flap flip animation on new/updated
  mail, optional flip sound, per-mailbox color chips, unread badges
- **Multi-mailbox support**
  - Gmail via **OAuth 2.0 + Gmail API** (guided live setup wizard)
  - Gmail via **IMAP + app password**
  - Non-Gmail **IMAP** accounts (Outlook, Yahoo, Fastmail, self-hosted…) with
    provider presets
- **Powerful filtering** — mailbox (all/one/multi), sender, labels/folders,
  read/unread, attachments, date range, keyword; combinable + saved presets;
  shareable URLs
- **Settings portal** — mailbox CRUD, labels, appearance, sync, AI providers,
  security
- **Multi-LLM AI** — OpenAI / Anthropic / Gemini / OpenAI-compatible
  (Ollama, Azure…), ordered **primary → fallback** chain with auto-failover,
  per-provider keys/models/timeouts, usage tracking, global kill-switch
- **Floating chat assistant** — natural-language search across all mailboxes
  ("invoice from AWS last month"), LLM answers with clickable email citations
- **Self-hosted** — Docker Compose on a VPS behind Traefik (auto-HTTPS)
- **`manage.sh` admin CLI** — deploy/redeploy/build/pull/status/logs/user/mail/
  AI/config/backup administration from one script

## Functionalities

| Area | Details |
|---|---|
| Sync | Gmail API: incremental `history.list`; IMAP: UID + UIDVALIDITY, IDLE push or 60s poll |
| Dashboard | Virtualized board, keyboard nav (j/k/Enter/Esc//), detail slide-over, attachment download |
| Health | Per-mailbox status (`connected`/`auth-expired`/`error`), sync error log |
| Security | AES-256-GCM encrypted credentials, sanitized HTML mail, session auth, secrets in `.env` |
| Ops | Traefik label routing (`lemail.srv1985024.hstgr.cloud`), nightly backups, rollback |

## Tech Stack

- **Frontend:** React 18 + Vite + TypeScript + Tailwind + Framer Motion
- **Backend:** Node + Express + TypeScript
- **DB:** Postgres 16 (tsvector full-text search)
- **Mail:** `googleapis` (Gmail API), `imapflow` (IMAP)
- **Deploy:** Docker Compose + Traefik (shared VPS instance, Let's Encrypt)
- **Admin:** `manage.sh` (Bash)

## User Guide

### Prerequisites
- Docker + Docker Compose (server) — or Node 20+ & pnpm (local dev)
- For Gmail OAuth mode: a Google Cloud project (the in-app wizard guides you)

### Deploy (VPS)
```bash
git clone https://github.com/lalitnayyar/lemail.git && cd lemail
./manage.sh install        # provisions deps, generates .env, first deploy
./manage.sh mail add gmail # add a Gmail mailbox (OAuth or IMAP mode)
./manage.sh mail add imap  # add a non-Gmail IMAP mailbox
./manage.sh ai add openai  # configure an LLM provider
./manage.sh status         # health overview
```
Open `https://lemail.srv1985024.hstgr.cloud` (or your configured host).

### Daily administration
```bash
./manage.sh deploy         # pull latest + build + migrate + restart
./manage.sh status         # containers, mailbox sync, LLM reachability
./manage.sh logs --follow  # tail logs
./manage.sh backup         # timestamped Postgres + data backup
./manage.sh user create admin@example.com
```

See `REQUIREMENTS.md` §11 for the complete `manage.sh` command reference.

## Change Management

| Sl. No | Change Date | Version | Enhancement / Fixes |
|---:|---|---|---|
| 1 | 2026-12-17 | v0.1.0 | Initial release — requirements document (REQUIREMENTS.md), README with features/functionalities/user guide. No code yet. |
| 2 | 2026-12-17 | v0.2.0 | First working build — Express+TS API (auth/JWT, AES-256-GCM creds, Gmail OAuth + IMAP sync via imapflow, FTS filters, LLM primary→fallback chain, chat w/ citations, access-request approval, admin CLI); React+Vite UI (animated login + early-access panel, split-flap departure board, filter bar + saved presets, settings tabs, floating chat widget); Dockerfile + compose (Traefik labels); interactive `manage.sh` (dynamic port, progress, reports). |
| 3 | 2026-12-17 | v0.2.1 | Fix — `manage.sh` committed executable (mode 0755); added menu-driven interactive interface (runs when invoked with no args or `menu`); fixed CLI piped-stdin prompts for `mail add`/`user create`. |
| 4 | 2026-12-17 | v0.2.2 | Fix — deploy no longer hard-fails when the external Traefik network is missing: `manage.sh` auto-detects the network from a running Traefik container, or offers to enter the name / create it / deploy without Traefik (host port). Pre-deploy backup now skips cleanly when Postgres isn't running instead of writing an empty dump. |
| 5 | 2026-12-17 | v0.2.3 | Enhancement — `manage.sh traefik install` provisions a complete Traefik stack on a bare VPS (shared network, ports 80/443, Docker provider, Let's Encrypt ACME w/ `TRAEFIK_EMAIL`); missing-network prompt now offers auto-install as the default choice; `traefik status` inspects container/network/ACME logs. |
| 6 | 2026-12-17 | v0.2.4 | Fix — Traefik handling is now detection-first + approval-gated: reports any existing Traefik container (name/state/networks) before acting, reuses an existing install instead of creating a duplicate (with explicit confirm to override), and shows an install plan requiring confirmation before provisioning. |
| 7 | 2026-12-17 | v0.2.5 | Fix — host-networked Traefik now handled correctly: detection report shows container name/state/networks/mode + parsed entrypoints & cert resolvers (warns when our `websecure`/`letsencrypt` labels don't match, overridable via `TRAEFIK_ENTRYPOINT`/`TRAEFIK_CERTRESOLVER`); `TRAEFIK_MODE` (bridge/host/none) persisted in `.env`; prod overlay split so host-mode Traefik needs no external network (app reached via container IP); every path confirmed before acting. |
| 8 | 2026-12-17 | v0.2.6 | Enhancement — board readability pass: ORIGIN chip width-clamped + truncated (no more bleed into subject), flap text clipped per cell for strict column alignment; read vs unread color coding (unread bright + ●, read dimmed slate); deterministic origin icon + color per sender for visual segregation. |
| 9 | 2026-12-17 | v0.2.7 | Enhancement — ORIGIN icon is now deterministic per **mailbox** (same glyph+color for every row of a mailbox; FROM keeps a per-sender color). Bulk selection: row checkboxes + select-all, `x`/`a` keyboard shortcuts, action bar with MARK READ / MARK UNREAD via new `POST /api/messages/read-bulk` — no need to open messages. |
| 10 | 2026-12-17 | v0.2.8 | Enhancement — AI **executive briefing**: `✦ BRIEFING` header button opens a slide-over summarizing the whole board (headline, key themes, action-required, per-mailbox highlights) via new `POST /api/ai/briefing` over the 50 most relevant unread+recent rows; regenerable, shows provider/model. |
| 11 | 2026-12-17 | v0.2.9 | Enhancement — briefing now covers **all unread mail** (chunked map-reduce, LLM context ≤600 rows, true unread stats) instead of 50 mixed rows; panel layout fixed with proper scrolling (fixed header/footer, scrollable body); **AI clean-up actions**: briefing suggests sender groups (promotions/newsletters/alerts) as one-click chips that mark that group's mail read after a user confirmation dialog — `read-bulk` now accepts `senders[]`. |
| 12 | 2026-12-17 | v0.3.0 | Fix — TOP SENDERS chips were select-only (couldn't deselect); CLEAR/RESET now also clears the search-box state; date inputs are controlled so resets visibly clear them; added explicit ↺ RESET FILTERS button inside the expanded MORE panel. |
| 13 | 2026-12-17 | v0.3.1 | Fix — login page: sign-in and early-access forms shared the same `email`/`name`/`busy`/`status` state, so typing in one card mirrored into the other and access-request errors flapped on the sign-in card. Both cards now have fully independent fields, busy flags, shake, and per-card status lines. |
| 14 | 2026-12-17 | v0.3.2 | Enhancement — **multi-domain routing**: new `TRAEFIK_DOMAINS` (comma-separated hostnames) drives a generated `TRAEFIK_RULE` (`Host(a) || Host(b)`) so one deployment serves e.g. `lemail.srv1985024.hstgr.cloud` + `lemail.lalit.cloud`; manage.sh regenerates the rule on every run, reports all URLs, and `ssl status` probes each domain. Fixed `env_set` sed delimiter so `||` in rules can't corrupt `.env`. |
| 15 | 2026-12-17 | v0.3.3 | Fix — `.env` hardening: `need_env` no longer `source`s the file (values containing shell syntax like `Host(`/`||` aborted every command); it now exports KEY=VALUE lines literally. `env_set` rewritten (grep-filter replace + newline strip) — immune to metachars and self-heals wrapped pastes. `TRAEFIK_RULE` persisted single-quoted. |
| 16 | 2026-12-17 | v0.3.4 | Enhancement — **column sorting**: all board headers (ORIGIN/SUBJECT/REMARKS/FROM/TIME) are clickable, toggling asc/desc with ▲▼ indicator; server-side `sort`+`dir` on `/api/messages` (whitelisted columns, NULLS LAST, received_at tiebreak), state in URL with filters. |
| 17 | 2026-12-17 | v0.3.5 | Enhancement — **⟳ SYNC ALL** button on the board header triggers a manual sync cycle across every enabled mailbox via new `POST /api/mailboxes/sync-all` (concurrent, per-mailbox results, board auto-refreshes after). |
| 18 | 2026-12-17 | v0.3.6 | Enhancement — **activity toasts**: board-styled popups (bottom-left) report progress + results for every event — sync-all, bulk mark read/unread, mailbox test/sync/pause/resume, preset save/delete, briefing clean-up actions. Busy toasts persist until done, then flip to ok/err; auto-dismiss after **10s**, configurable in Settings → APPEARANCE (3s–60s or sticky). |
