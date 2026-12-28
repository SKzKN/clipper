// Zhorts AI editor, server side. API keys never reach the browser.
// Every request is billed in credits: real API cost × CREDIT_MARGIN, where 1 credit = $0.01 to the user
// (so at 30× one credit covers $0.00033 of API cost). See supabase/migrations/0002_credits.sql.
// Speech to text has its own, lower margin (SPEECH_CREDIT_MARGIN), and an answer that can't be used costs the user nothing.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   DEEPSEEK_API_KEY    — DeepSeek (default provider)
//   DEEPSEEK_MODEL      — default "deepseek-flash"
//   CREDIT_MARGIN       — default 30
//   PRO_MODELS          — comma-separated: the strong models behind Zhorts Pro and Max, which may also draw a video from
//                         scratch (task "draw"); default below. They are allowed without being in OPENROUTER_MODELS.
//   PAID_MODELS         — comma-separated: the ones of them that need a paid plan (Zhorts Max), default claude-opus-5.6
//   PRO_CREDIT_MARGIN   — for everything those models do, default 3
//   PRO_MAX_OUTPUT      — their longest answer, in tokens, default 10000
//   DRAW_MAX_OUTPUT     — the longest answer when they draw a video, default 16000 (what they think counts too)
//   WORKER_SECONDS      — how long Supabase lets one worker live, default 400 (paid plans; 150 on the free one)
//   SPEECH_CREDIT_MARGIN — for transcribing, default 5 (js/transcribe.js estimates with the same number)
//   DEEPSEEK_ASR_USD_PER_HOUR — speech-to-text price, default 0.116 (list price)
//   RUNPOD_API_KEY, RUNPOD_ESTONIAN_ENDPOINT — Estonian speech to text on our own server (server/estonian-speech).
//                         Without them Estonian is transcribed in the user's browser.
//   ESTONIAN_ASR_USD_PER_HOUR — what an hour of Estonian speech is billed as, default the same as DeepSeek's
//   AI_PROVIDER         — "deepseek" (default) or "anthropic"
//   ANTHROPIC_API_KEY, ANTHROPIC_INPUT_USD_PER_M, ANTHROPIC_OUTPUT_USD_PER_M — only for AI_PROVIDER=anthropic
//   OPENROUTER_API_KEY  — OpenRouter (optional): lets a request name a model, e.g. a GPT editor or a vision model
//   OPENROUTER_MODELS   — comma-separated allowlist of model ids a request may name (default below)
// Provided by Supabase: SUPABASE_URL, and a secret key (SUPABASE_SECRET_KEYS / SUPABASE_SERVICE_ROLE_KEY)
// used only to hold and settle credits.
// Deploy with "Verify JWT with legacy secret" OFF: the caller is checked below with auth.getUser.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-zhorts-action',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const OPS = ['generate', 'set_style', 'set_aspect', 'update_scene', 'add_scene', 'remove_scene', 'duplicate_scene', 'move_scene', 'pacing', 'set_duration', 'captions', 'music', 'look', 'transitions', 'add_title', 'remove_titles', 'color', 'use_media', 'clip_ranges', 'rename', 'graphics', 'remove_graphics', 'fix_caption', 'brand'];
// the app validates every op itself, so new op names from a newer app pass through without a redeploy
const OP_NAME = /^[a-z_]{2,30}$/;
const PROVIDER = (Deno.env.get('AI_PROVIDER') || 'deepseek').toLowerCase();
const DEEPSEEK_MODEL = Deno.env.get('DEEPSEEK_MODEL') || 'deepseek-flash';
const MARGIN = Number(Deno.env.get('CREDIT_MARGIN') || 30);
const CREDITS_PER_USD = 100; // 1 credit = $0.01 charged to the user
const MAX_OUTPUT = 6000;
// The strong models cost 20 to 100 times what the others do, so they have a margin of their own.
const PRO_MARGIN = Number(Deno.env.get('PRO_CREDIT_MARGIN') || 3);
const PRO_MODELS = (Deno.env.get('PRO_MODELS') || 'openai/gpt-6.2-sol,anthropic/claude-sonnet-5.6,anthropic/claude-opus-5.6').split(',').map(x => x.trim()).filter(Boolean);
const PAID_MODELS = (Deno.env.get('PAID_MODELS') ?? 'anthropic/claude-opus-5.6').split(',').map(x => x.trim()).filter(Boolean);
const PRO_MAX_OUTPUT = Number(Deno.env.get('PRO_MAX_OUTPUT') || 10000);
const DRAW_MAX_OUTPUT = Number(Deno.env.get('DRAW_MAX_OUTPUT') || 16000);
const DRAW_USUAL_OUTPUT = 9000, PRO_USUAL_OUTPUT = 2500; // tokens a drawing, and any other answer of a strong model, comes to as a rule
// ms one call to a model may take. Supabase ends a request that has sent nothing back after 150 s: only a drawing, whose connection
// is kept open (see slowly), may take longer than that.
const LONGEST = 135_000, LONGEST_DRAW = 240_000;
// Supabase also ends the whole worker, with everything it is doing, WORKER_SECONDS after it started (400 on a paid plan, 150 on the
// free one), and one worker serves many requests. So a drawing stops a little before that, gives its credits back and is made again
// by a fresh worker. What is lost all the same is noticed by its beat (see once).
const BORN = Date.now(), LIFE = Number(Deno.env.get('WORKER_SECONDS') || 400) * 1000;
const lifeLeft = () => BORN + LIFE - 8000 - Date.now();
const BEAT = 6000, NO_BEAT = 25_000; // the same 25 s as in release_lost (migration 0009)
const GONE = 'The connection was lost. Try again.'; // the app knows these words, and asks again with a new number (js/cloud.js)

