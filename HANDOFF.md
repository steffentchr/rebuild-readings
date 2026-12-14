# Handoff: from claude.ai chat to Claude Code

Written on 14 December 2026, at the end of the claude.ai conversation where this project started. It records what was learned and decided there, so the build can carry on without that chat.

## Where things stand

- The spec is `SPEC.md` in this folder. It is also filed as [issue #1](https://github.com/steffentchr/rebuild-readings/issues/1) with the `ready-for-agent` label. Tickets come from the spec.
- `prototype/` holds the author's original prototype exactly as it was sent:
  - `index.html` is the page.
  - `directory.json` is the 691-app list the page loads.

  Treat both as the design reference. The new page must look and behave like `prototype/index.html`. Only its two platform calls change.
- None of this is committed yet.

## The prototype

- It was a claude.ai artifact made by someone outside TwentyThree, and Steffen received it to turn into a working, shareable version. The original artifact is at https://claude.ai/artifact/QfgGe8zZVBr48eWccEiWWB. Steffen's copy, with the mic switched on for his organisation, is at https://claude.ai/artifact/3zbybzPJmMZG5KYaa4Eue9.
- It is a phone-framed page in DM Mono on off-white, carrying the Rebuild logo.
- Flow: home, then reading, then recommendations.
  - On home, the visitor taps the mic and talks, or types.
  - When they stop, a waiting screen of blinking dots appears.
  - The reading is two paragraphs, with phrases highlighted in five pastel colours.
  - "Give me recommendations" lists app cards. Each card has the app's name, its host linked, and a "why" line with a short highlight in the same colour as its phrase in the reading.
- It has three built-in examples: Steffen, Sarp and Najapas. Keep them; they work with no backend at all.
- It relied on two artifact-platform capabilities:
  - `claude.use('dictation')`, which supplies the mic and live transcription;
  - `claude.use('sample')`, which asks Claude for the reading.

  Viewers outside the owning organisation never get dictation. That is the reason for this project.
- The reading prompt is inside `makeReading()` in `prototype/index.html`. The checks on Claude's answer are in `shape()`. Both move to the server, almost unchanged, as described in the spec.

## Decisions taken in the chat

- **Repository.** Public, `steffentchr/rebuild-readings`. The spec originally said `rebuild-reading` and was corrected to this name.
- **Hosting.** Railway. Steffen sets it up by hand from the repository. The only required setting is the Infercom API key, which Steffen provides.
- **Transcription.** Whisper Large v3 on Infercom. The browser streams PCM over a WebSocket. The server listens for pauses and sends text back while the visitor talks: provisional text roughly every second, then settled text at each pause.
- **Reading and recommendations.** Gemma 4 31B on Infercom.
- **Directory.** The prototype list is merged with `steffentchr/gateway` → `data/directory.json`, keeping only European services.
- **Testing.** Two seams, agreed with Steffen:
  - the WebSocket session;
  - the HTTP reading endpoint.

  Infercom is faked behind a single client module. Nothing else is mocked.

## What we know about Infercom (checked 14 Dec 2026)

- **The company.** Infercom is a Luxembourg company. It serves its inference from Germany (Equinix Munich) on SambaNova hardware, keeps no inference data, and offers OpenAI-compatible APIs.
- **Pricing** (https://infercom.ai/pricing/). Whisper Large v3 is listed among the "EU Sovereign Models" at €0.11 per million input tokens, with input-only billing. gpt-oss-120b, Gemma 4 31B and E5-Mistral 7B are on the same list. MiniMax M3.1 Flash is in the "Global Model Catalog" and is processed outside the EU, so do not use it.
- **API reference** (https://docs.infercom.ai/en/api-reference/overview). It lists `/v1/chat/completions`, `/v1/messages`, `/v1/responses`, `/v1/embeddings`, `/v1/audio/transcriptions`, `/v1/audio/translations` and `/v1/models`. The reference page does not give the audio format, size limits or streaming details.
- **Dedicated models list** (https://docs.infercom.ai/en/dedicated/models). It names `Whisper-Large-v3` (Stable), `gemma-4-31B-it` (Stable) and `qwen3-tts` (Preview).
- **Not a live audio stream.** SambaNova's version of the same audio API takes an uploaded file of up to 25 MB, with an optional `stream` flag that streams the text back. It does not accept a live stream of audio. That is why the server cuts audio into clips at pauses.
- **Probe results (14 Dec 2026, `npm run probe`, one English clip):**
  - Whisper is on pay-per-token: transcription works with the account's key.
  - `/v1/models?verbose=true` lists `Whisper-Large-v3`, `gemma-4-31B-it`, `gpt-oss-120b` and `E5-Mistral-7B-Instruct` in region EU, and `MiniMax-M3.1-Flash` in region US.
  - WAV is accepted. The clip was 8 kHz, so 16 kHz mono PCM16 is confirmed only by Infercom's docs (which list WAV, FLAC, MP3, MP4, MPEG, MPGA, M4A, Ogg and WebM, up to 25 MB) and by the first browser run.
  - `verbose_json` returns the detected language as a full name (`"english"`), while the `language` parameter takes ISO-639-1 (`en`). The client maps names to codes before pinning.
  - `stream=true` returns one JSON body. It does not stream.
  - Gemma accepts `response_format: { type: "json_object" }`, and the reply parses.
  - Rate limits, from response headers: Whisper 150 requests per window and 50,000 per day; Gemma 80 per window and 20,000 per day. The window is probably one minute; the headers do not say.
  - Latency: a 35 s clip took about 1.1 s with detection and 0.6 s with the language set. A short Gemma JSON reply took about 1 s.
- **Still open:**
  - a run with a Danish clip;
  - the length of the rate-limit window, and whether the limits can be raised. One visitor talking with 1 s interims uses roughly 60 to 70 Whisper requests a minute, so the account limit, not the concurrency setting, caps live sessions at two or three.

## What we know about the gateway directory

- `steffentchr/gateway`, `data/directory.json`, is about 1 MB, generated on 2026-12-13. Its sources are rebuild.net/directory plus a Firecrawl crawl of each site.
- Shape: `{ generated, sources, platforms[] }`. Each platform has `id, name, url, country, categories[], tier, source, directory_description, card, enriched, pages`.
- It has 709 platforms: tier `european` 697, `global` 12.
  - The global tier holds Facebook, Instagram, LinkedIn, X, Threads, TikTok, YouTube, Reddit, Bluesky and a few more.
  - Countries that need review:
    - "?" (ᑕ¥βєяรקค¢є, Friendica);
    - "Norway, Ukraine" (Innocode);
    - null (OpenPeeps Forge);
    - plus 8 US entries and 1 Chinese entry in the global tier.
  - Two entries have no URL.
- 635 entries are enriched with `card`: `summary`, `audience`, `features[]`, `languages[]`, `apps {web, ios, android}`, `signup_url`, `status`, `is_social`.
  - Status counts: active 555, unclear 43, beta 34, closed 3.
- Overlap with the prototype list, matching by host and then by name:
  - 686 of the prototype's 691 apps match;
  - 5 are only in the prototype;
  - 14 are only in the gateway.

  So the merge mostly makes existing apps richer.
- The prototype rows are `[name, host, country, category, reason]`. The reason line is the playful voice; keep it.

## Constraints

- **The repository is public.** Never commit the Infercom key, TwentyThree internal material, admin URLs, SQL, or customer data.
- **Credit.** Steffen later decided that the README carries no credit line. Steffen still has to choose a licence and get the author's sign-off on publishing their page and directory.
- **Writing style.** British English, short declarative sentences, factual tone.
- **Privacy.** Store no audio and no transcripts. Logs hold counts and timings only.
