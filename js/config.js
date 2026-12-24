// Supabase connection. Both values are public by design (they ship to every browser);
// access to data is enforced by row-level security in supabase/migrations.
// Leave them empty to run Zhorts in local-only mode (no accounts, everything stays in this browser).
export const SUPABASE_URL = 'https://gsdejqmtepgogwxddsyl.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_1W-776deNu2aIxxBp1ru1w_3ybLImQp';

// Name shown in the editor for the server-side AI (supabase/functions/ai, AI_PROVIDER secret).
export const SERVER_AI_NAME = 'DeepSeek';

// ---------------------------------------------------------------- models
// A step of an edit is sent either to the server's own model (DeepSeek, direct) or to a model reached through
// OpenRouter (the server holds the key and an allowlist: OPENROUTER_MODELS). In a route, '' = the server's own model.
//
// PIPELINES: a "model" the client picks that is really a route, each step going to the model with the best
// quality for its cost in our tests (see runs.html). A step lists its models in order: the first is used, the
// next ones are fallbacks if it fails or returns nothing usable.
//
// All three share the small steps, from the 13 Dec 2026 test on a 62 s talking-head clip (credits per run at the 10× margin
// of the time; now 30×). A dearer model did not do them better:
//   polish   DeepSeek      0.2  restores sentences and names; nothing cheaper is needed for this
//   vision   GPT-6 Luna    0.3  the only one that noticed the microphone; within 0.03 of the cheapest
//   edit     DeepSeek      0.5  most reliable cutter; Luna barely cut (2.6), Gemma dropped the key line (3.7), Sol was as good at 34
// What makes them different is who designs what is seen, and who draws a video from scratch ("Own style", js/designer.js).
// From the 23 Dec 2026 test of ten models on the same twelve seconds: Opus 5.6 best, Sonnet 5.6 second at a third of the
// price, GPT-6.2 Sol the cleanest of the cheap ones (Muse Ember is cheaper still, but spoiled its own work when asked to repair it).
const SOL = { id: 'openai/gpt-6.2-sol', name: 'GPT-6.2 Sol' }, SONNET = { id: 'anthropic/claude-sonnet-5.6', name: 'Claude Sonnet 5.6' }, OPUS = { id: 'anthropic/claude-opus-5.6', name: 'Claude Opus 5.6' };
// Billed with a lower margin of their own (PRO_MODELS in supabase/functions/ai). Used only when the server says that it has them.
export const STRONG = [SOL.id, SONNET.id, OPUS.id];
const STEPS = {
  polish: [''],
  vision: ['openai/gpt-6-luna', 'qwen/qwen3-vl-30b-a3b-instruct'],
  find: ['', 'openai/gpt-6-luna'],       // reads the whole of a long clip and picks the moments worth a short
  edit: [''],
  director: ['openai/gpt-6-luna', ''],   // creative director: writes the direction for the graphics, beat by beat
  graphics: ['openai/gpt-6-luna', ''],   // designer: builds the graphics the director asked for
  looks: ['openai/gpt-6-luna', ''],      // brand looks: directions and layouts (Luna also sees the brandbook pages)
  story: ['openai/gpt-6-luna', ''],      // "Own style": sees frames of the cut, picks a way of telling and the moments to show
  scenes: ['openai/gpt-6-luna', ''],     //   stages those moments with things that act them out
  look_over: ['openai/gpt-6-luna'],      //   is shown the result and repairs it (needs a model that sees)
  qa: ['', 'openai/gpt-6-luna'],         // quality control: a different model from the designer checks the result
};
const DESIGN = ['director', 'graphics', 'looks', 'story', 'scenes', 'look_over'];
const designedBy = (...who) => ({ ...STEPS, ...Object.fromEntries(DESIGN.map(s => [s, [...who.map(m => m.id), ...STEPS[s]]])) });
// short: credits for an ordinary short (Lite and Max measured on one of 40 s, Pro reckoned from its price) · per10: credits for ten
// seconds drawn from scratch (measured on 24 Dec 2026: Lite 7, Pro 27, Max 86 and then 71 for its second look) · draws: who draws,
// and who steps in · looks: always shown its own drawing once to improve it (0: only when a program found faults in it)
// paid: only for people on a paid plan (the server refuses its model to the others: PAID_MODELS in supabase/functions/ai)
export const PIPELINES = [
  { id: 'zhorts-lite', name: 'Zhorts Lite', about: 'Quick and low-cost.', short: 15, per10: 10, draws: [SOL, SONNET], looks: 0, steps: STEPS },
  { id: 'zhorts-pro', name: 'Zhorts Pro', about: 'Stronger ideas and design.', short: 30, per10: 30, draws: [SONNET, SOL], looks: 0, steps: designedBy(SONNET) },
  { id: 'zhorts-max', name: 'Zhorts Max', about: 'The best design Zhorts can make.', short: 60, per10: 160, paid: true, draws: [OPUS, SONNET], looks: 1, steps: designedBy(OPUS, SONNET) },
];
export const DRAW_MOST = 95;    // seconds; a longer video is told with ready-made pieces (js/story.js)

// What a client gets unless they choose otherwise.
export const DEFAULT_EDITOR = 'zhorts-lite';
// The model picker: pipelines first, then single models (one model plans the edit; the other steps follow the default pipeline).
export const EDITOR_MODELS = [
  ...PIPELINES.map(p => ({ id: p.id, name: p.name, pipeline: true })),
  { id: 'deepseek', name: 'DeepSeek', model: '' },
  { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna' },
  { id: 'openai/gpt-6-sol', name: 'GPT-6 Sol' },
  { id: 'openai/gpt-5.4', name: 'GPT-5.4' },
  { id: 'qwen/qwen4-35b-a3b', name: 'Qwen4 35B' },
  { id: 'google/gemma-4-31b-it', name: 'Gemma 4 31B' },
  { id: 'meta-llama/llama-4-scout', name: 'Llama 4 Scout' },
];
// The Zhorts model behind the chosen editor: its own, or for a single model (and an unknown one) the default.
export const pipelineOf = editorId => PIPELINES.find(p => p.id === editorId) || PIPELINES.find(p => p.id === DEFAULT_EDITOR);
// The models a step is sent to, in order, for the chosen editor ('' or unknown = the default).
export function routeFor(editorId, step) {
  const e = EDITOR_MODELS.find(m => m.id === editorId);
  if (e && !e.pipeline && step === 'edit') return [e.model ?? e.id];
  return pipelineOf(editorId).steps[step] || [''];
}

// Turn on once the Google provider is configured in Supabase → Authentication → Providers.
export const GOOGLE_SIGN_IN = false;

// Paid plans (supabase/functions/billing). While false they are only offered on localhost, for testing; people on the
// live site see "Coming soon". Turn on once the function runs with a live Stripe key.
export const BILLING = true;

// Where people write about their data, account deletion or the Terms. Shown on #/privacy and #/terms; empty = not shown yet.
export const CONTACT_EMAIL = 'info.reydan@gmail.com';
