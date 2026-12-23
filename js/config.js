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
// Zhorts One, from the 13 Dec 2026 test on a 62 s talking-head clip (credits per run at the 10× margin of the time; now ×3):
//   polish   DeepSeek      0.2  restores sentences and names; nothing cheaper is needed for this
//   vision   GPT-6 Luna    0.3  the only one that noticed the microphone; within 0.03 of the cheapest
//   edit     DeepSeek      0.5  most reliable cutter; Luna barely cut (2.6), Gemma dropped the key line (3.7), Sol was as good at 34
//   director GPT-6 Luna         writes the direction: the one idea, each beat, exact words, the hero moment
//   graphics GPT-6 Luna    2.6  builds it; 6 graphics that build with the speech, against 3 from DeepSeek (0.4)
export const PIPELINES = [
  {
    id: 'zhorts-one', name: 'Zhorts One',
    about: 'Each step goes to the model that does it best for the price.',
    steps: {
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
    },
  },
];
// Who draws a video from scratch in "Own style" (js/designer.js). They take turns, so two videos in a row do not come from the
// same hand; the other one steps in when the first cannot. looks: always shown its own result once to improve it (0: only
// when a program found faults in it). From the 23 Dec 2026 test of ten models on the same twelve seconds.
export const DESIGNERS = [
  { id: 'openai/gpt-6.2-sol', name: 'GPT-6.2 Sol', looks: 1 },
  { id: 'anthropic/claude-sonnet-5.6', name: 'Claude Sonnet 5.6', looks: 0 },
];
export const DRAW_CREDITS = 25; // what one part of about ten seconds takes at most, as a rule
export const DRAW_MOST = 95;    // seconds; a longer video is told with ready-made pieces (js/story.js)

// What a client gets unless they choose otherwise.
export const DEFAULT_EDITOR = 'zhorts-one';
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
// The models a step is sent to, in order, for the chosen editor ('' or unknown = the default).
export function routeFor(editorId, step) {
  const e = EDITOR_MODELS.find(m => m.id === editorId) || EDITOR_MODELS.find(m => m.id === DEFAULT_EDITOR);
  const pl = PIPELINES.find(p => p.id === e.id) || PIPELINES.find(p => p.id === DEFAULT_EDITOR);
  if (!e.pipeline && step === 'edit') return [e.model ?? e.id];
  return pl.steps[step] || [''];
}

// Turn on once the Google provider is configured in Supabase → Authentication → Providers.
export const GOOGLE_SIGN_IN = false;

// Paid plans (supabase/functions/billing). While false they are only offered on localhost, for testing; people on the
// live site see "Coming soon". Turn on once the function runs with a live Stripe key.
export const BILLING = true;

// Where people write about their data, account deletion or the Terms. Shown on #/privacy and #/terms; empty = not shown yet.
export const CONTACT_EMAIL = 'info.reydan@gmail.com';
