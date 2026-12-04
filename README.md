# Zhorts — vibe editing prototype

## Pages

| Route | What it is |
|---|---|
| `#/` | Home: prompt box, your projects and community templates (original header) |
| `#/youtube` | Footer page for YouTube creators: paste a YouTube link, add the original file, get a Short |
| `#/editors` | Footer page for video editors: prompt box, live Studio mock-up, NLE exports |
| `#/pricing` | Footer page: Free, Creator, Pro, Teams. Prices and limits are placeholders; no billing yet |

The YouTube, editors and pricing pages are linked only from the footer and share the home page's header.

## Editing

Two ways to edit the same project:

1. **Vibe mode** (`#/p/<id>`): Lovable-style. Chat on the left, live video on the right. Describe the video, attach clips with **+**, and refine by chatting ("faster", "cinematic", "teal and orange", "scene 2 headline "…"", "16:9", "remove scene 3"). Every AI turn is a version you can restore. Click a scene thumbnail to aim the next prompt at that scene. The Storyboard view lets you edit text directly.
2. **Studio** (`#/studio/<id>/<page>`): Resolve-style pro editor with Media, Edit and Deliver pages (Fusion and Fairlight exist in code but are hidden). A hideable **Ask Zhorts** chat panel on the left (⌘/) edits the timeline from prompts. It has a multi-track timeline (select/trim/blade, snapping, linked clips, markers, keyframes), an inspector and a render queue.

## Run

```
python3 serve.py        # http://localhost:5178
```

No build step and no dependencies. Projects are saved in localStorage and media in IndexedDB.

## AI

- Built-in engine (offline, rule-based): understands common editing requests and writes template scripts.
- Claude: add an Anthropic API key under ⚙ Settings. Uses `@anthropic-ai/sdk` in the browser with structured JSON output, and defaults to `claude-opus-5-5`.

## Export

- Render: real-time MP4 (H.264/AAC) or WebM via MediaRecorder.
- Timelines: DaVinci Resolve (FCPXML 1.10), Premiere Pro (FCP7 XML), CMX3600 EDL, OpenTimelineIO, plus a WAV music stem. Media is referenced by file name, so relink after import. AI scenes and captions come across as text titles.

## Code map

`js/store.js` model + persistence + undo · `js/engine.js` canvas compositor/playback/grading · `js/music.js` procedural music · `js/ai.js` prompt → operations · `js/export.js` interchange + render · `js/marketing.js` footer pages + shared header/footer · `js/landing.js` home · `js/vibe.js`, `js/studio.js`, `js/timeline.js` UI
