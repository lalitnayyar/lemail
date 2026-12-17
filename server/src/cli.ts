/**
 * Lemail admin CLI — invoked by manage.sh inside the app container:
 *   node dist/cli.js <group> <command> [args]
 * Groups: user | mail | ai | access | status | migrate
 */
import readline from 'node:readline';
import crypto from 'node:crypto';
import { migrate, pool, query } from './db';
import { hashPassword } from './crypto';
import { encryptJson } from './crypto';
import { syncMailbox } from './mail/syncEngine';
import { testImap } from './mail/imapSync';
import { testGmailApi } from './mail/gmailSync';
import { decryptJson } from './crypto';
import { callProvider } from './ai/providers';

const args = process.argv.slice(2);
const out = (x: any) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2));
const die = (msg: string): never => { console.error(`error: ${msg}`); process.exit(1); };

let rl: readline.Interface | null = null;
let stdinLines: string[] | null = null;
let stdinIdx = 0;

async function readAllStdin(): Promise<string[]> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8').split('\n').map((s) => s.replace(/\r$/, ''));
}

async function prompt(q: string, hidden = false): Promise<string> {
  process.stdout.write(q);
  if (!(process.stdin as any).isTTY) {
    // Non-interactive (pipe/heredoc via manage.sh exec -T): read lines directly.
    if (!stdinLines) stdinLines = await readAllStdin();
    return stdinLines[stdinIdx++] ?? '';
  }
  if (hidden) {
    return new Promise((resolve) => {
      const stdin = process.stdin;
      let buf = '';
      const onData = (c: Buffer) => {
        const s = c.toString();
        if (s === '\n' || s === '\r') {
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(buf);
        } else buf += s;
      };
      stdin.on('data', onData);
    });
  }
  rl ??= readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl!.question('', resolve));
}

