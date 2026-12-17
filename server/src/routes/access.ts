import crypto from 'node:crypto';
import { Router } from 'express';
import { requireAuth } from '../auth';
import { hashPassword } from '../crypto';
import { query } from '../db';

export const accessRouter = Router();

/** Public: request early access. */
accessRouter.post('/request', async (req, res) => {
  const { name, email } = req.body || {};
  if (!name?.trim() || !email?.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return res.status(400).json({ error: 'valid name and email required' });
  }
  const dup = await query(
    `SELECT status FROM access_requests WHERE lower(email)=lower($1) ORDER BY id DESC LIMIT 1`,
    [email]);
  if (dup.rowCount && dup.rows[0].status === 'pending') {
    return res.status(409).json({ error: 'already on the list' });
  }
  if (dup.rowCount && dup.rows[0].status === 'approved') {
    return res.status(409).json({ error: 'already approved — sign in' });
  }
  await query('INSERT INTO access_requests (name, email) VALUES ($1,$2)', [name.trim(), email.trim().toLowerCase()]);
  res.json({ ok: true });
});

// ---- Admin ----
accessRouter.use(requireAuth);

accessRouter.get('/', async (_req, res) => {
  const r = await query(`SELECT id, name, email, status, created_at, reviewed_at
                         FROM access_requests ORDER BY id DESC LIMIT 100`);
  res.json({ requests: r.rows });
});

accessRouter.post('/:id/approve', async (req, res) => {
  const r = await query(`SELECT * FROM access_requests WHERE id=$1 AND status='pending'`, [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'pending request not found' });
  const req0 = r.rows[0];
  const password = crypto.randomBytes(9).toString('base64url'); // ~12 chars
  const u = await query(
    `INSERT INTO users (email, name, password_hash, is_admin) VALUES ($1,$2,$3,false)
     ON CONFLICT (email) DO UPDATE SET name=EXCLUDED.name, locked=false, password_hash=EXCLUDED.password_hash
     RETURNING id`, [req0.email, req0.name, hashPassword(password)]);
  await query(
    `UPDATE access_requests SET status='approved', user_id=$2, reviewed_at=now() WHERE id=$1`,
    [req.params.id, u.rows[0].id]);
  res.json({ ok: true, email: req0.email, oneTimePassword: password });
});

accessRouter.post('/:id/deny', async (req, res) => {
  const r = await query(
    `UPDATE access_requests SET status='denied', reviewed_at=now() WHERE id=$1 AND status='pending'`,
    [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'pending request not found' });
  res.json({ ok: true });
});
