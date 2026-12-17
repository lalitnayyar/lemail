import { Router } from 'express';
import { AuthedRequest, clearAuthCookie, requireAuth, setAuthCookie, signToken } from '../auth';
import { hashPassword, verifyPassword } from '../crypto';
import { query } from '../db';

export const authRouter = Router();

authRouter.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email and password required' });
  const r = await query('SELECT * FROM users WHERE lower(email)=lower($1)', [email]);
  const u = r.rows[0];
  if (!u || u.locked || !verifyPassword(password, u.password_hash)) {
    return res.status(401).json({ error: 'invalid credentials' });
  }
  setAuthCookie(res, signToken(u.id));
  res.json({ user: { id: u.id, email: u.email, name: u.name, isAdmin: u.is_admin } });
});

authRouter.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

authRouter.post('/password', requireAuth, async (req: AuthedRequest, res) => {
  const { current, next } = req.body || {};
  if (!next || next.length < 8) return res.status(400).json({ error: 'new password must be 8+ chars' });
  const r = await query('SELECT password_hash FROM users WHERE id=$1', [req.user!.id]);
  if (!verifyPassword(current || '', r.rows[0].password_hash)) {
    return res.status(401).json({ error: 'current password incorrect' });
  }
  await query('UPDATE users SET password_hash=$2 WHERE id=$1', [req.user!.id, hashPassword(next)]);
  res.json({ ok: true });
});

/** Has any user been created? Used by the frontend to show first-run setup. */
authRouter.get('/bootstrap', async (_req, res) => {
  const r = await query('SELECT count(*)::int AS n FROM users');
  res.json({ needsSetup: r.rows[0].n === 0 });
});

authRouter.post('/bootstrap', async (req, res) => {
  const r = await query('SELECT count(*)::int AS n FROM users');
  if (r.rows[0].n > 0) return res.status(403).json({ error: 'already initialized' });
  const { email, password, name } = req.body || {};
  if (!email || !password || password.length < 8) {
    return res.status(400).json({ error: 'email + password (8+ chars) required' });
  }
  const ins = await query(
    'INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) RETURNING id, email, name',
    [email, name || '', hashPassword(password)]);
  const u = ins.rows[0];
  setAuthCookie(res, signToken(u.id));
  res.json({ user: { id: u.id, email: u.email, name: u.name, isAdmin: true } });
});
