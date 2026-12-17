#!/usr/bin/env bash
# Lemail admin CLI — deployment, users, mailboxes, AI. See REQUIREMENTS.md §11.
set -euo pipefail
cd "$(dirname "$0")"

# ---------------- config ----------------
STATE_FILE=".manage-state"
LOG_DIR="logs"; LOG_FILE="$LOG_DIR/manage.log"
mkdir -p "$LOG_DIR"

# ---------------- pretty output ----------------
if [[ -t 1 ]]; then
  C_OK=$'\033[32m'; C_ERR=$'\033[31m'; C_WARN=$'\033[33m'; C_INFO=$'\033[36m'; C_DIM=$'\033[2m'; C_OFF=$'\033[0m'
else
  C_OK= C_ERR= C_WARN= C_INFO= C_DIM= C_OFF=
fi
STEP_START=0; CMD_START=$(date +%s); REPORT_LINES=()

step()    { STEP_START=$(date +%s); printf '%s▸%s %s\n' "$C_INFO" "$C_OFF" "$*"; }
ok()      { printf '  %s✓%s %s %s(%ss)%s\n' "$C_OK" "$C_OFF" "$*" "$C_DIM" "$(($(date +%s)-STEP_START))" "$C_OFF"; REPORT_LINES+=("OK   $*"); }
warn()    { printf '  %s⚠%s %s\n' "$C_WARN" "$C_OFF" "$*"; REPORT_LINES+=("WARN $*"); }
fail()    { printf '  %s✗%s %s\n' "$C_ERR" "$C_OFF" "$*"; REPORT_LINES+=("FAIL $*"); return 1; }
info()    { printf '  %s%s%s\n' "$C_DIM" "$*" "$C_OFF"; }

ask() {  # ask <var> <prompt> [default]
  local var=$1 prompt=$2 def=${3:-}
  if [[ "${ASSUME_YES:-0}" == "1" ]]; then printf -v "$var" '%s' "$def"; return; fi
  read -rp "  ${C_INFO}?${C_OFF} ${prompt}${def:+ [${def}]}: " "$var" || true
  eval "$var=\${$var:-$def}"
}
confirm() { # confirm <prompt>
  [[ "${ASSUME_YES:-0}" == "1" ]] && return 0
  read -rp "  ${C_WARN}?${C_OFF} $1 [y/N]: " a; [[ "${a,,}" == y* ]]
}

report() {
  local title=$1; shift || true
  echo
  echo "┌─ LEMAIL REPORT ─ ${title} $(printf '─%.0s' {1..30})" | cut -c1-70
  for l in "${REPORT_LINES[@]:-}"; do [[ -n "$l" ]] && echo "│  $l"; done
  echo "│  duration: $(($(date +%s)-CMD_START))s"
  {
    echo "===== $(date -Is) ${title} ($(git rev-parse --short HEAD 2>/dev/null || echo '?')) ====="
    printf '%s\n' "${REPORT_LINES[@]:-}"
  } >> "$LOG_FILE"
  echo "└─ logged → $LOG_FILE"
}

# ---------------- helpers ----------------
dc() {
  local files="-f docker-compose.yml"
  if [[ "${LEMAIL_ENV:-prod}" == "prod" && "${TRAEFIK_MODE:-bridge}" != "none" ]]; then
    files+=" -f docker-compose.prod.yml"
    [[ "${TRAEFIK_MODE:-bridge}" == "bridge" ]] && files+=" -f docker-compose.prod-shared.yml"
  fi
  docker compose $files "$@"
}
app_cli() { dc exec -T app node dist/cli.js "$@"; }
env_get() { grep -E "^$1=" .env 2>/dev/null | cut -d= -f2- || true; }
env_set() {
  # Rewrite-style setter — immune to sed delimiter/metachar issues ('|', '#', backticks, parens).
  # Newlines/CRs are stripped so a wrapped paste can't split a value into broken lines.
  local v="${2//$'\n'/}"; v="${v//$'\r'/}"
  grep -vE "^$1=" .env 2>/dev/null > .env.tmp || true
  printf '%s=%s\n' "$1" "$v" >> .env.tmp
  mv .env.tmp .env
}
state_get() { grep -E "^$1=" "$STATE_FILE" 2>/dev/null | cut -d= -f2- || true; }
state_set() { if grep -qE "^$1=" "$STATE_FILE" 2>/dev/null; then sed -i "s#^$1=.*#$1=$2#" "$STATE_FILE"; else echo "$1=$2" >> "$STATE_FILE"; fi; }