// ---------------------------------------------------------------- API prices (USD per 1M tokens, peak)
// DeepSeek halves these off-peak; peak = 01:00–04:00 and 06:00–10:00 UTC, Monday–Friday.
const DEEPSEEK_PRICES: Record<string, { hit: number; miss: number; out: number }> = {
  'deepseek-flash': { hit: 0.006, miss: 0.3, out: 1.2 },
  'deepseek-v4-pro': { hit: 0.044, miss: 1.32, out: 3.96 },
};
function deepseekPeak(d = new Date()) {
  const day = d.getUTCDay(), h = d.getUTCHours();
  return day >= 1 && day <= 5 && ((h >= 1 && h < 4) || (h >= 6 && h < 10));
}
function deepseekRates(model: string, d = new Date()) {
  const p = DEEPSEEK_PRICES[model] || DEEPSEEK_PRICES['deepseek-flash'];
  const f = deepseekPeak(d) ? 1 : 0.5;
  return { hit: p.hit * f, miss: p.miss * f, out: p.out * f };
}
const toCredits = (usd: number, margin = MARGIN) => Math.round(usd * margin * CREDITS_PER_USD * 10000) / 10000;

type Block = { type: string; text?: string; source?: { data?: string; media_type?: string } };
type Msg = { role: 'user' | 'assistant'; content: string | Block[] };
type Op = { op: string; [k: string]: unknown };
// costUSD: everything the API billed us; goodUSD: the part that gave a usable answer, which is all the user pays for
// finish, thought, tries: for the log only
type Usage = { model: string; input: number; cached: number; output: number; costUSD: number; goodUSD: number; finish?: string; thought?: number; tries?: number };
type Plan = { reply: string; ops: Op[]; usage: Usage; text?: string };

// ---------------------------------------------------------------- the technical log (migration 0008, read with admin_story() and friends)
// One line for every request, under the number the app gave it, so that both sides of a problem can be laid next to each other.
// Never the words of a request or of an answer. A server without the table goes on as before.
const SAFE_ID = /^[\w-]{1,40}$/;
// deno-lint-ignore no-explicit-any
function record(admin: any, userId: string, kind: string, level: 'info' | 'warn' | 'error', data: Record<string, unknown>, request: string | null = null, project: string | null = null): Promise<void> {
  const done = Promise.resolve(admin.rpc('write_log', { p_user: userId, p_source: 'server', p_events: [{ kind, level, request, project, data }] })).then(() => {}, () => {});
  try { if (typeof EdgeRuntime !== 'undefined') EdgeRuntime?.waitUntil(done); } catch { /* not there when run locally */ }
  return done;
}
// What a provider says went wrong, without anything it may have repeated from the request.
function because(status: number, detail: string): string {
  try {
    const j = JSON.parse(detail), e = j.error ?? j;
    return [status, typeof e === 'string' ? e : e?.code, e?.message, e?.metadata?.provider_name].filter(Boolean).join(' ').replace(/"[^"]*("|$)/g, '"…"').slice(0, 200);
  } catch { return `${status}, ${detail.length} characters that are not JSON`; }
}

// Accepts {op, args_json:"{...}"}, {op, args:{...}} or {op, ...fields}; keeps only known ops.
function normalize(raw: unknown): { reply: string; ops: Op[] } {
  const o = (raw && typeof raw === 'object' ? raw : {}) as { reply?: unknown; ops?: unknown };
  const ops: Op[] = [];
  for (const x of Array.isArray(o.ops) ? o.ops : []) {
    if (!x || typeof x !== 'object' || typeof (x as Op).op !== 'string' || !(OPS.includes((x as Op).op) || OP_NAME.test((x as Op).op))) continue;
    const { op, args_json, args, ...rest } = x as Op & { args_json?: unknown; args?: unknown };
    let a: Record<string, unknown> = rest;
    if (typeof args_json === 'string') { try { a = JSON.parse(args_json); } catch { a = {}; } }
    else if (args && typeof args === 'object') a = args as Record<string, unknown>;
    ops.push({ ...a, op });
  }
  return { reply: typeof o.reply === 'string' ? o.reply : '', ops };
}
const textOf = (m: Msg) => typeof m.content === 'string' ? m.content : m.content.filter(b => b.type === 'text').map(b => b.text || '').join('\n');

// ---------------------------------------------------------------- DeepSeek (OpenAI-style API, text only)
const JSON_RULES = `

Output format: respond with a single json object and nothing else, shaped like this example:
{"reply": "Made scene 2's headline punchier.", "ops": [{"op": "update_scene", "args": {"index": 2, "headline": "Start *small*"}}]}
"reply" is one or two friendly sentences for the user; "ops" is the list of operations to apply in order (empty list if you are only asking a question). Each op's "args" holds the fields described above for that operation.`;

async function deepseek(system: string, messages: Msg[], think = false): Promise<Plan> {
  const key = Deno.env.get('DEEPSEEK_API_KEY');
  if (!key) throw Object.assign(new Error('DeepSeek is not set up on the server yet.'), { status: 503 });
  // DeepSeek reads text only: images (drawn markup) are dropped; the markup is still described in the text.
  const chat = [{ role: 'system', content: system + JSON_RULES }, ...messages.map(m => ({ role: m.role, content: textOf(m) }))];
  const call = (thinkingOff: boolean) => {
    const body: Record<string, unknown> = { model: DEEPSEEK_MODEL, messages: chat, response_format: { type: 'json_object' }, max_tokens: MAX_OUTPUT };
    if (thinkingOff) body.thinking = { type: 'disabled' }; // quick edits don't need long reasoning
    return fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  };
  const total: Usage = { model: DEEPSEEK_MODEL, input: 0, cached: 0, output: 0, costUSD: 0, goodUSD: 0 };
  for (let attempt = 0; attempt < 2; attempt++) {
    let res = await call(!think);
    if (res.status === 400) res = await call(false); // in case `thinking` isn't accepted
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('deepseek error', res.status, detail.slice(0, 500));
      throw Object.assign(new Error(res.status === 401 ? 'The DeepSeek API key was rejected.' : res.status === 402 ? 'The DeepSeek account is out of credit.' : res.status === 429 || res.status === 503 ? 'DeepSeek is busy right now. Try again in a moment.' : 'DeepSeek request failed.'), { why: because(res.status, detail), status: res.status === 401 ? 502 : res.status, usage: total });
    }
    const data = await res.json();
    // the cost is what DeepSeek reports; a blank or broken answer we have to retry is on us
    const u = data.usage || {};
    const cached = u.prompt_cache_hit_tokens ?? 0;
    const input = u.prompt_tokens ?? (cached + (u.prompt_cache_miss_tokens ?? 0));
    const output = u.completion_tokens ?? 0;
    const r = deepseekRates(data.model || DEEPSEEK_MODEL);
    total.model = data.model || DEEPSEEK_MODEL;
    total.input += input; total.cached += cached; total.output += output; total.tries = attempt + 1; total.finish = data.choices?.[0]?.finish_reason;
    const cost = (cached * r.hit + (input - cached) * r.miss + output * r.out) / 1e6;
    total.costUSD += cost;
    const text: string = data.choices?.[0]?.message?.content || '';
    if (text.trim()) {
      try { return { ...normalize(JSON.parse(text)), usage: { ...total, goodUSD: cost } }; } catch { console.error('deepseek returned non-JSON', text.slice(0, 300)); }
    }
    // JSON mode can return blank content now and then: ask once more
  }
  throw Object.assign(new Error('DeepSeek returned an empty answer. Try again.'), { status: 502, usage: total, why: 'empty or not JSON' });
}

