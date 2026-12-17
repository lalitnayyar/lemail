export interface AiProviderRow {
  id: number;
  provider: 'openai' | 'anthropic' | 'gemini' | 'openai_compat';
  label: string;
  base_url: string;
  api_key_enc: string;
  model: string;
  temperature: number;
  max_tokens: number;
  timeout_ms: number;
  retries: number;
  chain_order: number;
  enabled: boolean;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiResult {
  text: string;
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
}

interface CallOpts { messages: ChatMessage[]; apiKey: string; }

async function postJson(url: string, headers: Record<string, string>, body: any, timeoutMs: number) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    return JSON.parse(text);
  } finally {
    clearTimeout(t);
  }
}

async function callOpenAICompat(p: AiProviderRow, o: CallOpts, baseUrl: string): Promise<AiResult> {
  const started = Date.now();
  const data = await postJson(`${baseUrl}/chat/completions`, {
    authorization: `Bearer ${o.apiKey}`,
  }, {
    model: p.model,
    messages: o.messages,
    temperature: p.temperature,
    max_tokens: p.max_tokens,
  }, p.timeout_ms);
  return {
    text: data.choices?.[0]?.message?.content || '',
    provider: p.provider, model: p.model,
    tokensIn: data.usage?.prompt_tokens || 0,
    tokensOut: data.usage?.completion_tokens || 0,
    latencyMs: Date.now() - started,
  };
}

async function callAnthropic(p: AiProviderRow, o: CallOpts): Promise<AiResult> {
  const started = Date.now();
  const system = o.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const msgs = o.messages.filter((m) => m.role !== 'system');
  const data = await postJson('https://api.anthropic.com/v1/messages', {
    'x-api-key': o.apiKey,
    'anthropic-version': '2023-06-01',
  }, {
    model: p.model,
    system: system || undefined,
    messages: msgs,
    temperature: p.temperature,
    max_tokens: p.max_tokens,
  }, p.timeout_ms);
  return {
    text: (data.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join(''),
    provider: 'anthropic', model: p.model,
    tokensIn: data.usage?.input_tokens || 0,
    tokensOut: data.usage?.output_tokens || 0,
    latencyMs: Date.now() - started,
  };
}

async function callGemini(p: AiProviderRow, o: CallOpts): Promise<AiResult> {
  const started = Date.now();
  const system = o.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const contents = o.messages.filter((m) => m.role !== 'system').map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${p.model}:generateContent?key=${encodeURIComponent(o.apiKey)}`;
  const data = await postJson(url, {}, {
    systemInstruction: system ? { parts: [{ text: system }] } : undefined,
    contents,
    generationConfig: { temperature: p.temperature, maxOutputTokens: p.max_tokens },
  }, p.timeout_ms);
  const text = (data.candidates?.[0]?.content?.parts || []).map((x: any) => x.text || '').join('');
  return {
    text,
    provider: 'gemini', model: p.model,
    tokensIn: data.usageMetadata?.promptTokenCount || 0,
    tokensOut: data.usageMetadata?.candidatesTokenCount || 0,
    latencyMs: Date.now() - started,
  };
}

export async function callProvider(p: AiProviderRow, apiKey: string, messages: ChatMessage[]): Promise<AiResult> {
  const o: CallOpts = { messages, apiKey };
  switch (p.provider) {
    case 'openai': return callOpenAICompat(p, o, 'https://api.openai.com/v1');
    case 'openai_compat': return callOpenAICompat(p, o, (p.base_url || 'http://localhost:11434/v1').replace(/\/$/, ''));
    case 'anthropic': return callAnthropic(p, o);
    case 'gemini': return callGemini(p, o);
    default: throw new Error(`unknown provider: ${p.provider}`);
  }
}