port_free() { ! (command -v ss >/dev/null && ss -tln | grep -q ":$1 ") && ! (command -v lsof >/dev/null && lsof -i ":$1" >/dev/null 2>&1); }

resolve_port() {
  # Reuse persisted port for this site; else find next free from 5678.
  local saved; saved=$(state_get APP_PORT)
  local port=${APP_PORT:-$(env_get APP_PORT)}
  if [[ -n "$saved" ]]; then port=$saved; fi
  if [[ -n "$port" ]] && port_free "$port"; then echo "$port"; return; fi
  port=${port:-5678}
  while ! port_free "$port"; do port=$((port+1)); done
  echo "$port"
}

confirm_port() {
  local proposed; proposed=$(resolve_port)
  local chosen
  ask chosen "Web port for ${COMPOSE_PROJECT_NAME:-lemail} (current: ${APP_PORT:-$(env_get APP_PORT):-none})" "$proposed"
  APP_PORT="$chosen"
  env_set APP_PORT "$APP_PORT"; state_set APP_PORT "$APP_PORT"
  ok "port $APP_PORT confirmed"
}

need_env() {
  if [[ ! -f .env ]]; then
    step "creating .env from template"
    cp .env.example .env
    local secret; secret=$(openssl rand -hex 32 2>/dev/null || head -c32 /dev/urandom | od -An -tx1 | tr -d ' \n')
    env_set APP_SECRET "$secret"
    env_set POSTGRES_PASSWORD "$(openssl rand -hex 16 2>/dev/null || head -c16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
    env_set DATABASE_URL "postgres://lemail:$(env_get POSTGRES_PASSWORD)@postgres:5432/lemail"
    ok ".env generated (secrets randomized)"
  fi
  # defaults for Traefik plumbing (persisted so rebuilds reuse them)
  [[ -z "$(env_get TRAEFIK_MODE)" ]] && env_set TRAEFIK_MODE "auto"
  [[ -z "$(env_get TRAEFIK_DOCKER_NETWORK)" ]] && env_set TRAEFIK_DOCKER_NETWORK "$(env_get COMPOSE_PROJECT_NAME || echo lemail)_internal"
  # Export each KEY=VALUE line literally — NOT `source .env`, which dies on
  # values containing shell syntax (e.g. TRAEFIK_RULE's `Host(`/`||`).
  while IFS= read -r line; do
    [[ "$line" =~ ^[A-Za-z_][A-Za-z0-9_]*= ]] && export "$line"
  done < .env
  sync_traefik_rule
}

# Space-separated list of hostnames this site answers on.
# TRAEFIK_DOMAINS (comma-separated) wins; else derived from project+TRAEFIK_HOST.
site_domains() {
  local d="${TRAEFIK_DOMAINS:-$(env_get TRAEFIK_DOMAINS)}"
  [[ -z "$d" ]] && d="${COMPOSE_PROJECT_NAME:-lemail}.${TRAEFIK_HOST:-srv1985024.hstgr.cloud}"
  echo "$d" | tr ',' ' '
}

# Generate + persist the Traefik Host() router rule from TRAEFIK_DOMAINS.
sync_traefik_rule() {
  local rule="" d
  for d in $(site_domains); do
    [[ -z "$d" ]] && continue
    rule+="${rule:+ || }Host(\`$d\`)"
  done
  [[ -n "$rule" ]] && env_set TRAEFIK_RULE "'$rule'" && TRAEFIK_RULE="$rule"
}

site_url() { local u="" d; for d in $(site_domains); do u+="$u https://$d"; done; echo "${u# }"; }

# ---------------- commands ----------------
cmd_install() {
  need_env
  step "checking docker"; docker version >/dev/null && ok "docker present" || fail "docker missing"
  step "checking compose"; docker compose version >/dev/null && ok "compose present" || fail "compose missing"
  confirm_port
  step "checking Traefik network"; ensure_traefik_network
  step "building + starting"; dc up -d --build && ok "stack started" || fail "startup failed"
  cmd_bootstrap_admin
  report "install"; info "site: $(site_url)  port: $APP_PORT"
}

cmd_bootstrap_admin() {
  step "admin account"
  info "create the portal admin if this is first run (also possible via the login screen)"
  local email; ask email "admin email (blank to skip)" ""
  [[ -z "$email" ]] && { ok "skipped"; return; }
  app_cli user create "$email" || warn "admin creation failed (may already exist)"
}