// ---------------------------------------------------------------- OpenRouter (one key, many models)
// A request may name a model from the allowlist: another editor (e.g. GPT) or a vision model that looks at frames.
// OpenRouter reports what each call cost (usage.cost, USD); that is what gets billed.
const OPENROUTER_MODELS = (Deno.env.get('OPENROUTER_MODELS') || 'openai/gpt-6-luna,openai/gpt-6-sol,openai/gpt-5.4,qwen/qwen3-vl-30b-a3b-instruct,qwen/qwen3-vl-235b-a22b-instruct,qwen/qwen4-35b-a3b,google/gemma-4-31b-it,meta-llama/llama-4-scout').split(',').map(x => x.trim()).filter(Boolean).concat(PRO_MODELS);
const FALLBACK_RATE = { in: 5, out: 30 }; // USD per 1M tokens, used only when a price can't be looked up
let priceCache: { at: number; map: Record<string, { in: number; out: number }> } | null = null;
async function openrouterRate(model: string) {
  if (!priceCache || Date.now() - priceCache.at > 3600_000) {
    try {
      const r = await fetch('https://openrouter.ai/api/v1/models');
      const map: Record<string, { in: number; out: number }> = {};
      for (const m of (await r.json()).data || []) map[m.id] = { in: Number(m.pricing?.prompt) * 1e6, out: Number(m.pricing?.completion) * 1e6 };
      priceCache = { at: Date.now(), map };
    } catch (e) { console.error('openrouter price list failed', e); }
  }
  const p = priceCache?.map[model];
  return p && p.in >= 0 && p.out >= 0 ? p : FALLBACK_RATE;
}
const imagesIn = (messages: Msg[]) => messages.reduce((n, m) => n + (typeof m.content === 'string' ? 0 : m.content.filter(b => b.type === 'image').length), 0);
const DESCRIBE_OUTPUT = 900;

