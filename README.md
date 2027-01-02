# Zhorts — vibe editing prototype

## Pages

| Route | What it is |
|---|---|
| `#/` | For visitors: a prompt box and a sample edit that changes as you ask (`js/home.js`). Signed in: the prompt box, your projects and templates (`js/landing.js`) |
| `#/projects`, `#/templates` | Signed in: every project, with folders and search (`js/dashboard.js`), and the templates to attach to a prompt |
| `#/styles` | Style gallery (`js/gallery.js`): every library style drawn by the engine, filtered by niche. Choosing one selects it in the home prompt |
| `#/youtube` | For YouTubers: paste a YouTube link, add the original file, get a Short |
| `#/editors` | For video editors: prompt box, live Studio mock-up, NLE exports |
| `#/pricing` | Free, Creator, Pro, Teams, and a slider that says which plan covers how many Shorts. Prices come from Stripe |
| `#/privacy`, `#/terms` | Privacy Policy and Terms (`js/legal.js`). Set `CONTACT_EMAIL` in `js/config.js` so they show a contact address |

The YouTube, editors and pricing pages are linked from the header and the footer. Signed in, the pages share a menu on the left, which is a bar at the bottom on phones.

## Look

`css/site.css` is every page except Studio; `css/app.css` is Studio and what the pages share with it. The only colours are the logo's pink `#FF4F8B`, orange `#FF8A3D` and blue `#5B8CFF`, blended as in the logo, on white, grey and black: public pages are white, the app is black. `<html data-in>` says where we are (`public`, `app`, `chat`, `studio`), so new rules for menus and windows leave Studio alone.

## Languages

English and Estonian (`js/i18n.js`, words in `js/lang/et.js`). What the visitor chose with EN/ET always counts. Before that, `guess()` decides: the first language of their browser that Zhorts has; with English first it is still Estonian when Estonian is on their list too, or when the clock of the device is on Tallinn time. Nothing is looked up or sent for it, and a language found by the clock is kept, so it stays the same on a trip abroad. `index.html` holds the same rule in short, to fetch the words early.

## Editing

Two ways to edit the same project:

1. **Vibe mode** (`#/p/<id>`): Lovable-style. Chat on the left, live video on the right. Describe the video, attach clips with **+**, and refine by chatting ("faster", "cinematic", "teal and orange", "scene 2 headline "…"", "16:9", "remove scene 3"). Every AI turn is a version you can restore. The film below the video shows every scene as long as it is: drag along it to move through the video, press a scene's number to aim the next prompt at that scene. The Storyboard view lets you edit text directly. **Comment** (C) pins notes to a spot on the frame or a stretch of the timeline; they are sent together and become one new version.
2. **Studio** (`#/studio/<id>/<page>`): Resolve-style pro editor with Media, Edit and Deliver pages (Fusion and Fairlight exist in code but are hidden). A hideable **Ask Zhorts** chat panel on the left (⌘/) edits the timeline from prompts. It has a multi-track timeline (select/trim/blade, snapping, linked clips, markers, keyframes), an inspector and a render queue.

## Run

```
python3 serve.py        # http://localhost:5178
```

No build step and no dependencies. Projects and media are saved in IndexedDB.

`index.html` names every module the app starts with, so that they all load at once. After adding or removing an import, run `python3 tools/preloads.py` (`--check` only looks).

## AI

- Built-in engine (offline, rule-based): understands common editing requests and writes template scripts. It does not step in when the AI fails on a video with footage: then nothing is changed and the chat says so.
- A small sticker that the AI adds or changes is looked at once by the model that sees footage (about 1 to 2 credits): when it lies on somebody's head, the designer moves it once.
- Claude: add an Anthropic API key under ⚙ Settings. Uses `@anthropic-ai/sdk` in the browser with structured JSON output, and defaults to `claude-opus-5-5`.

## Export

