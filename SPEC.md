# Rebuild Reading: live voice backend on Infercom

## Problem Statement

The Rebuild "Profiles" prototype turns a short spoken self-introduction into a playful reading and recommends European social apps from the Rebuild directory. Today it only runs as a claude.ai artifact. That has four problems:

- Its microphone and transcription come from the artifact platform's built-in dictation. Viewers outside the owner's organisation never get it, so the people it is meant for cannot talk to it.
- The reading and the recommendations are written by Claude through the artifact platform. They cannot run on European infrastructure, and the prototype cannot be hosted anywhere else.
- Its directory is a flat list of about 690 apps, each with a name, host, country, category and a one-line reason. It holds nothing about what an app does, who it is for, which languages it speaks or whether it is still running. Recommendations can only be as good as that one line.
- It cannot be shared as a public link that works for anyone.

## Solution

A small, self-hosted web app in a new public repository, `steffentchr/rebuild-readings`, deployed by hand to Railway.

- The page looks and behaves like the original prototype: the same phone frame, mic button, examples, reading screen and recommendations screen.
- When the visitor taps the mic, the browser streams audio to the backend over a WebSocket. The backend notices pauses and transcribes each stretch of speech with Whisper Large v3 on Infercom. It sends text back while the visitor is still talking, so their words appear on screen as they speak.
- When the visitor stops, the backend asks Gemma 4 31B on Infercom for the reading and the app recommendations, using the same rules as the original prompt.
- The directory becomes a merged dataset. The prototype's list is combined with the richer records in `steffentchr/gateway`'s directory (summaries, audience, features, languages, apps, status). Only European services are kept.
- All inference runs on Infercom's EU-hosted models. The Infercom API key lives only on the server.

## User Stories

### Visitor: speaking

1. As a visitor, I want to open a public link and see the prototype straight away, so that I can try it without an account.
2. As a visitor, I want to tap one large mic button to start talking, so that starting is obvious.
3. As a visitor, I want the browser to ask for microphone permission only when I tap the mic, so that I'm not asked before I've decided to talk.
4. As a visitor, I want a clear "Get ready…" then "Go ahead, I'm listening" state, so that I know when to start.
5. As a visitor, I want my words to appear on screen while I'm still talking, so that I know I'm being heard.
6. As a visitor, I want the text of what I'm saying right now shown as provisional and then settled once I pause, so that I can see it firming up.
7. As a visitor, I want settled text never to jump around or disappear, so that the screen feels stable.
8. As a visitor, I want a pause in my speech to settle that phrase quickly, ideally within about a second, so that the feedback feels live.
9. As a visitor, I want to talk in Danish, English or another European language and have it transcribed correctly, so that I can use my own language.
10. As a visitor, I want to tap the mic again to stop, so that I control when I'm done.
11. As a visitor, I want the reading to start being made as soon as I stop, so that I don't have to press another button.
12. As a visitor, I want to be told to say a bit more if I stopped after only a few words, so that I don't get an empty reading.
13. As a visitor, I want the session to stop on its own after a sensible maximum length, so that a forgotten open mic doesn't run forever.
14. As a visitor, I want to cancel while the mic is still starting, so that an accidental tap costs nothing.

### Visitor: fallbacks

15. As a visitor who refuses the microphone, I want to type a few sentences instead, so that I can still get a reading.
16. As a visitor on a browser without microphone support, I want the typing box straight away, so that I'm not stuck.
17. As a visitor, I want a plain message if the connection drops while I talk, with what I said so far kept, so that I can carry on by typing or try again.
18. As a visitor, I want a plain message if transcription is busy or fails, so that I know it isn't my fault.
19. As a visitor, I want a plain message if the reading can't be made, with a way to try again, so that one failure doesn't end the visit.
20. As a visitor, I want the three built-in examples to work even when the backend or Infercom is down, so that the idea can always be shown.

### Visitor: reading and recommendations

21. As a visitor, I want a playful reading of two short paragraphs that fits on one phone screen, so that it's quick and fun to read.
22. As a visitor, I want the reading in the language I spoke, so that it feels personal.
23. As a visitor, I want the reading not to repeat my name or my city, so that it isn't creepy.
24. As a visitor, I want the phrases that led to recommendations highlighted in colour, so that I can see why each app was picked.
25. As a visitor, I want three to five recommendations, each tied to one highlighted phrase in the same colour, so that the link is obvious.
26. As a visitor, I want each recommendation to show the app's name, its site and one or two playful sentences, so that I can decide whether to look.
27. As a visitor, I want only European services recommended, so that the promise "swap Big Tech for a European platform" holds.
28. As a visitor, I want apps from my own country, or ones that work anywhere, preferred over ones local to another country, so that the recommendations are usable.
29. As a visitor, I want apps that are closed or clearly not running left out, so that I don't follow dead links.
30. As a visitor, I want apps that support my language preferred where it matters, so that I can actually use them.
31. As a visitor, I want each "why" line to stay true to what the app actually is, so that I'm not misled.
32. As a visitor, I want each app's name to link to its real site in a new tab, so that I can try it.
33. As a visitor, I want to go back from recommendations to the reading and from the reading to the start, so that I can try again.