async function openrouter(model: string, system: string, messages: Msg[], task: string, effort = 'medium'): Promise<Plan> {
  const key = Deno.env.get('OPENROUTER_API_KEY');
  if (!key) throw Object.assign(new Error('OpenRouter is not set up on the server yet.'), { status: 503 });
  const edit = task !== 'describe';
  const chat = [{ role: 'system', content: system + (edit ? JSON_RULES : '') }, ...messages.map(m => ({
    role: m.role,
    content: typeof m.content === 'string' ? m.content : m.content.map(b => b.type === 'image' && b.source?.data
      ? { type: 'image_url', image_url: { url: `data:${b.source.media_type || 'image/jpeg'};base64,${b.source.data}` } }
      : { type: 'text', text: b.text || '' }),
  }))];
  const rate = await openrouterRate(model);
  const total: Usage = { model, input: 0, cached: 0, output: 0, costUSD: 0, goodUSD: 0 };
  // a drawing, and any edit by a strong model, takes long: there is no time for a second attempt, the app asks another model itself
  const long = task === 'draw' || (edit && PRO_MODELS.includes(model));
  const may = task === 'draw' ? LONGEST_DRAW : LONGEST, left = lifeLeft(), short = long && left < may;
  const gone = (e: Error): never => {
    if (short && e.name === 'TimeoutError') { console.error('the worker is at its end', model, left); throw Object.assign(new Error(GONE), { status: 504, usage: total, why: 'the worker was at its end' }); }
    console.error('openrouter gave no answer', model, e.name); throw Object.assign(new Error(e.name === 'TimeoutError' ? 'The model took too long. Try again.' : 'OpenRouter could not be reached. Try again.'), { status: 504, usage: total, why: e.name }); };
  const room = task === 'draw' ? DRAW_MAX_OUTPUT : long ? PRO_MAX_OUTPUT : edit ? MAX_OUTPUT : DESCRIBE_OUTPUT; let cut = false;
  for (let attempt = 0; attempt < (edit && !long ? 2 : 1); attempt++) {
    const body: Record<string, unknown> = { model, messages: chat, max_tokens: room, usage: { include: true } };
    if (edit) body.response_format = { type: 'json_object' };
    // keep the model's private reasoning from eating the whole output allowance (an empty answer is still billed)
    if (edit) body.reasoning = { effort: attempt ? 'low' : effort === 'high' ? 'medium' : 'low' };
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Zhorts' },
      body: JSON.stringify(body),
      ...(long ? { signal: AbortSignal.timeout(Math.max(1, Math.min(may, left))) } : {}),
    }).catch(gone);
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('openrouter error', model, res.status, detail.slice(0, 500));
      throw Object.assign(new Error(res.status === 401 ? 'The OpenRouter API key was rejected.' : res.status === 402 ? 'The OpenRouter account is out of credit.' : res.status === 429 || res.status === 503 ? 'That model is busy right now. Try again in a moment.' : res.status === 404 ? 'That model is not available on OpenRouter.' : 'OpenRouter request failed.'), { why: because(res.status, detail), status: res.status === 401 ? 502 : res.status, usage: total });
    }
    const data = await res.json().catch(gone);
    const u = data.usage || {};
    const input = u.prompt_tokens ?? 0, output = u.completion_tokens ?? 0, cached = u.prompt_tokens_details?.cached_tokens ?? 0;
    total.model = data.model || model;
    total.input += input; total.cached += cached; total.output += output; total.tries = attempt + 1; total.finish = data.choices?.[0]?.native_finish_reason || data.choices?.[0]?.finish_reason; total.thought = (total.thought || 0) + (u.completion_tokens_details?.reasoning_tokens ?? 0);
    const cost = typeof u.cost === 'number' ? u.cost : (input * rate.in + output * rate.out) / 1e6;
    total.costUSD += cost;
    const text: string = data.choices?.[0]?.message?.content || '';
    if (!text.trim()) console.error('openrouter empty answer', model, data.choices?.[0]?.finish_reason, output);
    if (!edit) {
      if (text.trim()) return { reply: '', ops: [], text: text.trim().slice(0, 4000), usage: { ...total, goodUSD: cost } };
      break;
    }
    // Cut off in the middle: OpenRouter can hand that over as whole JSON, with half a drawing in it that does not run.
    const why = data.choices?.[0]; cut = why?.finish_reason === 'length' || /length|max_tokens/i.test(why?.native_finish_reason || '') || output >= room;
    if (cut) console.error('openrouter answer cut off', model, output, 'tokens, of them thought', u.completion_tokens_details?.reasoning_tokens);
    else if (text.trim()) {
      // some models wrap the JSON in a code fence
      const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
      try { return { ...normalize(JSON.parse(cleaned)), usage: { ...total, goodUSD: cost } }; } catch { console.error('openrouter returned non-JSON', model, text.slice(0, 300)); }
    }
  }
  throw Object.assign(new Error(cut ? 'The answer was too long and got cut off. Try again.' : 'The model returned an empty answer. Try again.'), { status: 502, usage: total, why: cut ? 'cut off' : 'empty or not JSON' });
}

// What to put on hold for one request before calling the API (the worst case; for a strong model what it usually comes to),
// and the least someone must have left for it.
async function estimateCredits(system: string, messages: Msg[], model: string | null, task: string): Promise<{ hold: number; least: number }> {
  const chars = system.length + JSON_RULES.length + messages.reduce((n, m) => n + textOf(m).length, 0);
  const few = (usd: number) => { const hold = toCredits(usd); return { hold, least: Math.min(0.5, hold) }; };
  const inTok = Math.ceil(chars / 2.5) + 50 + imagesIn(messages) * 1500; // generous: real text averages 3–4 characters per token
  if (model) {
    const r = await openrouterRate(model), edit = task !== 'describe';
    if (PRO_MODELS.includes(model)) {
      const hold = toCredits((inTok * r.in + (task === 'draw' ? DRAW_USUAL_OUTPUT : edit ? PRO_USUAL_OUTPUT : DESCRIBE_OUTPUT) * r.out) / 1e6, PRO_MARGIN);
      return { hold, least: hold / 2 };
    }
    return few((edit ? 2 : 1) * (inTok * r.in + (edit ? MAX_OUTPUT : DESCRIBE_OUTPUT) * r.out) / 1e6);
  }
  if (PROVIDER === 'anthropic') {
    const { inRate, outRate } = anthropicRates();
    return few((inTok * inRate + 16000 * outRate) / 1e6);
  }
  const p = DEEPSEEK_PRICES[DEEPSEEK_MODEL] || DEEPSEEK_PRICES['deepseek-flash'];
  return few(2 * (inTok * p.miss + MAX_OUTPUT * p.out) / 1e6); // peak prices, room for one retry
}

