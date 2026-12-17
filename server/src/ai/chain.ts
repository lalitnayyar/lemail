import { decryptJson } from '../crypto';
import { query } from '../db';
import { AiResult, AiProviderRow, callProvider, ChatMessage } from './providers';

export async function aiEnabled(): Promise<boolean> {
  const r = await query(`SELECT value FROM settings WHERE key='ai_enabled'`);
  return r.rowCount ? !!r.rows[0].value : true; // default on
}

/** Run the configured primary → fallback chain; throws if all providers fail. */
export async function runChain(messages: ChatMessage[], feature: string): Promise<AiResult | null> {
  if (!(await aiEnabled())) return null;
  const r = await query<AiProviderRow>(
    'SELECT * FROM ai_providers WHERE enabled=true ORDER BY chain_order ASC');
  if (!r.rowCount) return null;

  const errors: string[] = [];
  for (const p of r.rows) {
    const apiKey = p.api_key_enc ? safeDecrypt(p.api_key_enc) : '';
    for (let attempt = 0; attempt <= (p.retries || 0); attempt++) {
      try {
        const res = await callProvider(p, apiKey, messages);
        await recordUsage(p, feature, res, true);
        return res;
      } catch (e: any) {
        const msg = e?.message || String(e);
        errors.push(`${p.label}: ${msg}`);
        await recordUsage(p, feature, { tokensIn: 0, tokensOut: 0, latencyMs: 0 } as AiResult, false);
      }
    }
  }
  throw new Error(`all AI providers failed — ${errors.join(' | ')}`);
}

function safeDecrypt(s: string): string {
  try { return decryptJson<string>(s); } catch { return ''; }
}

async function recordUsage(p: AiProviderRow, feature: string, res: AiResult, ok: boolean) {
  await query(
    'INSERT INTO ai_usage (provider_id, provider, model, feature, tokens_in, tokens_out, latency_ms, ok) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [p.id, p.provider, res.model || p.model, feature, res.tokensIn, res.tokensOut, res.latencyMs, ok]
  ).catch(() => {});
}