cmd_pull() {
  local branch=${1:-main}
  step "fetching $branch from origin"
  git fetch origin "$branch" && ok "fetched" || fail "fetch failed"
  local new; new=$(git rev-list HEAD.."origin/$branch" --oneline | wc -l)
  info "$new new commit(s) on origin/$branch"
  git pull --ff-only origin "$branch" && ok "updated to $(git rev-parse --short HEAD)" || fail "pull failed"
}

cmd_build() { step "building images"; dc build "${@:---quiet}" && ok "build done" || fail "build failed"; }

cmd_deploy() {
  need_env
  cmd_pull "${BRANCH:-main}"
  confirm_port
  step "checking Traefik network"; ensure_traefik_network
  step "backup before deploy"; backup_db "pre-deploy" || warn "backup skipped/failed"
  step "build + migrate + restart"
  dc up -d --build && ok "deployed" || fail "deploy failed"
  app_cli migrate >/dev/null 2>&1 || true
  step "health check"; sleep 3
  dc ps app | grep -q "running\|Up" && ok "app healthy" || warn "app not confirmed healthy"
  report "deploy"; info "site: $(site_url)  port: $APP_PORT  ref: $(git rev-parse --short HEAD)"
}

cmd_redeploy() {
  need_env; confirm_port
  step "checking Traefik network"; ensure_traefik_network
  step "rebuild + restart (no pull)"
  dc up -d --build --force-recreate && ok "redeployed" || fail "redeploy failed"
  report "redeploy"
}

cmd_rollback() {
  local ref=${1:-}
  [[ -z "$ref" ]] && { git log --oneline -10; ask ref "ref to roll back to" ""; [[ -z "$ref" ]] && return 1; }
  confirm "roll back to $ref?" || return 1
  git checkout "$ref" && dc up -d --build && ok "rolled back to $ref" || fail "rollback failed"
  report "rollback"
}

backup_db() {
  local tag=${1:-manual}
  if ! dc ps --status running --services 2>/dev/null | grep -qx postgres; then
    warn "postgres not running — backup skipped"
    return 1
  fi
  local f="backups/lemail-${tag}-$(date +%Y%m%d-%H%M%S).sql.gz"
  mkdir -p backups
  ( set -o pipefail; dc exec -T postgres pg_dump -U "${POSTGRES_USER:-lemail}" "${POSTGRES_DB:-lemail}" | gzip > "$f" )
  [[ -s "$f" ]] || { rm -f "$f"; return 1; }
  echo "$f"
}

