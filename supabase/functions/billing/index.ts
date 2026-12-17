// Paid plans through Stripe Checkout with Managed Payments (Stripe is the seller and handles VAT).
// The app posts { action: 'plans' | 'checkout' | 'portal' | 'sync' }; Stripe posts its webhooks to the same address.
// Whatever happens, sync() reads the subscription from Stripe and hands it to apply_subscription() (0004_billing.sql),
// so late, repeated or out-of-order webhooks can't do harm.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   STRIPE_SECRET_KEY      — sk_test_… while testing, sk_live_… when selling
//   STRIPE_WEBHOOK_SECRET  — whsec_… of the webhook endpoint
//   BILLING_TESTERS        — comma-separated emails. With a test key ONLY these accounts can check out: test cards
//                            are free and the plans they unlock are real.
//   BILLING_SITES          — optional, comma-separated origins people may return to
// Deploy with "Verify JWT with legacy secret" OFF: callers are checked here, webhooks by their signature.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const list = (name: string, fallback = '') => (Deno.env.get(name) || fallback).split(',').map(s => s.trim()).filter(Boolean);

// plan in credit_plans → lookup key of its Stripe price. A new price takes over the key; the product stays the same.
const LOOKUP: Record<string, string> = { creator: 'zhorts_creator_monthly', pro: 'zhorts_pro_monthly' };
const STRIPE_VERSION = '2026-11-18.endive';
const LIVE = ['active', 'trialing', 'past_due'];

// ---------------------------------------------------------------- Stripe
// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;
async function stripe(method: 'GET' | 'POST', path: string, params: Record<string, string> = {}, idempotencyKey = ''): Promise<Obj> {
  const form = new URLSearchParams(params).toString();
  const res = await fetch('https://api.stripe.com/v1/' + path + (method === 'GET' && form ? '?' + form : ''), {
    method,
    headers: {
      Authorization: `Bearer ${Deno.env.get('STRIPE_SECRET_KEY')}`,
      'Stripe-Version': STRIPE_VERSION,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    ...(method === 'POST' ? { body: form } : {}),
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data?.error?.message || `Stripe error ${res.status}`), { code: data?.error?.code });
  return data;
}

async function stripePlans() {
  const { data } = await stripe('GET', 'prices', { active: 'true', 'lookup_keys[0]': LOOKUP.creator, 'lookup_keys[1]': LOOKUP.pro });
  const plans: Record<string, { price: string; product: string; amount: number; currency: string }> = {};
  for (const p of data) {
    const plan = Object.keys(LOOKUP).find(k => LOOKUP[k] === p.lookup_key);
    if (plan) plans[plan] = { price: p.id, product: p.product, amount: p.unit_amount, currency: p.currency };
  }
  return plans;
}

// Stripe-Signature: t=<seconds>,v1=<hex HMAC-SHA256 of "t.body">
async function signed(body: string, header: string, secret: string) {
  const parts = header.split(',').map(p => p.trim().split('='));
  const t = parts.find(p => p[0] === 't')?.[1] || '';
  if (!secret || !/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const [k, v] of parts) {
    if (k !== 'v1' || !/^[0-9a-f]{64}$/.test(v || '')) continue;
    const sig = Uint8Array.from(v.match(/../g)!, h => parseInt(h, 16));
    if (await crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(`${t}.${body}`))) return true;
  }
  return false;
}

