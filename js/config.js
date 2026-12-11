// Supabase connection. Both values are public by design (they ship to every browser);
// access to data is enforced by row-level security in supabase/migrations.
// Leave them empty to run Zhorts in local-only mode (no accounts, everything stays in this browser).
export const SUPABASE_URL = 'https://gsdejqmtepgogwxddsyl.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_1W-776deNu2aIxxBp1ru1w_3ybLImQp';

// Name shown in the editor for the server-side AI (supabase/functions/ai, AI_PROVIDER secret).
export const SERVER_AI_NAME = 'DeepSeek';

// Turn on once the Google provider is configured in Supabase → Authentication → Providers.
export const GOOGLE_SIGN_IN = false;