### Visitor: trust

34. As a visitor, I want a short line saying my voice is transcribed in the EU and not stored, so that I feel safe talking.
35. As a visitor, I want nothing I say kept after my session, so that my introduction stays private.

### Owner (Steffen)

36. As the owner, I want the whole thing in one public GitHub repository, so that I can share and review it.
37. As the owner, I want to deploy it to Railway by hand from the repository with no code changes, so that hosting is simple.
38. As the owner, I want the Infercom API key and every other setting supplied as environment variables, so that no secret is ever in the repository.
39. As the owner, I want the service to refuse to start, with a clear log line, if the Infercom key is missing, so that a bad deploy is obvious.
40. As the owner, I want a health endpoint, so that Railway can check the service.
41. As the owner, I want the transcription model, the reading model and the Infercom base URL to be configurable, so that I can switch models without code changes.
42. As the owner, I want pause sensitivity, maximum segment length, interim update rate and maximum session length to be configurable, so that I can tune how live it feels.
43. As the owner, I want limits on concurrent sessions and on requests per visitor, so that a public link can't run up a large Infercom bill.
44. As the owner, I want WebSocket connections accepted only from the site's own origin, so that other sites can't use my backend.
45. As the owner, I want logs that show session counts, segment counts, latencies and errors but never audio or transcript text, so that I can operate it without collecting personal data.
46. As the owner, I want a repeatable command that rebuilds the merged directory from the two sources, so that I can refresh it when the gateway directory changes.
47. As the owner, I want the merge to report what it kept, what it dropped and why, so that I can check the European filter.
48. As the owner, I want the merged directory committed to the repository, so that a deploy doesn't depend on fetching another repository.
49. As the owner, I want the reading prompt kept in one place, so that I can adjust the tone without touching the server code.
50. As the owner, I want the service to run locally with one command, so that I can try changes before deploying.

### Directory curator

51. As a directory curator, I want every recommended app to come from the merged directory with its name spelled exactly, so that recommendations always point to real entries.
52. As a directory curator, I want the prototype's playful one-line reasons kept where they exist, so that the original voice survives.
53. As a directory curator, I want apps that are only in the gateway directory added when they are European, so that discovery grows.
54. As a directory curator, I want apps that are only in the prototype list kept when they are European, so that nothing is lost in the merge.

## Implementation Decisions

### Shape of the system

- One Node.js service, written in TypeScript. It serves the static page, a WebSocket endpoint for live transcription, an HTTP endpoint for the reading, and a health endpoint, all on Railway's assigned port.
- The page is a port of the original artifact. Its markup, styles, examples and screen flow are kept. Only its two platform calls change: the artifact dictation is replaced by a small client that streams audio over the WebSocket, and the artifact's Claude call is replaced by a request to the reading endpoint.
- No database and no other storage. Sessions live in memory and disappear when the socket closes.

### Modules

- **Infercom client.** The only module that talks to Infercom. It has two operations: transcribe a short audio clip into text, and generate a reading as JSON from a prompt. It holds the API key, base URL, model IDs, timeouts and retry policy. This is the single boundary that is faked in tests.
- **Segmenter.** A pure module that takes 16 kHz mono PCM frames and decides where speech starts, where it pauses and when a segment must be cut. It emits three kinds of event: speech started, interim checkpoint (speech is still going and enough new audio has arrived since the last update) and segment closed (a pause, the maximum segment length, or the session stopping). It uses an energy-based voice activity check with a pause hang-over, and every threshold is configurable. It does no I/O.
- **Transcription session.** One per WebSocket connection. It feeds frames to the segmenter, sends audio to the Infercom client on interim checkpoints and on segment close, keeps the ordered list of settled segments, and sends messages back to the browser. It drops interim results that arrive after a newer interim or after the segment's final result, so the screen never goes backwards. It enforces the maximum session length.
- **Reading service.** Builds the prompt from the visitor's text and the directory, calls the Infercom client, and validates the result. It keeps only apps that exist in the directory, ties each app to exactly one highlighted phrase, caps the list at six, and removes highlights that have no app. This is the same logic as the original page's shaping step, moved to the server.
- **Directory builder.** A script, run by hand, that reads the prototype's directory and the gateway directory. It merges, filters and writes one compact directory file into the repository, and prints a report.
- **Web page.** The ported prototype plus the audio capture client. The browser captures audio with an AudioWorklet, resamples it to 16 kHz mono, and sends 16-bit PCM frames of about 100 ms each.