// ---------------------------------------------------------------- our side
// deno-lint-ignore no-explicit-any
type Admin = any;
// A downgrade waits for the end of the paid period: Stripe keeps it as a later phase of the subscription's schedule.
async function nextPlan(sub: Obj, item: Obj, plans: Awaited<ReturnType<typeof stripePlans>>): Promise<string | null> {
  const phase = sub.schedule?.phases?.find((p: Obj) => p.start_date >= item.current_period_end);
  const price = phase?.items?.[0]?.price, id = typeof price === 'string' ? price : price?.id;
  if (!id) return null;
  const known = Object.keys(plans).find(k => plans[k].price === id);
  if (known) return known;
  try { // a price that has been replaced since: its product still tells the plan
    const { product } = await stripe('GET', 'prices/' + id);
    return Object.keys(plans).find(k => plans[k].product === product) ?? null;
  } catch { return null; }
}
// Reads the customer's subscription from Stripe and applies it. Returns whether they have one.
async function sync(admin: Admin, userId: string, customer: string) {
  let subs: Obj[] = [];
  try {
    subs = (await stripe('GET', 'subscriptions', { customer, status: 'all', limit: '20', 'expand[0]': 'data.latest_invoice', 'expand[1]': 'data.schedule' })).data;
  } catch (e) {
    if ((e as Obj).code !== 'resource_missing') throw e; // e.g. a customer from the sandbox after going live
  }
  const rank = (s: Obj) => { const i = LIVE.indexOf(s.status); return i < 0 ? LIVE.length : i; };
  const sub = subs.sort((a, b) => rank(a) - rank(b) || b.created - a.created)[0];
  const live = !!sub && LIVE.includes(sub.status);
  const item = sub?.items?.data?.[0];
  let plan: string | undefined, next: string | null = null;
  if (live) {
    const plans = await stripePlans();
    plan = Object.keys(plans).find(k => plans[k].product === item.price.product);
    if (!plan) throw new Error(`subscription ${sub.id} is for an unknown product`);
    next = await nextPlan(sub, item, plans);
    if (next === plan) next = null;
  }
  const at = (s?: number) => (s ? new Date(s * 1000).toISOString() : null);
  const { error } = await admin.rpc('apply_subscription', {
    p_user: userId, p_subscription: sub?.id ?? null, p_plan: plan ?? null, p_status: sub?.status ?? null,
    p_start: at(item?.current_period_start), p_end: at(item?.current_period_end),
    p_cancel: !!(sub?.cancel_at_period_end || sub?.cancel_at), p_paid: sub?.latest_invoice?.status === 'paid',
  });
  if (error) throw new Error(error.message);
  // only shown on the pricing page, so a problem here must not hold up the credits
  const { error: noted } = await admin.from('billing_accounts').update({ next_plan: next }).eq('user_id', userId);
  if (noted) console.error('next plan not saved', noted.message);
  return live;
}

async function customerOf(admin: Admin, userId: string): Promise<string | null> {
  const { data, error } = await admin.from('billing_accounts').select('customer_id').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.customer_id ?? null;
}
// The person's Stripe customer, created on their first checkout.
async function ensureCustomer(admin: Admin, user: { id: string; email?: string }) {
  const known = await customerOf(admin, user.id);
  if (known) {
    try { const c = await stripe('GET', 'customers/' + known); if (!c.deleted) return known; }
    catch (e) { if ((e as Obj).code !== 'resource_missing') throw e; }
  }
  // the idempotency key makes two quick clicks end up with one customer
  const c = await stripe('POST', 'customers', { ...(user.email ? { email: user.email } : {}), 'metadata[user_id]': user.id }, `zhorts-customer-${user.id}-${known || 'new'}`);
  const { error } = await admin.from('billing_accounts').upsert({ user_id: user.id, customer_id: c.id }, { onConflict: 'user_id' });
  if (error) throw new Error(error.message);
  return c.id as string;
}