# Find running/all traefik containers; echoes "name|state|networks" lines.
traefik_containers() {
  docker ps -a --format '{{.Names}}' | grep -i traefik | while read -r c; do
    local st nets
    st=$(docker inspect "$c" --format '{{.State.Status}}' 2>/dev/null)
    nets=$(docker inspect "$c" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' 2>/dev/null)
    echo "$c|$st|$nets"
  done
}

set_traefik_mode() { # bridge|host|none
  TRAEFIK_MODE="$1"; env_set TRAEFIK_MODE "$1"
  state_set TRAEFIK_MODE "$1"
}

ensure_traefik_network() {
  [[ "${LEMAIL_ENV:-prod}" != "prod" ]] && return 0
  [[ "${TRAEFIK_MODE:-auto}" == "none" ]] && { info "TRAEFIK_MODE=none — skipping"; return 0; }

  local net="${TRAEFIK_NETWORK:-traefik}"
  local proj_net="$(env_get COMPOSE_PROJECT_NAME || echo "${COMPOSE_PROJECT_NAME:-lemail}")_internal"

  # Fast path: already configured + verified
  if [[ "${TRAEFIK_MODE:-auto}" == "host" ]]; then
    ok "TRAEFIK_MODE=host — app reachable via container IP, no shared network needed"
    return 0
  fi
  if [[ "${TRAEFIK_MODE:-auto}" == "bridge" ]] && docker network inspect "$net" >/dev/null 2>&1; then
    ok "traefik network '$net'"; return 0
  fi
  docker network inspect "$net" >/dev/null 2>&1 && { set_traefik_mode bridge; env_set TRAEFIK_DOCKER_NETWORK "$net"; ok "traefik network '$net'"; return 0; }

  warn "external network '$net' not found"

  # ---- detection report ----
  local found; found=$(traefik_containers)
  echo "  ${C_INFO}Traefik detection report:${C_OFF}"
  local host_mode="" nets=""
  if [[ -n "$found" ]]; then
    while IFS='|' read -r c st cnets; do
      info "container '$c' ($st) networks: $cnets"
      [[ " $cnets " == *" host "* ]] && host_mode=1
      [[ -z "$nets" && "$cnets" != *host* ]] && nets="$cnets"
    done <<< "$found"
    local tc; tc=$(echo "$found" | head -1 | cut -d'|' -f1)
    local args; args=$(docker inspect "$tc" --format '{{join .Args " "}} {{join .Config.Cmd " "}}' 2>/dev/null || true)
    local eps resolvers
    eps=$(echo "$args" | tr ' ' '\n' | grep -oE 'entrypoints\.[a-zA-Z0-9_-]+' | sort -u | cut -d. -f2 | tr '\n' ' ')
    resolvers=$(echo "$args" | tr ' ' '\n' | grep -oE 'certificatesresolvers\.[a-zA-Z0-9_-]+' | sort -u | cut -d. -f2 | tr '\n' ' ')
    info "mode: $([[ -n "$host_mode" ]] && echo 'HOST networking' || echo 'bridge networking') · entrypoints: ${eps:-unknown} · cert resolvers: ${resolvers:-unknown}"
    [[ -n "$eps" && " $eps " != *" ${TRAEFIK_ENTRYPOINT:-websecure} "* ]] && \
      warn "your Traefik has no '${TRAEFIK_ENTRYPOINT:-websecure}' entrypoint — set TRAEFIK_ENTRYPOINT=${eps%% *} via config set"
    [[ -n "$resolvers" && " $resolvers " != *" ${TRAEFIK_CERTRESOLVER:-letsencrypt} "* ]] && \
      warn "cert resolver '${TRAEFIK_CERTRESOLVER:-letsencrypt}' not found — set TRAEFIK_CERTRESOLVER=${resolvers%% *} via config set"
  else
    info "no existing Traefik container found"
  fi

  if [[ "${ASSUME_YES:-0}" == "1" ]]; then
    if [[ -n "$host_mode" ]]; then set_traefik_mode host; env_set TRAEFIK_DOCKER_NETWORK "$proj_net"; ok "host mode"; return 0; fi
    if [[ -n "$nets" ]]; then local n; n=$(echo "$nets" | awk '{print $1}'); set_traefik_mode bridge; env_set TRAEFIK_NETWORK "$n"; env_set TRAEFIK_DOCKER_NETWORK "$n"; ok "bridge '$n'"; return 0; fi
    docker network create "$net" >/dev/null && set_traefik_mode bridge && ok "network '$net' created" && return 0
  fi

  echo "  how to proceed:"
  if [[ -n "$host_mode" ]]; then
    echo "   1) USE existing host-mode Traefik — app gets labels only, reachable via container IP (recommended)"
    echo "   2) join a specific bridge network instead"
    echo "   3) INSTALL a second Traefik (bundled stack — 80/443 conflict risk)"
    echo "   4) deploy WITHOUT Traefik — host port ${APP_PORT:-5678}, no auto-HTTPS"
    local c; ask c "choice" "1"
    case "$c" in
      1) confirm "use host-mode Traefik for $(site_url)?" && { set_traefik_mode host; env_set TRAEFIK_DOCKER_NETWORK "$proj_net"; ok "TRAEFIK_MODE=host"; } || return 1 ;;
      2) ask net "shared network name" ""; set_traefik_mode bridge; env_set TRAEFIK_NETWORK "$net"; env_set TRAEFIK_DOCKER_NETWORK "$net" ;;
      3) traefik_install ;;
      4) confirm "deploy WITHOUT Traefik (http only on :${APP_PORT:-5678})?" && set_traefik_mode none || return 1 ;;
    esac
  else
    echo "   1) join an existing Traefik bridge network${nets:+ (detected: $nets)}"
    echo "   2) INSTALL Traefik — bundled stack (80/443, Let's Encrypt, docker provider)${found:+ — a container already exists, will show details first}"
    echo "   3) create an empty network named '$net' (attach your own Traefik later)"
    echo "   4) deploy WITHOUT Traefik — host port ${APP_PORT:-5678}, no auto-HTTPS"
    local c; ask c "choice" "$([[ -n "$nets" ]] && echo 1 || echo 2)"
    case "$c" in
      1) local detected; detected=$(echo "$nets" | awk '{print $1}')
         ask net "traefik network name" "${detected:-$net}"
         set_traefik_mode bridge; env_set TRAEFIK_NETWORK "$net"; env_set TRAEFIK_DOCKER_NETWORK "$net"; ok "TRAEFIK_NETWORK=$net" ;;
      2) traefik_install ;;
      3) confirm "create empty network '$net'?" && docker network create "$net" >/dev/null \
           && { set_traefik_mode bridge; env_set TRAEFIK_DOCKER_NETWORK "$net"; ok "network '$net' created"; } || fail "could not create network" ;;
      4) confirm "deploy WITHOUT Traefik (http only on :${APP_PORT:-5678})?" && set_traefik_mode none || return 1 ;;
    esac
  fi
}

