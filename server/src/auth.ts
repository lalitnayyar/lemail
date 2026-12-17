import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from './config';
import { query } from './db';

export interface AuthedRequest extends Request {
  user?: { id: number; email: string; isAdmin: boolean };
}

const COOKIE = 'lemail_token';
const secret = () => config.appSecret || 'insecure-dev-key';

export function signToken(userId: number): string {
  return jwt.sign({ uid: userId }, secret(), { expiresIn: '7d' });
}

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    maxAge: 7 * 24 * 3600 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(COOKIE, { path: '/' });
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = readCookie(req, COOKIE) || (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!token) return res.status(401).json({ error: 'unauthorized' });
  try {
    const payload = jwt.verify(token, secret()) as { uid: number };
    const r = await query('SELECT id, email, is_admin, locked FROM users WHERE id=$1', [payload.uid]);
    if (!r.rowCount || r.rows[0].locked) return res.status(401).json({ error: 'unauthorized' });
    req.user = { id: r.rows[0].id, email: r.rows[0].email, isAdmin: r.rows[0].is_admin };
    next();
  } catch {
    return res.status(401).json({ error: 'unauthorized' });
  }
}