function serviceKey() {
  try { const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const k = Object.values(keys)[0]; if (typeof k === 'string' && k) return k; } catch { /* fall through */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

// ---------------------------------------------------------------- webhook
async function webhook(admin: Admin, req: Request) {
  const body = await req.text(); // the signature covers the raw body
  if (!await signed(body, req.headers.get('Stripe-Signature') || '', Deno.env.get('STRIPE_WEBHOOK_SECRET') || '')) return json({ error: 'Bad signature' }, 400);
  const customer = JSON.parse(body)?.data?.object?.customer;
  const id = typeof customer === 'string' ? customer : customer?.id;
  if (!id) return json({ ok: true });
  const { data, error } = await admin.from('billing_accounts').select('user_id').eq('customer_id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (data) await sync(admin, data.user_id, id); // anyone else isn't a Zhorts account
  return json({ ok: true });
}

// ---------------------------------------------------------------- handler
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!, key = serviceKey(), stripeKey = Deno.env.get('STRIPE_SECRET_KEY') || '';
  if (!key || !stripeKey) return json({ error: 'Payments are not set up yet.' }, 503);
  const admin = createClient(url, key, { auth: { persistSession: false } });
  try {
    if (req.headers.has('Stripe-Signature')) return await webhook(admin, req);

    const auth = req.headers.get('Authorization') || '', apikey = req.headers.get('apikey') || '';
    const { data: { user } } = await createClient(url, apikey || key, { auth: { persistSession: false } }).auth.getUser(auth.replace(/^Bearer\s+/i, ''));
    const body = await req.json().catch(() => ({}));
    const open = /^(sk|rk)_live_/.test(stripeKey) || (!!user?.email && list('BILLING_TESTERS').some(t => t.toLowerCase() === user.email!.toLowerCase()));

    if (body.action === 'plans') {
      if (!open) return json({ open: false, plans: {} });
      const plans = await stripePlans();
      return json({ open: true, plans: Object.fromEntries(Object.entries(plans).map(([k, p]) => [k, { amount: p.amount, currency: p.currency }])) });
    }
    if (!user) return json({ error: 'Please log in again.' }, 401);
    if (!open) return json({ error: 'Paid plans aren’t open yet.' }, 403);

    if (body.action === 'sync') {
      const customer = await customerOf(admin, user.id);
      return json({ subscribed: customer ? await sync(admin, user.id, customer) : false });
    }

    const sites = list('BILLING_SITES', 'https://zhorts.pro,http://localhost:5178');
    const site = sites.includes(req.headers.get('Origin') || '') ? req.headers.get('Origin')! : sites[0];
    const portal = async (customer: string) => (await stripe('POST', 'billing_portal/sessions', { customer, return_url: `${site}/#/pricing?billing=back` })).url;

    if (body.action === 'portal') {
      const customer = await customerOf(admin, user.id);
      if (!customer) return json({ error: 'You don’t have a subscription yet.' }, 404);
      return json({ url: await portal(customer) });
    }
    if (body.action === 'checkout') {
      if (!Object.hasOwn(LOOKUP, body.plan)) return json({ error: 'Unknown plan.' }, 400);
      const customer = await ensureCustomer(admin, user);
      // one subscription per person: plan changes go through the portal, and an unfinished checkout is closed first
      if (await sync(admin, user.id, customer)) return json({ url: await portal(customer) });
      for (const s of (await stripe('GET', 'checkout/sessions', { customer, status: 'open', limit: '10' })).data) await stripe('POST', `checkout/sessions/${s.id}/expire`).catch(() => {});
      const plan = (await stripePlans())[body.plan];
      if (!plan) return json({ error: 'That plan isn’t available right now.' }, 503);
      const session = await stripe('POST', 'checkout/sessions', {
        mode: 'subscription', customer, client_reference_id: user.id,
        'line_items[0][price]': plan.price, 'line_items[0][quantity]': '1',
        'managed_payments[enabled]': 'true',
        success_url: `${site}/#/pricing?billing=paid`, cancel_url: `${site}/#/pricing`,
      });
      return json({ url: session.url });
    }
    return json({ error: 'Bad request' }, 400);
  } catch (e) {
    console.error('billing error', (e as Error).message);
    return json({ error: 'Payments are having a problem right now. Try again in a moment.' }, 500); // 500 makes Stripe send the webhook again
  }
});
