import express from 'express';
import path from 'node:path';
import { config } from './config';
import { migrate } from './db';
import { startSyncEngine } from './mail/syncEngine';
import { accessRouter } from './routes/access';
import { aiRouter } from './routes/ai';
import { authRouter } from './routes/auth';
import { chatRouter } from './routes/chat';
import { mailboxesRouter } from './routes/mailboxes';
import { filtersRouter, messagesRouter } from './routes/messages';
import { settingsRouter } from './routes/settings';

const app = express();
app.use(express.json({ limit: '2mb' }));
app.disable('x-powered-by');

app.get('/api/health', (_req, res) => res.json({ ok: true, ts: Date.now() }));

app.use('/api/auth', authRouter);
app.use('/api/access', accessRouter);
app.use('/api/mailboxes', mailboxesRouter);
app.use('/api/messages', messagesRouter);
app.use('/api/filters', filtersRouter);
app.use('/api/ai', aiRouter);
app.use('/api/chat', chatRouter);
app.use('/api/settings', settingsRouter);

app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));

// Static frontend (SPA)
const webDist = path.resolve(__dirname, config.webDist);
app.use(express.static(webDist));
app.get('*', (_req, res) => res.sendFile(path.join(webDist, 'index.html')));

async function main() {
  await migrate();
  app.listen(config.port, () => console.log(`[lemail] listening on :${config.port}`));
  startSyncEngine().catch((e) => console.error('[sync] engine failed to start:', e));
}

main().catch((e) => {
  console.error('fatal:', e);
  process.exit(1);
});