traefik_install() {
  local net="${TRAEFIK_NETWORK:-traefik}"

  # ---- never recreate an existing Traefik ----
  local found; found=$(traefik_containers)
  if [[ -n "$found" ]]; then
    echo "  ${C_WARN}Traefik is already installed on this host:${C_OFF}"
    echo "$found" | while IFS='|' read -r c st nets; do
      info "'$c' ($st) networks: $nets"
    done
    if confirm "reuse the existing Traefik (recommended)?"; then
      local existing; existing=$(echo "$found" | head -1 | cut -d'|' -f3 | awk '{print $1}')
      local proj_net="$(env_get COMPOSE_PROJECT_NAME || echo "${COMPOSE_PROJECT_NAME:-lemail}")_internal"
      if [[ "$existing" == "host" ]]; then
        set_traefik_mode host; env_set TRAEFIK_DOCKER_NETWORK "$proj_net"
        ok "existing Traefik is host-networked — labels only, reachable via container IP"
      elif [[ -n "$existing" ]]; then
        set_traefik_mode bridge; env_set TRAEFIK_NETWORK "$existing"; TRAEFIK_NETWORK="$existing"
        env_set TRAEFIK_DOCKER_NETWORK "$existing"
        ok "using its network '$existing'"
      else
        docker network inspect "$net" >/dev/null 2>&1 || docker network create "$net" >/dev/null
        set_traefik_mode bridge; env_set TRAEFIK_DOCKER_NETWORK "$net"
        ok "network '$net' ready"
      fi
      return 0
    fi
    confirm "install a SECOND Traefik instance anyway (ports 80/443 conflict risk)?" || { warn "aborted"; return 1; }
  fi

  # ---- show the plan + get approval ----
  echo "  ${C_INFO}will install:${C_OFF}"
  info "traefik:v3 container 'traefik' on ports 80+443"
  info "shared docker network '$net'"
  info "Let's Encrypt (TLS challenge) → $(site_domains | sed 's/ / , /g')"
  confirm "proceed with Traefik install?" || { warn "aborted"; return 1; }

  step "creating shared network '$net'"
  docker network inspect "$net" >/dev/null 2>&1 || docker network create "$net" >/dev/null
  ok "network ready"

  local email="${TRAEFIK_EMAIL:-}"
  ask email "email for Let's Encrypt expiry notices" "$email"
  [[ -z "$email" ]] && { fail "TRAEFIK_EMAIL required"; return 1; }
  env_set TRAEFIK_EMAIL "$email"; TRAEFIK_EMAIL="$email"

  step "starting Traefik (ports 80/443)"
  docker compose -f ops/traefik/docker-compose.traefik.yml --env-file .env up -d \
    && ok "traefik running" || fail "traefik failed to start"
  set_traefik_mode bridge
  env_set TRAEFIK_DOCKER_NETWORK "$net"
  sleep 2
  docker ps --format '{{.Names}} {{.Status}}' | grep -i traefik || true
}

traefik_status() {
  step "traefik container"
  docker ps -a --format '  {{.Names}}  {{.Status}}  {{.Ports}}' | grep -i traefik || warn "no traefik container"
  step "network '${TRAEFIK_NETWORK:-traefik}'"
  docker network inspect "${TRAEFIK_NETWORK:-traefik}" --format '  containers: {{range $k,$v := .Containers}}{{$v.Name}} {{end}}' 2>/dev/null || warn "network missing"
  step "recent ACME log"
  docker logs traefik --tail 8 2>/dev/null | grep -i 'acme\|cert\|error' || info "no acme lines yet"
}