// ---------------------------------------------------------------- Claude (kept for switching back)
function anthropicRates() {
  const inRate = Number(Deno.env.get('ANTHROPIC_INPUT_USD_PER_M')), outRate = Number(Deno.env.get('ANTHROPIC_OUTPUT_USD_PER_M'));
  if (!(inRate > 0 && outRate > 0)) throw Object.assign(new Error('Set ANTHROPIC_INPUT_USD_PER_M and ANTHROPIC_OUTPUT_USD_PER_M so Claude edits can be billed.'), { status: 503 });
  return { inRate, outRate };
}
async function anthropic(system: string, messages: Msg[], effort: string): Promise<Plan> {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) throw Object.assign(new Error('Claude is not set up on the server yet.'), { status: 503 });
  const { inRate, outRate } = anthropicRates();
  const { default: Anthropic } = await import('npm:@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: key });
  const schema = {
    type: 'object', additionalProperties: false, required: ['reply', 'ops'],
    properties: {
      reply: { type: 'string' },
      ops: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['op', 'args_json'], properties: { op: { type: 'string', enum: OPS }, args_json: { type: 'string' } } } },
    },
  };
  const res = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort, format: { type: 'json_schema', schema } },
    system,
    messages,
  } as never) as { model: string; stop_reason: string; content: Block[]; usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number } };
  const u = res.usage;
  const usage: Usage = { model: res.model, input: u.input_tokens, cached: u.cache_read_input_tokens || 0, output: u.output_tokens, costUSD: (u.input_tokens * inRate + u.output_tokens * outRate) / 1e6, goodUSD: 0 };
  if (res.stop_reason === 'refusal') throw Object.assign(new Error('Claude declined this request.'), { status: 422, usage });
  return { ...normalize(JSON.parse(res.content.filter(b => b.type === 'text').map(b => b.text).join(''))), usage: { ...usage, goodUSD: usage.costUSD } };
}

// ---------------------------------------------------------------- speech to text
// Body: one 16-bit PCM WAV segment (≤ 8 MiB, ≤ 120 s). Billed per started second of audio.
const ASR_USD_PER_HOUR = Number(Deno.env.get('DEEPSEEK_ASR_USD_PER_HOUR') || 0.116);
function wavSeconds(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (b.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let o = 12, byteRate = 0;
  while (o + 8 <= b.length) {
    const id = tag(o), size = v.getUint32(o + 4, true);
    if (id === 'fmt ') byteRate = v.getUint32(o + 16, true);
    if (id === 'data') return byteRate ? Math.min(size, b.length - o - 8) / byteRate : null;
    o += 8 + size + (size & 1);
  }
  return null;
}
type Heard = { seconds?: number; body: Record<string, unknown>; log?: Record<string, unknown> };
type Engine = { ready: boolean; notReady: string; provider: string; model: string; usdPerHour: number; hear: (audio: Uint8Array) => Promise<Heard> };
const fail = (message: string, status = 502, code?: string, why?: string) => Object.assign(new Error(message), { status, code, why, shown: true });

const DEEPSEEK_ASR: Engine = {
  ready: !!Deno.env.get('DEEPSEEK_API_KEY'), notReady: 'DeepSeek is not set up on the server yet.',
  provider: 'deepseek', model: 'deepseek-asr', usdPerHour: ASR_USD_PER_HOUR,
  async hear(audio) {
    const form = new FormData();
    form.append('file', new Blob([audio], { type: 'audio/wav' }), 'speech.wav');
    const res = await fetch('https://api.deepseek.com/v1/tools/asr', { method: 'POST', headers: { Authorization: `Bearer ${Deno.env.get('DEEPSEEK_API_KEY')}` }, body: form });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('deepseek asr error', res.status, detail.slice(0, 300));
      throw res.status === 429 || res.status >= 503 ? fail('DeepSeek is busy right now. Try again in a moment.', res.status === 429 ? 429 : 502, undefined, because(res.status, detail)) : fail('Transcription failed.', 502, undefined, because(res.status, detail));
    }
    const data = await res.json();
    return { seconds: typeof data.duration_ms === 'number' ? data.duration_ms / 1000 : undefined, body: { text: String(data.text || '') } };
  },
};