async function main() {
  const [group, cmd, ...rest] = args;
  await migrate();

  switch (`${group || ''}:${cmd || ''}`) {
    // ---------- status ----------
    case 'status:': {
      const [u, m, a, msgs] = await Promise.all([
        query('SELECT count(*)::int n FROM users'),
        query(`SELECT id,name,type,email,status,enabled,last_sync_at FROM mailboxes ORDER BY id`),
        query('SELECT id,provider,label,model,chain_order,enabled FROM ai_providers ORDER BY chain_order'),
        query('SELECT count(*)::int n, count(*) FILTER (WHERE NOT is_read)::int unread FROM messages'),
      ]);
      out({ users: u.rows[0].n, messages: msgs.rows[0], mailboxes: m.rows, aiProviders: a.rows });
      break;
    }
    case 'migrate:': case ':migrate': {
      console.log('migrations applied');
      break;
    }

    // ---------- users ----------
    case 'user:list': {
      const r = await query('SELECT id,email,name,is_admin,locked,created_at FROM users ORDER BY id');
      out(r.rows); break;
    }
    case 'user:create': {
      const email = rest[0] || await prompt('email: ');
      const name = rest[1] || await prompt('name (optional): ');
      const pass = process.env.CLI_PASSWORD || await prompt('password (min 8): ', true);
      if (!email || pass.length < 8) die('email required and password must be 8+ chars');
      const r = await query(
        'INSERT INTO users (email,name,password_hash) VALUES ($1,$2,$3) RETURNING id,email',
        [email.toLowerCase(), name, hashPassword(pass)]);
      out(r.rows[0]); break;
    }
    case 'user:passwd': {
      const email = rest[0] || die('usage: user passwd <email>');
      const pass = process.env.CLI_PASSWORD || await prompt('new password (min 8): ', true);
      if (pass.length < 8) die('password must be 8+ chars');
      const r = await query('UPDATE users SET password_hash=$2 WHERE lower(email)=lower($1) RETURNING id',
        [email, hashPassword(pass)]);
      if (!r.rowCount) die('user not found');
      out('password updated'); break;
    }
    case 'user:lock': case 'user:unlock': {
      const email = rest[0] || die(`usage: user ${cmd} <email>`);
      const r = await query('UPDATE users SET locked=$2 WHERE lower(email)=lower($1) RETURNING id',
        [email, cmd === 'lock']);
      if (!r.rowCount) die('user not found');
      out(`${cmd === 'lock' ? 'locked' : 'unlocked'} ${email}`); break;
    }
    case 'user:delete': {
      const email = rest[0] || die('usage: user delete <email>');
      const r = await query('DELETE FROM users WHERE lower(email)=lower($1) RETURNING id', [email]);
      if (!r.rowCount) die('user not found');
      out(`deleted ${email}`); break;
    }

    // ---------- access requests ----------
    case 'access:list': {
      const r = await query('SELECT id,name,email,status,created_at FROM access_requests ORDER BY id DESC');
      out(r.rows); break;
    }
    case 'access:approve': {
      const id = rest[0] || die('usage: access approve <id>');
      const req = await query(`SELECT * FROM access_requests WHERE id=$1 AND status='pending'`, [id]);
      if (!req.rowCount) die('pending request not found');
      const password = crypto.randomBytes(9).toString('base64url');
      const u = await query(
        `INSERT INTO users (email,name,password_hash,is_admin) VALUES ($1,$2,$3,false)
         ON CONFLICT (email) DO UPDATE SET locked=false,password_hash=EXCLUDED.password_hash RETURNING id`,
        [req.rows[0].email, req.rows[0].name, hashPassword(password)]);
      await query(`UPDATE access_requests SET status='approved',user_id=$2,reviewed_at=now() WHERE id=$1`,
        [id, u.rows[0].id]);
      out({ email: req.rows[0].email, oneTimePassword: password }); break;
    }
    case 'access:deny': {
      const id = rest[0] || die('usage: access deny <id>');
      await query(`UPDATE access_requests SET status='denied',reviewed_at=now() WHERE id=$1`, [id]);
      out('denied'); break;
    }

    // ---------- mailboxes ----------
    case 'mail:list': {
      const r = await query(`
        SELECT m.id,m.name,m.type,m.email,m.status,m.enabled,m.last_sync_at,
          (SELECT count(*)::int FROM messages WHERE mailbox_id=m.id AND NOT is_read) AS unread
        FROM mailboxes m ORDER BY m.id`);
      out(r.rows); break;
    }
    case 'mail:add-imap': {
      const type = rest[0] === 'gmail' ? 'gmail_imap' : 'imap';
      const name = await prompt('display name: ');
      const host = type === 'gmail_imap' ? 'imap.gmail.com' : await prompt('imap host: ');
      const port = parseInt(type === 'gmail_imap' ? '993' : await prompt('port [993]: ') || '993', 10);
      const user = await prompt('username/email: ');
      const password = await prompt('password/app-password: ', true);
      const cfg = { host, port, secure: port === 993, user, password };
      const r = await query(
        `INSERT INTO mailboxes (name,type,email,config_enc) VALUES ($1,$2,$3,$4) RETURNING id,name,email`,
        [name || user, type, user, encryptJson(cfg)]);
      out(r.rows[0]); break;
    }
    case 'mail:remove': {
      const id = rest[0] || die('usage: mail remove <id>');
      const r = await query('DELETE FROM mailboxes WHERE id=$1 RETURNING id', [id]);
      if (!r.rowCount) die('mailbox not found');
      out(`removed mailbox ${id}`); break;
    }
    case 'mail:test': {
      const id = rest[0] || die('usage: mail test <id>');
      const r = await query('SELECT * FROM mailboxes WHERE id=$1', [id]);
      if (!r.rowCount) die('mailbox not found');
      const mb = r.rows[0];
      const cfg = decryptJson<any>(mb.config_enc);
      out(mb.type === 'gmail_api' ? await testGmailApi(cfg) : await testImap(cfg)); break;
    }
    case 'mail:sync': {
      const target = rest[0] || 'all';
      const ids = target === 'all'
        ? (await query('SELECT id FROM mailboxes WHERE enabled=true')).rows.map((x: any) => x.id)
        : [parseInt(target, 10)];
      for (const id of ids) {
        const n = await syncMailbox(id);
        console.log(`mailbox ${id}: ${n >= 0 ? `${n} new` : 'failed'}`);
      }
      break;
    }
    case 'mail:pause': case 'mail:resume': {
      const id = rest[0] || die(`usage: mail ${cmd} <id>`);
      const enable = cmd === 'resume';
      await query('UPDATE mailboxes SET enabled=$2,status=$3 WHERE id=$1',
        [id, enable, enable ? 'pending' : 'paused']);
      out(`${cmd}d mailbox ${id}`); break;
    }
    case 'mail:errors': {
      const id = rest[0] || die('usage: mail errors <id>');
      const r = await query(
        'SELECT level,message,created_at FROM sync_log WHERE mailbox_id=$1 ORDER BY id DESC LIMIT 20', [id]);
      out(r.rows); break;
    }

    // ---------- AI ----------
    case 'ai:list': {
      const r = await query('SELECT id,provider,label,model,chain_order,enabled,base_url FROM ai_providers ORDER BY chain_order');
      out(r.rows); break;
    }
    case 'ai:add': {
      const provider = rest[0] || await prompt('provider (openai|anthropic|gemini|openai_compat): ');
      const apiKey = await prompt('api key (blank for local): ', true);
      const baseUrl = provider === 'openai_compat' ? await prompt('base url [http://localhost:11434/v1]: ') : '';
      const model = await prompt('model: ');
      const order = (await query('SELECT coalesce(max(chain_order),0)+1 n FROM ai_providers')).rows[0].n;
      const r = await query(
        `INSERT INTO ai_providers (provider,label,base_url,api_key_enc,model,chain_order)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,provider,model`,
        [provider, provider, baseUrl || '', apiKey ? encryptJson(apiKey) : '', model, order]);
      out(r.rows[0]); break;
    }
    case 'ai:remove': {
      const id = rest[0] || die('usage: ai remove <id>');
      await query('DELETE FROM ai_providers WHERE id=$1', [id]);
      out(`removed provider ${id}`); break;
    }
    case 'ai:primary': {
      const id = rest[0] || die('usage: ai primary <id>');
      await query('UPDATE ai_providers SET chain_order=chain_order+1 WHERE chain_order=1');
      await query('UPDATE ai_providers SET chain_order=1 WHERE id=$1', [id]);
      out(`provider ${id} is now primary`); break;
    }
    case 'ai:test': {
      const id = rest[0] || die('usage: ai test <id>');
      const r = await query('SELECT * FROM ai_providers WHERE id=$1', [id]);
      if (!r.rowCount) die('provider not found');
      const p = r.rows[0];
      const key = p.api_key_enc ? decryptJson<string>(p.api_key_enc) : '';
      try {
        const res = await callProvider(p, key, [{ role: 'user', content: 'Reply with exactly: OK' }]);
        out({ ok: true, latencyMs: res.latencyMs, reply: res.text.slice(0, 100) });
      } catch (e: any) { die(e?.message || String(e)); }
      break;
    }
    case 'ai:enable': case 'ai:disable': {
      await query(`INSERT INTO settings (key,value) VALUES ('ai_enabled',$1)
                   ON CONFLICT (key) DO UPDATE SET value=$1`, [JSON.stringify(cmd === 'enable')]);
      out(`AI ${cmd}d`); break;
    }
    case 'ai:usage': {
      const r = await query(`SELECT provider,model,count(*)::int calls,sum(tokens_in)::int tokens_in,
        sum(tokens_out)::int tokens_out FROM ai_usage GROUP BY provider,model`);
      out(r.rows); break;
    }

    default:
      console.log(`lemail cli — groups: status | migrate | user | access | mail | ai
  user:    list | create <email> [name] | passwd <email> | lock|unlock <email> | delete <email>
  access:  list | approve <id> | deny <id>
  mail:    list | add-imap [gmail] | remove <id> | test <id> | sync <id|all> | pause|resume <id> | errors <id>
  ai:      list | add [provider] | remove <id> | primary <id> | test <id> | enable|disable | usage`);
      process.exit(group ? 1 : 0);
  }
}

main()
  .catch((e) => die(e?.message || String(e)))
  .finally(() => { rl?.close(); pool.end(); });