cmd_backup() { step "backing up"; local f; f=$(backup_db manual) && ok "backup → $f" || fail "backup failed"; report "backup"; }
cmd_restore() {
  local f=${1:-}; [[ -z "$f" ]] && { ls -t backups/*.sql.gz 2>/dev/null | head -5; ask f "backup file" ""; }
  [[ -z "$f" || ! -f "$f" ]] && { fail "file not found"; report "restore"; return 1; }
  confirm "RESTORE $f — overwrites current data?" || return 1
  step "restoring"
  gunzip -c "$f" | dc exec -T postgres psql -U "${POSTGRES_USER:-lemail}" "${POSTGRES_DB:-lemail}" >/dev/null && ok "restored" || fail "restore failed"
  report "restore"
}

cmd_status() {
  step "containers"; dc ps; ok "listed"
  step "app status"; app_cli status 2>/dev/null && ok "app reachable" || warn "app not reachable"
  step "resources"; docker stats --no-stream --format "  {{.Name}}  cpu={{.CPUPerc}} mem={{.MemUsage}}" 2>/dev/null | head -8 || true
  step "disk"; df -h . | tail -1 | awk '{print "  "$4" free of "$2" ("$5" used)"}'
  step "last backup"; ls -t backups/*.sql.gz 2>/dev/null | head -1 | sed 's/^/  /' || info "none"
  step "version"; info "git: $(git rev-parse --short HEAD 2>/dev/null)  image: $(docker images -q ${COMPOSE_PROJECT_NAME:-lemail}-app 2>/dev/null | head -1)"
  report "status"
}

cmd_logs() { dc logs "${@:---tail=100}" app; }
cmd_doctor() {
  step "env"; [[ -f .env ]] && ok ".env present" || fail ".env missing"
  for k in APP_SECRET POSTGRES_PASSWORD DATABASE_URL TRAEFIK_HOST; do
    [[ -n "$(env_get $k)" ]] && ok "$k set" || warn "$k unset"
  done
  step "containers"; dc ps --format "  {{.Name}} {{.Status}}"
  step "port"; local p; p=$(env_get APP_PORT); [[ -n "$p" ]] && info "configured: $p" || warn "no port configured"
  step "app health"; app_cli status >/dev/null 2>&1 && ok "app healthy" || warn "app unreachable"
  step "traefik network"; docker network inspect "${TRAEFIK_NETWORK:-traefik}" >/dev/null 2>&1 && ok "network '${TRAEFIK_NETWORK:-traefik}' exists" || warn "traefik network missing"
  report "doctor"
}

cmd_ssl() { # ssl status
  step "traefik/cert status"
  docker logs "$(docker ps -qf name=traefik | head -1)" --tail 20 2>/dev/null | grep -i "cert\|acme" || info "no cert log lines (check traefik container)"
  local d; for d in $(site_domains); do
    info "probing $d"
    echo | openssl s_client -connect "$d:443" -servername "$d" 2>/dev/null | openssl x509 -noout -dates -issuer 2>/dev/null || warn "could not probe $d:443"
  done
  report "ssl status"
}

cmd_version() {
  echo "ref:    $(git rev-parse --short HEAD 2>/dev/null) ($(git log -1 --format=%s 2>/dev/null | cut -c1-50))"
  echo "image:  $(docker images ${COMPOSE_PROJECT_NAME:-lemail}-app --format '{{.ID}} {{.CreatedSince}}' | head -1)"
  echo "uptime: $(dc ps app --format '{{.Status}}' 2>/dev/null)"
  echo "url:    $(site_url)"
  report "version"
}

cmd_update() { cmd_pull "${BRANCH:-main}" && cmd_deploy && docker image prune -f >/dev/null && ok "pruned old images"; }

# ---------------- interactive menu ----------------
pause() { read -rp "  ${C_DIM}[enter to continue]${C_OFF} " _ || true; }

pick() { # pick <prompt> <options...> → prints choice index (0-based), empty = back
  local prompt=$1; shift
  local i=0
  for o in "$@"; do printf '  %s%2d)%s %s\n' "$C_INFO" $((++i)) "$C_OFF" "$o" >&2; done
  printf '   %s0)%s back/exit\n' "$C_DIM" "$C_OFF" >&2
  local c; ask c "$prompt" ""
  [[ "$c" =~ ^[0-9]+$ && $c -ge 1 && $c -le $# ]] && echo "$((c-1))" || echo ""
}

menu_lifecycle() {
  local opts=("deploy  (pull + build + migrate + restart)" "redeploy (rebuild current code)" "install (first-time setup)" "build" "pull latest from GitHub" "rollback to a ref" "start" "stop" "restart" "update (pull+deploy+prune)" "version")
  local c; c=$(pick "lifecycle" "${opts[@]}")
  case "$c" in
    0) main deploy ;; 1) main redeploy ;; 2) main install ;; 3) main build ;;
    4) local b; ask b "branch" "main"; main pull "$b" ;;
    5) local r; ask r "git ref" ""; main rollback "$r" ;;
    6) main start ;; 7) main stop ;; 8) main restart ;; 9) main update ;; 10) main version ;;
    *) return ;;
  esac
  pause
}

menu_observe() {
  local opts=("status" "logs (follow)" "doctor" "ssl status" "traefik install/status")
  local c; c=$(pick "observe" "${opts[@]}")
  case "$c" in
    0) main status ;; 1) main logs --follow ;; 2) main doctor ;; 3) main ssl ;;
    4) docker ps --format '{{.Names}}' | grep -qi traefik && main traefik status || main traefik install ;;
    *) return ;;
  esac
  pause
}

menu_users() {
  local opts=("list users" "create user" "reset password" "lock user" "unlock user" "delete user" "access requests" "approve request" "deny request")
  local c; c=$(pick "users" "${opts[@]}")
  local a
  case "$c" in
    0) main user list ;;
    1) ask a "email" ""; main user create "$a" ;;
    2) ask a "email" ""; main user passwd "$a" ;;
    3) ask a "email" ""; main user lock "$a" ;;
    4) ask a "email" ""; main user unlock "$a" ;;
    5) ask a "email" ""; main user delete "$a" ;;
    6) main user requests ;;
    7) ask a "request id" ""; main user approve "$a" ;;
    8) ask a "request id" ""; main user deny "$a" ;;
    *) return ;;
  esac
  pause
}

menu_mail() {
  local opts=("list mailboxes" "add Gmail (OAuth or IMAP)" "add other IMAP" "remove mailbox" "test connection" "sync now" "pause mailbox" "resume mailbox" "sync errors")
  local c; c=$(pick "mailboxes" "${opts[@]}")
  local a
  case "$c" in
    0) main mail list ;;
    1) main mail add gmail ;;
    2) main mail add ;;
    3) ask a "mailbox id" ""; main mail remove "$a" ;;
    4) ask a "mailbox id" ""; main mail test "$a" ;;
    5) ask a "mailbox id (or 'all')" "all"; main mail sync "$a" ;;
    6) ask a "mailbox id" ""; main mail pause "$a" ;;
    7) ask a "mailbox id" ""; main mail resume "$a" ;;
    8) ask a "mailbox id" ""; main mail errors "$a" ;;
    *) return ;;
  esac
  pause
}

menu_ai() {
  local opts=("list providers" "add provider" "remove provider" "make primary" "test provider" "enable AI" "disable AI" "usage stats")
  local c; c=$(pick "ai" "${opts[@]}")
  local a
  case "$c" in
    0) main ai list ;;
    1) ask a "provider (openai|anthropic|gemini|openai_compat)" ""; main ai add "$a" ;;
    2) ask a "provider id" ""; main ai remove "$a" ;;
    3) ask a "provider id" ""; main ai primary "$a" ;;
    4) ask a "provider id" ""; main ai test "$a" ;;
    5) main ai enable ;; 6) main ai disable ;; 7) main ai usage ;;
    *) return ;;
  esac
  pause
}

menu_config() {
  local opts=("show config" "edit .env" "set K=V" "backup now" "restore backup" "shell into app")
  local c; c=$(pick "config & data" "${opts[@]}")
  local a
  case "$c" in
    0) main config show ;; 1) main config edit ;;
    2) ask a "KEY=VALUE" ""; main config set "$a" ;;
    3) main backup ;;
    4) ask a "backup file (blank = latest list)" ""; main restore "$a" ;;
    5) main shell ;;
    *) return ;;
  esac
  pause
}

interactive_menu() {
  while true; do
    echo
    echo "${C_OK}╔══ LEMAIL ADMIN ══╗${C_OFF}  ${C_DIM}$(git rev-parse --short HEAD 2>/dev/null || echo '?') · $(site_url)${C_OFF}"
    local opts=("🚀 deploy & lifecycle" "📊 status & logs" "👤 users & access" "📬 mailboxes" "🤖 AI providers" "⚙️  config & data" "❓ command reference")
    local c; c=$(pick "section" "${opts[@]}")
    case "$c" in
      0) menu_lifecycle ;; 1) menu_observe ;; 2) menu_users ;;
      3) menu_mail ;; 4) menu_ai ;; 5) menu_config ;; 6) usage ;;
      *) echo "bye ✈"; return ;;
    esac
  done
}

usage() {
  cat <<EOF
lemail manage.sh — commands (add --yes to skip prompts)
  interactive: run with no args (or 'menu') for the menu interface

  lifecycle:   install | pull [branch] | build | deploy | redeploy | rollback <ref>
               start | stop | restart | update | version
  observe:     status | logs [args] | doctor | ssl status | traefik install|status
  users:       user list|create <email>|passwd <email>|lock <email>|unlock <email>|delete <email>
               user requests | user approve <id> | user deny <id>
  mail:        mail list | mail add [gmail] | mail remove <id> | mail test <id>
               mail sync <id|all> | mail pause|resume <id> | mail errors <id>
  ai:          ai list | ai add [provider] | ai remove <id> | ai primary <id>
               ai test <id> | ai enable|disable | ai usage
  config/data: config show|edit|set K=V | backup | restore <file> | shell

env: LEMAIL_ENV=dev for local (no Traefik), BRANCH=<branch> to override pull branch
EOF
}

main() {
  local args=(); for a in "$@"; do [[ "$a" == "--yes" || "$a" == "-y" ]] && ASSUME_YES=1 || args+=("$a"); done
  need_env 2>/dev/null || true
  if [[ ${#args[@]} -eq 0 || "${args[0]}" == "menu" ]]; then
    if [[ -t 0 ]]; then interactive_menu; return; fi
    usage; return
  fi
  set -- "${args[@]}"
  case "${1:-help}" in
    install)  cmd_install ;;
    pull)     cmd_pull "${2:-main}"; report "pull" ;;
    build)    cmd_build "${@:2}"; report "build" ;;
    deploy)   cmd_deploy ;;
    redeploy) cmd_redeploy ;;
    rollback) cmd_rollback "${2:-}" ;;
    start)    dc up -d; ok "started"; report "start" ;;
    stop)     dc down; ok "stopped"; report "stop" ;;
    restart)  dc restart; ok "restarted"; report "restart" ;;
    update)   cmd_update ;;
    version)  cmd_version ;;
    status)   cmd_status ;;
    logs)     shift; cmd_logs "$@" ;;
    doctor)   cmd_doctor ;;
    ssl)      cmd_ssl ;;
    traefik)  case "${2:-status}" in install) traefik_install ;; *) traefik_status ;; esac; report "traefik $2" ;;
    backup)   cmd_backup ;;
    restore)  cmd_restore "${2:-}" ;;
    shell)    dc exec app sh ;;
    config)
      case "${2:-show}" in
        show) grep -vE "SECRET|PASSWORD|KEY" .env | sed 's/=.*/=•••/' | grep -v '^#' | grep . || true; grep -E "SECRET|PASSWORD|KEY" .env | sed 's/=.*/=•••masked•••/' ;;
        edit) "${EDITOR:-vi}" .env ;;
        set)  env_set "${3%%=*}" "${3#*=}" && ok "set ${3%%=*}" ;;
      esac ;;
    user)
      case "${2:-list}" in
        list)     app_cli user list ;;
        create)   app_cli user create "${3:-}" ;;
        passwd)   app_cli user passwd "${3:-}" ;;
        lock)     app_cli user lock "${3:-}" ;;
        unlock)   app_cli user unlock "${3:-}" ;;
        delete)   confirm "delete user ${3:-}?" && app_cli user delete "${3:-}" ;;
        requests) app_cli access list ;;
        approve)  app_cli access approve "${3:-}" ;;
        deny)     app_cli access deny "${3:-}" ;;
      esac ; report "user $2" ;;
    mail)
      case "${2:-list}" in
        list)    app_cli mail list ;;
        add)     app_cli mail add-imap "${3:-}" ;;
        remove)  confirm "remove mailbox ${3:-}?" && app_cli mail remove "${3:-}" ;;
        test)    app_cli mail test "${3:-}" ;;
        sync)    app_cli mail sync "${3:-all}" ;;
        pause)   app_cli mail pause "${3:-}" ;;
        resume)  app_cli mail resume "${3:-}" ;;
        errors)  app_cli mail errors "${3:-}" ;;
      esac ; report "mail $2" ;;
    ai)
      case "${2:-list}" in
        list)      app_cli ai list ;;
        add)       app_cli ai add "${3:-}" ;;
        remove)    confirm "remove provider ${3:-}?" && app_cli ai remove "${3:-}" ;;
        primary)   app_cli ai primary "${3:-}" ;;
        test)      app_cli ai test "${3:-}" ;;
        enable)    app_cli ai enable ;;
        disable)   app_cli ai disable ;;
        usage)     app_cli ai usage ;;
      esac ; report "ai $2" ;;
    help|*) usage ;;
  esac
}
main "$@"