// TalTech's open Estonian model on a RunPod server that sleeps between clips. Waking it can take longer than one
// request may last: the job is then cancelled (nothing is charged) and the app asks again.
const RUNPOD = Deno.env.get('RUNPOD_API_KEY'), RUNPOD_ET = Deno.env.get('RUNPOD_ESTONIAN_ENDPOINT');
const RUNPOD_URL = Deno.env.get('RUNPOD_URL') || 'https://api.runpod.ai/v2';
const ESTONIAN_ASR: Engine = {
  ready: !!(RUNPOD && RUNPOD_ET), notReady: 'The Estonian speech server is not set up yet.',
  provider: 'runpod', model: 'taltech-whisper-et', usdPerHour: Number(Deno.env.get('ESTONIAN_ASR_USD_PER_HOUR') || ASR_USD_PER_HOUR),
  async hear(audio) {
    const headers = { Authorization: `Bearer ${RUNPOD}`, 'Content-Type': 'application/json' };
    const res = await fetch(`${RUNPOD_URL}/${RUNPOD_ET}/runsync?wait=110000`, { method: 'POST', headers, body: JSON.stringify({ input: { audio: encodeBase64(audio) } }), signal: AbortSignal.timeout(125_000) });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('runpod error', res.status, detail.slice(0, 300));
      throw fail(res.status === 429 ? 'The Estonian speech server is busy right now. Try again in a moment.' : 'Transcription failed.', res.status === 429 ? 429 : 502, undefined, because(res.status, detail));
    }
    const job = await res.json();
    if (job.status === 'IN_QUEUE' || job.status === 'IN_PROGRESS') {
      await fetch(`${RUNPOD_URL}/${RUNPOD_ET}/cancel/${job.id}`, { method: 'POST', headers }).catch(() => {});
      throw fail('The Estonian speech server is still starting. Try again in a minute.', 503, 'warming');
    }
    if (job.status !== 'COMPLETED' || !Array.isArray(job.output?.words)) {
      console.error('runpod job failed', job.status, JSON.stringify(job.error || job.output || '').slice(0, 300));
      throw fail('Transcription failed.', 502, undefined, `job ${job.status}`);
    }
    console.log('estonian speech: waited', job.delayTime, 'ms, worked', job.executionTime, 'ms'); // what the server really costs us
    return { body: { words: job.output.words }, log: { waited: job.delayTime, worked: job.executionTime } };
  },
};

const SPEECH_MARGIN = Number(Deno.env.get('SPEECH_CREDIT_MARGIN') || 5);
async function transcribe(admin: ReturnType<typeof createClient>, userId: string, req: Request, engine: Engine) {
  if (!engine.ready) return json({ error: engine.notReady, code: 'not_ready' }, 503);
  const audio = new Uint8Array(await req.arrayBuffer());
  if (audio.length > 8 * 1024 * 1024) return json({ error: 'Audio segment too large.' }, 413);
  const secs = wavSeconds(audio);
  if (!secs || secs > 120) return json({ error: 'Send a 16-bit WAV segment up to 2 minutes long.' }, 400);
  const t0 = Date.now(), log = (level: 'info' | 'warn' | 'error', data: Record<string, unknown>) => record(admin, userId, 'speech', level, { model: engine.model, seconds: Math.round(secs), ms: Date.now() - t0, ...data });
  const costOf = (s: number) => Math.ceil(s) * engine.usdPerHour / 3600;
  const estimate = toCredits(costOf(secs), SPEECH_MARGIN);
  const { data: hold, error: holdError } = await admin.rpc('hold_credits', { p_user: userId, p_estimate: estimate, p_min: estimate });
  if (holdError) { console.error('hold failed', holdError); return json({ error: 'Billing check failed.' }, 500); }
  if (!hold) { log('warn', { status: 402, error: 'out of credits' }); return json({ error: "You're out of AI credits.", code: 'no_credits' }, 402); }
  const settle = async (s: number | null) => {
    const usd = s ? costOf(s) : 0, credits = s ? toCredits(usd, SPEECH_MARGIN) : 0;
    const { data, error } = await admin.rpc('settle_credits', {
      p_hold: hold.hold_id, p_credits: credits, p_provider: s ? engine.provider : null, p_model: s ? engine.model : null,
      p_input: s ? Math.ceil(s) : null, p_cached: null, p_output: null, p_cost: s ? usd : null, // input = seconds of audio
    });
    if (error) console.error('settle failed', hold.hold_id, error);
    return { charged: credits, balance: data };
  };
  try {
    const heard = await engine.hear(audio);
    const credits = await settle(heard.seconds ?? secs);
    log('info', { status: 200, credits: credits.charged, ...heard.log });
    return json({ ...heard.body, duration_ms: Math.round((heard.seconds ?? secs) * 1000), credits });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string; why?: string; shown?: boolean };
    if (!err.shown) console.error('asr error', e);
    log(err.code === 'warming' ? 'warn' : 'error', { status: err.status || 502, error: err.shown ? err.message : err.name, ...(err.code ? { code: err.code } : {}), ...(err.why ? { why: err.why } : {}) });
    const credits = await settle(null);
    return json({ error: err.shown ? err.message : 'Transcription failed.', ...(err.code ? { code: err.code } : {}), credits }, err.status || 502);
  }
}