- Render: MP4 (H.264/AAC), made picture by picture with WebCodecs (`js/frames.js`): every clip is decoded up to exactly the moment that is drawn, and the sound is put together by itself (`Mixed` in `js/sound.js`). So the file is the same on a slow computer as on a fast one; only the time it takes differs. It goes on in a tab nobody looks at.
- Each encoder is tried out on eight pictures first: some say they can and give nothing back (Safari's, unless it is told `realtime`).
- Where that can't be done (an iPhone or iPad, where every drawn picture stays in memory for seconds; no WebCodecs or no AAC encoder; a clip that is not an MP4 or MOV the browser can decode; two failures in a row; on an Android phone a page that crashed over the last one), the video is recorded while it plays, as MP4 or WebM via MediaRecorder. On a slow computer such a file can have pictures that stand still: their length is in the log (`late`), and the person is told. The log says `way` (`film` or `live`) and, for a recording, `not` (why it was not made picture by picture).
- When the browser stops the recorder before the end (its graphics process restarts, the encoder fails), the export starts again, twice at most, and then ends with an error: a cut-off file is never handed over. Its line in the log says `stops` (the seconds it got to) and `why`.
- Timelines: DaVinci Resolve (FCPXML 1.10), Premiere Pro (FCP7 XML), CMX3600 EDL, OpenTimelineIO, plus a WAV music stem. Media is referenced by file name, so relink after import. AI scenes and captions come across as text titles.

## Code map

`js/store.js` model + persistence + undo · `js/engine.js` canvas compositor/playback/grading · `js/music.js` procedural music · `js/ai.js` prompt → operations · `js/small-edits.js` what plain requests say · `js/export.js` interchange + render · `js/frames.js` the video picture by picture, and the MP4 file · `js/home.js`, `js/marketing.js` pages for visitors + shared header/footer · `js/site.js`, `js/take.js` their shared pieces and sample video · `js/landing.js` prompt box, signed-in home, templates · `js/dashboard.js` side menu + projects · `js/vibe.js`, `js/studio.js`, `js/timeline.js` UI

## Accounts (Supabase)

Login, cloud projects and the server-side AI editor run on Supabase. The connection is in `js/config.js`; leave both values empty to run Zhorts with no accounts (everything stays in the browser).

| Piece | Where |
|---|---|
| Sign-in (email magic link, optional Google) | `js/login.js`, `js/cloud.js` — route `#/login` |
| Database tables, storage bucket, access rules | `supabase/migrations/0001_zhorts.sql` (run in SQL Editor) |
| AI editor proxy (DeepSeek by default, Claude optional), billed in credits | `supabase/functions/ai` (JWT verification off; it checks the user itself) |

Setup for a new Supabase project:
1. Run `supabase/migrations/0001_zhorts.sql`, then `0002_credits.sql`, in the SQL Editor.
2. Authentication → URL Configuration: Site URL = where the site lives; add `<site>/**` to Redirect URLs (and `http://localhost:5178/**` for local work).
3. Edge Functions: deploy `supabase/functions/ai`, turn off "Verify JWT with legacy secret", add the secret `DEEPSEEK_API_KEY`. Optional: `DEEPSEEK_MODEL` (default `deepseek-flash`), `CREDIT_MARGIN` (default 30), `SPEECH_CREDIT_MARGIN` (default 5), or `AI_PROVIDER=anthropic` + `ANTHROPIC_API_KEY` + `ANTHROPIC_INPUT_USD_PER_M` / `ANTHROPIC_OUTPUT_USD_PER_M` to use Claude instead (then set `SERVER_AI_NAME` in `js/config.js`).
4. Put the project URL and publishable key in `js/config.js`.
5. For Google sign-in: add the Google provider in Authentication → Sign In / Providers, then set `GOOGLE_SIGN_IN = true`.

Supabase's built-in email sender only allows a few sign-in emails per hour. Before launch, add your own SMTP (e.g. Resend) under Authentication → Emails.

### AI credits

Every AI edit is billed at its real API cost × `CREDIT_MARGIN` (30). **1 credit = $0.01 to the user = $0.00033 of API cost.** A typical DeepSeek edit is 3–9 credits. Speech to text is billed at × `SPEECH_CREDIT_MARGIN` (5) instead; `js/transcribe.js` estimates with the same number.

- Plans (`credit_plans`): Free 250, Creator 2,500 ($25), Pro 4,500 ($40) credits a month. A subscriber who uses every credit leaves a 30× margin on Creator and 26.7× on Pro (on the price before tax and Stripe's fees). Monthly credits reset on the 1st; extra credits never expire.
- Before each call the server puts the worst-case cost on hold (at most the whole balance, which also stops parallel requests from overspending). Afterwards it charges what DeepSeek actually reported (cache hits, misses, output, peak/off-peak price) and refunds the rest. A failed call, or an answer too broken to use, costs the user nothing (what the API billed us for it is still in the ledger, with 0 credits).
- Supabase ends a worker after 400 s (150 s on its free plan), whatever it is doing. While a request is worked on, the function writes a beat to `ai_requests` every 6 s; one that has had none for 25 s is lost: its hold goes back (`release_lost`, `supabase/migrations/0009_lost_requests.sql`, checked by `supabase/tests/lost_requests.sql`) and the app makes the request again. A hold older than 15 minutes goes back at the person's next request. `WORKER_SECONDS` tells the function the limit when it is not 400.
- Plain requests are done just as they are said (`js/small-edits.js` holds the rules for the words, `asTheySay`, `exactly`, `asItIs` and `toLength` in `js/ai.js` use them). Undo, the size and place of the subtitles, a colour, other words on a picture, taking one picture away or bringing one back need no AI when nothing else is asked (`plainEdit`): they happen at once and cost nothing. When the AI does answer, the same rules correct it: seconds come from the words that are heard, a new cut keeps the framing, the title and the end card, "30 seconds" counts the end card in. A change that would have more than three pictures drawn anew says its price first.
- A length named for a finished video ("make it 30 seconds") is worked out in `toLength`, without the second AI that checks other cuts: whole sentences leave the middle, those with a number last, and the video opens and ends on a whole sentence where there is room for it. When a good part of the editor's cut went out, the reply is written from the cut itself (`saysTheCut`).
- Before a new Short is drawn the app says what it takes with each Zhorts model and waits for a yes (`newShort` in `js/ai.js`, `askPrice` in `js/ui.js`). The prices are `per10` in `js/config.js`; Lite and Pro show a range, because a part in which faults are found is drawn a second time.
- Every charge is in `credit_ledger` with tokens, model and API cost. To see your real margin: `select sum(-credits) / 100 as revenue_usd, sum(api_cost_usd) as api_cost_usd from credit_ledger where kind = 'spend';`
- Grant credits or change a plan from the SQL Editor (until payments are connected):
  `select admin_grant_credits('person@example.com', 500, 'welcome');` · `select admin_set_plan('person@example.com', 'creator');`
- DeepSeek prices live in `supabase/functions/ai/index.ts` (`DEEPSEEK_PRICES`). Update them there if DeepSeek changes its prices.

### Paid plans (Stripe)

Creator and Pro are sold as monthly subscriptions through Stripe Checkout with **Managed Payments**: Stripe is the seller, so it collects and files VAT and sales tax and handles disputes. Subscribers' credits refill when a billing period is paid, not on the 1st.

| Piece | Where |
|---|---|
| Tables, credit rules | `supabase/migrations/0004_billing.sql` (check it with `supabase/tests/billing.sql`, which undoes itself) |
| Checkout, customer portal, webhook | `supabase/functions/billing` (JWT verification off) |
| Buttons and prices | `#/pricing`, switched on for everyone by `BILLING` in `js/config.js` (always on for localhost) |

Setup, the same in a Stripe sandbox and the live account:
1. Turn on Managed Payments. Create products **Zhorts Creator** and **Zhorts Pro** (category: SaaS, business use), each with a monthly price in USD, **tax not included** (Stripe adds VAT or sales tax at checkout), and the lookup key `zhorts_creator_monthly` / `zhorts_pro_monthly`. To change a price, add a new one to the same product and move the lookup key to it; the page shows Stripe's price. Then swap the old price for the new one in the customer portal's list of plans (step 2), and update the credits in the product's description.
2. Customer portal settings: cancel at the end of the period; customers can switch between the two plans; increases apply immediately and charge the **full difference** (an upgrade gives the full difference in credits), decreases apply at the end of the period. Turn **Pause** off (Stripe has it on by default; Zhorts doesn't handle paused plans).
3. Run `0004_billing.sql`, `0005_plans.sql`, `0006_next_plan.sql` and `0010_free_250.sql`. Deploy `supabase/functions/billing` with "Verify JWT with legacy secret" off.
4. Webhook endpoint `https://<project>.supabase.co/functions/v1/billing` with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`.
5. Secrets: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and while the key is a test key `BILLING_TESTERS` (emails). Test cards unlock real credits, so with a test key only those accounts can check out.

Before deleting a subscriber's account, cancel their subscription in Stripe.

### The numbers

`admin.html` (not linked from anywhere) shows how many people have an account, who pays, what the AI costs, and how many visit the site.
It needs `supabase/migrations/0011_admin.sql`, and your account in the list of admins: `select public.admin_add('you@example.com');`
in the SQL Editor. Anybody else who opens the page is refused by the database. Visits are counted by `js/visit.js`: numbers only,
no cookie and nothing about the visitor. A link you give out can say where it was put: `https://zhorts.pro/?utm_source=facebook`.
Check the database part with `supabase/tests/admin.sql`.

### Finding out what went wrong
The app and the `ai` function keep one technical log, `app_log` (`supabase/migrations/0008_log.sql`, checked by `supabase/tests/log.sql`, which undoes itself). Read it from the SQL Editor:

| Question | Ask |
|---|---|
| What happened to this person? | `select * from admin_story('person@example.com');` · further back: `admin_story('person@example.com', '14 days')` |
| What happened in this project, AI edit, request or browser tab? | `select * from admin_story('p_…');` with the id of a project (it is in the address), a run (`run_…`), a request or a tab (`t_…`) |
| What goes wrong most? | `select * from admin_troubles('7 days');` how many people, on which devices, since which version |
| Did something get worse? | `select * from admin_health('7 days');` how often it fails and how long it takes for every AI model, edit, transcription, upload, export and first screen, next to the 7 days before |

- `admin_story` puts everything in one order: the app's notes, the server's side of every AI request (same `request` number), credits (a hold that was never settled says STILL ON HOLD), requests that never finished, the chat and the clips.
- The app's side is `js/journal.js`: every `console.warn`/`console.error`, page errors, files that did not load, the messages people got to read, AI edits step by step, transcriptions, imports, uploads, exports, first-screen times, an AI edit undone within 5 minutes, and a page that ended without a goodbye (`crash`: what it was doing, the steps before, memory where the browser tells it).
- `version` is when the page that person used was published. Only people who are logged in send notes; they wait on the device while there is no connection.
- New code: `console.warn('what failed', error)` is enough, with a fixed text first and the error last. `note(kind, data)` may only carry numbers, kinds and ids. Never what people say, type or film, or a name: the privacy policy promises it.

### Editorial graphics and the editing playbook
The AI keeps a speaker's footage on screen and layers motion graphics over it instead of replacing it with slides
(`js/graphics.js`, op `graphics`): footage pages (window + one serif take + mono source/date label), statements,
key points, cards, big numbers, bar charts, quotes, article cards, chapter cards, lower thirds and CTA end cards,
as a full page, a split with the speaker, or a card over the speaker. The **Brief** style is an editorial
paper look (dotted paper #FBFAF6, ink #161614, red #C9281D, Source Serif 4 + IBM Plex) with white-on-black
"Ink block" captions and no music bed. The playbook in `js/ai.js` (`PLAYBOOK`) holds the cutting, pacing,
accuracy and look rules learned from earlier client edits; `fix_caption` fixes misheard names and
`brand` sets a creator's accent colour. The server passes any well-formed op name through, so new ops need no redeploy.

### A style per client
The first time a client brings a video, the AI designs a house style for them (op `design_style`): colours, a heading,
body and label font (from the list in `js/graphics.js` `FONTS`), corners, paper texture, caption shape and an optional
progress bar with an icon. It works from the client's name/brand in the transcript, the colours sampled from their
footage or an attached logo, and their niche. Styles are saved per account (`listKits` in `js/store.js`) and reused for
that client's next videos (`use_style`). The built-in "brief" style belongs to no client: it is used when someone asks for it.

### Transcription

Uploaded video and audio clips are transcribed automatically (`js/transcribe.js`), so captions follow what's said and the AI can cut by the words (`clip_ranges` op).

- The audio is split at pauses into phrase-sized segments (~1–12 s) so every phrase has its own timestamps.
- **DeepSeek** (`POST /v1/tools/asr`, through the `ai` function with header `x-zhorts-action: transcribe`) when signed in, the language is one DeepSeek supports, and the user has enough credits. Billed per started second at `DEEPSEEK_ASR_USD_PER_HOUR` (default $0.116/h) × `SPEECH_CREDIT_MARGIN`, about 1 credit per minute of speech. Ledger rows have model `deepseek-asr` and `input_tokens` = seconds of audio.
- **TalTech's Estonian model** on our own speech server (`server/estonian-speech`, through the `ai` function with header `x-zhorts-action: transcribe-et`) when Estonian is chosen, signed in and with enough credits. Until that server is set up, the browser does it; also when RunPod has no free machine and the clip has at most 10 minutes of speech (marked “rough version”, with a Redo button). A longer clip asks to try again later.
- **Whisper in the browser** (`js/whisper-worker.js`, transformers.js + `onnx-community/whisper-small`, ~250 MB downloaded once and cached) for everything else, and when signed out or out of credits. Free, nothing leaves the device.
- **Auto-detect** sends a few phrases first. If they don't read like one real language (`js/speech-check.js`), it stops and asks for the language, and no paid edit starts until it is chosen.
- The language picker next to each clip re-transcribes it.

### Shorts from long clips

Every short has three parts, heard in this order: a **hook** (the line that makes a stranger stop, moved to the front when it is said later, and then not heard a second time), the **point**, and a **closing** (the payoff, the lesson or what the viewer is asked to do). The search and the editor name them, each range of a cut carries its `part`, and the app keeps the order. When a short has to get shorter, the point is shortened; the hook and the closing stay. `shapeFaults` tells the cut reviewer what is missing. How long a clip is decides what happens:

- **Under 2 minutes:** never cut unless the request asks for it. Its hook and its closing are words on the screen, made by the designer (`HOOK` and `CLOSING` in `js/designer.js`).
- **2 to 3 minutes:** a request for a video is searched too, and the strongest moment is made at once. “Show the shorts” lists the others. Only captions, a cut the user describes, or the full length: no search.
- **Over 3 minutes:** the user chooses from a list, as below.

A clip over 3 minutes is not edited whole (`js/shorts.js`). One cheap request (`find` in `js/config.js`) reads the entire transcript and offers up to 5 moments of at most 60 seconds; the user picks one in the chat. Every later step (correcting the words, vision, cut, graphics, checks) only sees that moment, so an edit costs the same whether the clip is 5 or 60 minutes long. The list is kept with the clip (`m.shorts`), so making the next short needs no new search. No cut goes over 60 seconds unless the request names a longer length or asks for the full length.

Music is never added unless the user asks for it.


## Style library

`js/style-library.js` holds 20 ready-made styles as plain data (colours, fonts, corners, texture, captions, progress icon, music, plus a `direction` that says how to edit in that style). Any model can read them: they are sent to the AI as `style_library`. For a new client the AI builds on the one that fits (`design_style {base, kit}`) and changes what makes it theirs; `use_style {id}` applies one unchanged. The public gallery is `#/styles`; its niches and preview texts are `NICHES` and `STYLE_DEMOS` in the same file, so add a new style there too.