### WebSocket contract

The browser sends binary messages containing PCM frames, and JSON control messages. The server sends JSON only. The shapes below are decisions, not code to copy.

```
client → server (JSON)
  { type: "start", lang?: "da" | "en" | … }   // lang is an optional hint
  { type: "stop" }                            // flush, finalise, close
client → server (binary)
  PCM16LE, 16 kHz, mono, ~100 ms per frame

server → client
  { type: "ready" }                            // session open, send audio
  { type: "speech" }                           // voice detected
  { type: "interim", seg: n, text }            // provisional text for segment n
  { type: "final",   seg: n, text }            // settled text for segment n
  { type: "done", text }                       // all segments joined, after stop
  { type: "error", code, message }             // code: busy | timeout | limit | upstream | bad_audio
```

- Segment numbers only ever go up. The browser shows all final texts in order, followed by the newest interim text for the open segment.
- The server sends `done` once every pending transcription has come back, then closes the socket.
- The browser handles `done` the same way the original page handled the end of dictation: if there are at least 20 characters, it requests the reading straight away; otherwise it asks the visitor to say a bit more.

### Reading contract

- HTTP POST with JSON `{ text }`, answered with JSON `{ paras, apps }`. `paras` is two paragraphs with highlights marked as `[[phrase]]`. Each item in `apps` has `name`, `host`, `why`, `because` (the exact highlighted phrase) and `hi` (the words in `why` to highlight). The colours for the highlights stay a browser concern, as in the original page.
- The server validates the result before replying. A result that fails validation is retried once. After that the endpoint returns an error, and the page shows its existing "Something went wrong" message.

### Infercom

- Transcription uses Infercom's OpenAI-compatible audio transcriptions endpoint with Whisper Large v3. Infercom's public model list gives the ID as `Whisper-Large-v3`; it must be confirmed against `/v1/models` before use. Each interim checkpoint and each closed segment is sent as a short WAV clip. When the visitor's language is unknown, Whisper detects it.
- Interim checkpoints transcribe the open segment from its start up to the newest audio, so each interim replaces the one before. This keeps interim text close to what the final will say, at the price of sending some audio more than once. The interim rate is configurable so the cost can be tuned.
- Readings use Gemma 4 31B through the OpenAI-compatible chat completions endpoint, asking for JSON output. Infercom's model list gives the ID as `gemma-4-31B-it`; it must be confirmed against `/v1/models` before use. Gemma 4 31B is listed among Infercom's EU sovereign models. Models that Infercom runs outside the EU, such as MiniMax M3.1 Flash, must not be configured.
- The prompt keeps every rule from the original prototype: second person; two short paragraphs of 45 to 80 words; warm and light; no name or city; the speaker's language; one highlighted phrase per app; only directory apps, spelled exactly; three to five apps; prefer the speaker's country or apps that work anywhere; playful "why" lines with no claims beyond the directory entry. It adds two rules: skip apps whose status is closed, and prefer apps that list the speaker's language.
- Calls to Infercom have timeouts. A failed transcription is retried once; if it fails again, the segment is reported as an error and the session carries on.

### Directory

- The gateway directory (`steffentchr/gateway`, `data/directory.json`, generated 2026-12-13) has 709 platforms. 697 are marked as tier `european` and 12 as `global` (Facebook, Instagram, LinkedIn, X, Threads, TikTok, YouTube, Reddit, Bluesky and others). 635 have an enriched card with a summary, audience, features, languages, web and app availability, a sign-up URL, a status (active, beta, unclear or closed) and whether the platform is social.
- The prototype list has 691 apps. 686 of them match a gateway entry by host or name, 5 are only in the prototype list, and 14 gateway entries are not in the prototype list.
- Merging: entries are matched by normalised host first, then by name. The merged entry keeps the prototype's playful one-line reason where there is one, and takes everything else from the gateway card.
- The European filter keeps an entry only if both of these hold: the gateway tier is `european` (or, for prototype-only entries, there is no gateway entry saying otherwise), and the country is a European country. This drops the `global` tier and any entry whose country is outside Europe. Entries whose country is unknown or missing are kept only if their tier is `european`, and they are listed in the report for review. Entries listing more than one country, such as "Norway, Ukraine", count as European if any of the countries is European.
- Entries with status `closed` are dropped. Entries with status `unclear` are kept and marked, so the prompt can weigh them lower.
- The written file is compact, one record per app. It holds the fields the prompt and the page need: name, host, country, category, the one-line reason, a short summary, audience, languages, status, and whether there is a web, iOS or Android app. Full crawl pages are not copied.
- The whole compact directory goes into every reading prompt. At about 700 entries it fits comfortably in Gemma's 128K context. No pre-filtering or embedding search is planned for this version.