// ---------------------------------------------------------------- the same request twice
// A long answer can be lost on the way back to the browser, after it was made and paid for. So every request has a number, its
// answer is kept for a day (ai_requests, migration 0007), and the same number again gets the same answer: made and charged once.
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
type Answer = { status: number; body: Record<string, unknown>; log?: Record<string, unknown> };
type Admin = ReturnType<typeof createClient>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOST: Answer = { status: 504, body: { error: GONE }, log: { why: 'whoever worked on it is gone' } };
// Credits on hold for work that stopped halfway go back to their owner.
async function release(admin: Admin, userId: string) {
  const { data, error } = await admin.rpc('release_lost', { p_user: userId } as never);
  if (error) console.error('lost credits not looked for', error.message); else if (Number(data) > 0) console.log('lost credits given back', data);
}
async function once(admin: Admin, userId: string, id: string | null, work: () => Promise<Answer>): Promise<Answer> {
  if (!id) return work();
  const mine = () => admin.from('ai_requests');
  const { error } = await mine().insert({ user_id: userId, id } as never);
  if (error && error.code !== '23505') { console.error('requests are not kept', error.message); return work(); } // no table yet: as before
  if (error) { // it is here already: wait for its answer
    for (const until = Date.now() + LONGEST_DRAW; Date.now() < until; await new Promise(r => setTimeout(r, 2000))) {
      const { data, error: unread } = await mine().select('*').eq('user_id', userId).eq('id', id).maybeSingle() as { data: { status: number | null; answer: Record<string, unknown> | null; created_at: string; beat?: string | null } | null; error: unknown };
      if (unread) continue; // the database did not answer: that says nothing about the work
      if (data?.answer) return { status: data.status || 200, body: data.answer, log: { again: true } };
      // whoever worked on it is gone: no beat for a while (or, before migration 0009, longer than any work takes)
      if (!data || (data.beat ? Date.now() - Date.parse(data.beat) > NO_BEAT : Date.now() - Date.parse(data.created_at) > LONGEST_DRAW + 20_000)) break;
    }
    await release(admin, userId);
    return LOST;
  }
  const alive = () => mine().update({ beat: new Date().toISOString() } as never).eq('user_id', userId).eq('id', id).then(() => {}, () => {});
  await alive(); const beat = setInterval(alive, BEAT);
  const done = await work().finally(() => clearInterval(beat));
  const { error: kept } = await mine().update({ status: done.status, answer: done.body } as never).eq('user_id', userId).eq('id', id);
  if (kept) console.error('answer not kept', kept.message);
  await mine().delete().lt('created_at', new Date(Date.now() - 86_400_000).toISOString());
  return done;
}
// The answer as it is made: a space now and then keeps the connection open, and the JSON comes at the end. What went wrong is
// then in the body ({ error, code }), because the status has long been sent.
function slowly(job: Promise<Answer>) {
  const enc = new TextEncoder(); let beat = 0;
  const stream = new ReadableStream({
    start(c) {
      const send = (x: string) => { try { c.enqueue(enc.encode(x)); } catch { clearInterval(beat); } };
      send(' '); beat = setInterval(() => send(' '), 8000) as unknown as number;
      job.then(a => { clearInterval(beat); send(JSON.stringify(a.body)); try { c.close(); } catch { /* nobody is there */ } });
    },
    cancel() { clearInterval(beat); },
  });
  return new Response(stream, { headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// ---------------------------------------------------------------- handler
function serviceKey() {
  try { const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const k = Object.values(keys)[0]; if (typeof k === 'string' && k) return k; } catch { /* fall through */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

// deno-lint-ignore no-explicit-any
async function onPaidPlan(admin: any, userId: string): Promise<boolean> {
  const { data, error } = await admin.from('credit_accounts').select('plan').eq('user_id', userId).maybeSingle(); // none yet: Free
  if (error) console.error('plan not read', error);
  return !!data?.plan && data.plan !== 'free';
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  // who is asking
  const auth = req.headers.get('Authorization') || '';
  const apikey = req.headers.get('apikey') || '';
  if (!auth || !apikey) return json({ error: 'Please log in again.' }, 401);
  const url = Deno.env.get('SUPABASE_URL')!;
  const asUser = createClient(url, apikey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: { user } } = await asUser.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
  if (!user) return json({ error: 'Please log in again.' }, 401);

  const key = serviceKey();
  if (!key) { console.error('no service key available'); return json({ error: 'Billing is not set up on the server.' }, 503); }
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const action = req.headers.get('x-zhorts-action');
  if (action === 'transcribe') return transcribe(admin, user.id, req, DEEPSEEK_ASR);
  if (action === 'transcribe-et') return transcribe(admin, user.id, req, ESTONIAN_ASR);
  if (action === 'abilities') { // what this server can do, for an app that may be newer or older than it
    const { error } = await admin.from('ai_requests').select('id').limit(1);
    const draw = Deno.env.get('OPENROUTER_API_KEY') ? PRO_MODELS : [], paid = await onPaidPlan(admin, user.id);
    return json({ abilities: { draw: paid ? draw : draw.filter(m => !PAID_MODELS.includes(m)), requests: !error } });
  }

  // what they sent
  let body: { system?: unknown; messages?: unknown; effort?: unknown; model?: unknown; task?: unknown; think?: unknown; request?: unknown; wait?: unknown; project?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const { system } = body;
  const messages = body.messages as Msg[];
  const effort = ['low', 'medium', 'high'].includes(body.effort as string) ? body.effort as string : 'medium';
  const task = body.task === 'describe' || body.task === 'draw' ? body.task : 'edit';
  const model = typeof body.model === 'string' && body.model ? body.model : null;
  const id = typeof body.request === 'string' && UUID.test(body.request) ? body.request : null, project = typeof body.project === 'string' && SAFE_ID.test(body.project) ? body.project : null;
  const t0 = Date.now(), about = { task, model: model || PROVIDER };
  const refuse = (error: string, status = 400, code?: string) => { record(admin, user.id, 'ai', 'warn', { ...about, status, error, ...(code ? { code } : {}) }, id, project); return json({ error, ...(code ? { code } : {}) }, status); };
  if (model && !OPENROUTER_MODELS.includes(model)) return refuse('That model is not enabled on the server.');
  if (task === 'describe' && !model) return refuse('Bad request');
  if (task === 'draw' && !(model && PRO_MODELS.includes(model))) return refuse('That model does not draw.');
  if (model && PAID_MODELS.includes(model) && !(await onPaidPlan(admin, user.id))) return refuse('Zhorts Max is part of the paid plans.', 403, 'paid_plan');
  if (typeof system !== 'string' || system.length > 30000) return refuse('Bad request');
  if (!Array.isArray(messages) || !messages.length || messages.length > 20) return refuse('Bad request');
  if (JSON.stringify(messages).length > 4_000_000) return refuse('That request is too large.', 413);

  // put credits on hold, call the AI, then charge what it really cost
  const provider = model ? 'openrouter' : PROVIDER, margin = model && PRO_MODELS.includes(model) ? PRO_MARGIN : MARGIN;
  const used = (u: Usage | undefined, credits: number) => u ? { answered: u.model, in: u.input, cached: u.cached, out: u.output, thought: u.thought, finish: u.finish, tries: u.tries, credits } : {};
  const work = async (): Promise<Answer> => {
    let estimate: { hold: number; least: number };
    try { estimate = await estimateCredits(system, messages, model, task); } catch (e) { return { status: 503, body: { error: (e as Error).message } }; }
    await release(admin, user.id);
    const { data: hold, error: holdError } = await admin.rpc('hold_credits', { p_user: user.id, p_estimate: estimate.hold, p_min: estimate.least });
    if (hold && id) await admin.from('ai_requests').update({ hold: hold.hold_id } as never).eq('user_id', user.id).eq('id', id); // so it can be given back if this worker is ended
    if (holdError) { console.error('hold failed', holdError); return { status: 500, body: { error: 'Billing check failed.' } }; }
    if (!hold) {
      const { data: acct } = await admin.from('credit_accounts').select('monthly_balance, extra_balance').eq('user_id', user.id).single();
      const left = acct ? Number(acct.monthly_balance) + Number(acct.extra_balance) : 0;
      return { status: 402, body: { error: left >= 0.5 ? 'You don’t have enough AI credits left for this model.' : "You're out of AI credits. They refill at the start of next month, or upgrade on the Pricing page.", code: 'no_credits', balance: left } };
    }
    const settle = async (u: Usage | undefined, provider: string | null) => {
      const credits = u ? toCredits(u.goodUSD, margin) : 0;
      const { data, error } = await admin.rpc('settle_credits', {
        p_hold: hold.hold_id, p_credits: credits, p_provider: u ? provider : null, p_model: u?.model ?? null,
        p_input: u?.input ?? null, p_cached: u?.cached ?? null, p_output: u?.output ?? null, p_cost: u?.costUSD ?? null,
      });
      if (error) console.error('settle failed', hold.hold_id, error);
      return { charged: credits, balance: data };
    };
    try {
      const plan = model ? await openrouter(model, system, messages, task, effort) : PROVIDER === 'anthropic' ? await anthropic(system, messages, effort) : await deepseek(system, messages, body.think === true);
      const credits = await settle(plan.usage, provider);
      return { status: 200, log: used(plan.usage, credits.charged), body: { reply: plan.reply, ops: plan.ops, ...(plan.text ? { text: plan.text } : {}), provider, model: plan.usage.model, credits } };
    } catch (e) {
      const err = e as Error & { status?: number; usage?: Usage; why?: string };
      // free for the user; what the API billed us for it still goes in the ledger, with 0 credits
      const credits = await settle(err.usage && err.usage.costUSD > 0 ? err.usage : undefined, provider);
      const status = err.status || 502;
      console.error('ai error', status, err.message);
      return { status: status >= 500 ? 502 : status, log: { ...used(err.usage, 0), ...(err.why ? { why: err.why } : {}) }, body: { error: err.message || 'AI request failed.', credits } };
    }
  };
  const job = once(admin, user.id, id, work).catch((e): Answer => { console.error('request failed', e); return { status: 500, body: { error: 'AI request failed.' } }; });
  const told = job.then(({ status, body: answer, log }) => record(admin, user.id, 'ai', status < 400 ? 'info' : status === 402 ? 'warn' : 'error',
    { ...about, status, ms: Date.now() - t0, ...(status < 400 ? {} : { error: String(answer.error || '').slice(0, 200) }), ...(answer.code ? { code: answer.code } : {}), ...log }, id, project));
  try { if (typeof EdgeRuntime !== 'undefined') EdgeRuntime?.waitUntil(told); } catch { /* not there when run locally */ } // finished, and noted, even if the browser is gone
  if (body.wait === true) return slowly(job);
  const { status, body: answer } = await job;
  return json(answer, status);
});