### Configuration (Railway environment variables)

- Required: the Infercom API key.
- Optional, with defaults: the Infercom base URL; the transcription model ID; the reading model ID; the allowed origin; the voice-activity threshold; the pause length that closes a segment (around 600 ms); the maximum segment length (around 8 s); the interim interval (around 1 s); the maximum session length (around 60 s); the maximum number of concurrent sessions; and reading requests per IP per minute.
- The repository includes a Railway config file, so a new Railway service from the repository needs nothing beyond the environment variables.

### Privacy and safety

- Audio is held in memory only for as long as a segment needs it, and is never written to disk.
- Transcripts are not logged. Logs record counts, durations, latencies and error codes.
- The page states plainly that speech is transcribed by an EU-hosted service and not stored.
- What the visitor said is placed in the prompt inside a clearly marked block and labelled as data, not instructions, as in the original prompt.

## Testing Decisions

- A good test drives the system from the outside, the way the browser or Railway would. It checks only what comes back, never internal state. Tests do not care how the segmenter's thresholds are applied or how the prompt is worded. They care which messages and readings come out for given audio, text and Infercom responses.
- **Seam 1: the WebSocket session.** Tests start the real server in-process with a fake Infercom client, open a real WebSocket, send `start`, stream generated PCM (stretches of tone or noise for speech and silence for pauses), send `stop`, and check the message sequence. Cases:
  - speech, pause, speech produces interim and final messages for segments 0 and 1, then `done` with both texts joined in order;
  - a long unbroken utterance is cut at the maximum segment length;
  - interim results that arrive late, or out of order, are never sent after a newer interim or the final for the same segment;
  - a failed transcription is retried once, then produces an `error` while the session continues;
  - the maximum session length ends the session with `limit`;
  - a connection from a foreign origin is refused;
  - going over the concurrent session limit returns `busy`;
  - stopping in silence produces `done` with empty text.
- **Seam 2: the reading endpoint.** Tests post text to the real HTTP endpoint with a fake Infercom client that returns prepared JSON, and check the response. Cases:
  - a valid result passes through with apps matched to directory hosts;
  - an app that isn't in the directory is dropped;
  - a highlight with no app loses its marking;
  - two apps on one phrase keep only the first;
  - more than six apps are capped;
  - malformed JSON is retried once, then returns an error;
  - an empty or too-short text is rejected;
  - the rate limit returns 429.
- The fake Infercom client sits behind the Infercom client module, the one boundary to the outside. Nothing else is mocked.
- **Directory builder.** One test runs the builder on small fixture copies of both source files. It checks that global-tier, non-European and closed entries are dropped; that a matched entry keeps the prototype's reason and gains the gateway card; and that unknown-country entries show up in the report.
- **No prior art.** This is a new repository, so there are no existing tests to follow. Tests use Node's built-in test runner, or Vitest, plus a WebSocket client library, and run in CI on every push.
- **Manual check before each deploy.** One real run against Infercom from the browser, in Danish and in English, to confirm latency and quality. This is not automated, because it needs the real key and a real microphone.

## Out of Scope

- Accounts, sign-in, saved readings, sharing a reading by link, and analytics beyond server logs.
- Speaking the reading aloud (text-to-speech).
- A native app, or keeping the claude.ai artifact version in sync with this one.
- A provider-side streaming transcription API, and providers other than Infercom.
- Scaling across several instances: sessions are held in memory on one instance.
- Editing the directory by hand in this repository. It is rebuilt from its two sources.
- Setting up the Railway project, domain and environment variables. The owner does this by hand from the repository.
- Choosing a licence and getting the original author's sign-off on publishing their page and directory publicly.

## Further Notes

- Infercom details still to confirm before building:
  - whether Whisper Large v3 is available on the pay-per-token API or only on dedicated capacity;
  - the exact model IDs returned by `/v1/models`;
  - the accepted audio formats, size limit and rate limits for transcription;
  - whether Gemma's JSON output mode is supported.

  Infercom's pricing page lists Whisper Large v3 at €0.11 per million input tokens, and gpt-oss-120b and Gemma 4 31B as EU sovereign models.
- Interim transcription sends the open segment's audio more than once. If the cost or Infercom's rate limits become a problem, the first lever is a longer interim interval. The second is to drop interims and show only finals per pause.
- The repository is public. It must not contain the Infercom key, any internal TwentyThree material, or anything from TwentyThree's systems.
- The original page, its examples, the Rebuild logo and the prototype directory come from the prototype's author, who sent them to Steffen to turn into a working, shareable version. The README should credit the author and Rebuild.
