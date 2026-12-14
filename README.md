# Rebuild Readings

A visitor talks or types for twenty seconds about themselves. They get a short, playful reading and three to five European social platforms from the [Rebuild](https://www.rebuild.net/directory/) directory that suit them.

Speech is transcribed with Whisper Large v3 and the reading is written by Gemma 4 31B, both on [Infercom](https://infercom.ai/), which runs them in Germany. Nothing the visitor says or types is stored or logged, and no audio is kept.

`SPEC.md` is the spec, `GLOSSARY.md` the vocabulary and `docs/adr/` the decisions.

## Run it locally

You need Node.js 24 and an Infercom API key.

```sh
npm ci
INFERCOM_API_KEY=… npm start
```

Open http://localhost:3000. The three examples work without a key or a network. `npm test` runs the tests against a fake Infercom client, and `npm run typecheck` checks the types.

## Configuration

Everything is set through environment variables. Only `INFERCOM_API_KEY` is required. Without it the service refuses to start.

| Variable | Default | What it does |
| --- | --- | --- |
| `INFERCOM_API_KEY` | (required) | Infercom API key. |
| `PORT` | `3000` | Port to listen on. Railway sets it. |
| `INFERCOM_BASE_URL` | `https://api.infercom.ai/v1` | Infercom API base URL. |
| `INFERCOM_TRANSCRIPTION_MODEL` | `Whisper-Large-v3` | Transcription model. Use only models Infercom runs in the EU. |
| `INFERCOM_READING_MODEL` | `gemma-4-31B-it` | Reading model. Use only models Infercom runs in the EU. |
| `INFERCOM_TIMEOUT_MS` | `15000` | Timeout for one transcription request. |
| `READING_TIMEOUT_MS` | `45000` | Timeout for one reading request. |
| `VAD_THRESHOLD` | `0.02` | Loudness, from 0 to 1, that counts as voice. |
| `PAUSE_MS` | `600` | Silence that closes a segment. |
| `MIN_SPEECH_MS` | `200` | Voice needed before a segment counts as speech. Shorter sounds, such as clicks, are never sent. |
| `MAX_SEGMENT_MS` | `8000` | Longest segment before it is cut. |
| `INTERIM_MS` | `2000` | How often interims are requested while the visitor talks. Lower feels livelier but uses more of Infercom's rate limit. |
| `MAX_SESSION_MS` | `60000` | Longest a visitor can talk in one go. |
| `ALLOWED_ORIGIN` | (the site's own origin) | Origins allowed to open the WebSocket, comma-separated, such as `https://readings.example`. By default the page's origin must match the host Railway forwards. |
| `MAX_SESSIONS` | `4` | Visitors who can talk at the same time. More are told it is busy. A visitor takes a slot when they start talking. |
| `START_TIMEOUT_MS` | `10000` | How long a connection may stay open without starting to talk. |
| `READINGS_PER_MINUTE` | `5` | Readings one visitor can request per minute. More get 429. The visitor is identified by the `X-Real-IP` header Railway's proxy sets. |

There is no global cost cap. The concurrent session limit and the per-visitor reading limit are the only cost controls. Infercom's own rate limits apply on top: 150 transcription and 80 reading requests per window. Infercom's headers do not say how long the window is. One visitor talking with 2 s interims uses about 35 transcription requests a minute.

## Logs

The service logs one JSON line per event: `session_start`, `session_end` (segments, errors, duration), `session_refused` (origin or busy), `transcription` (interim or final, latency, audio length, error code) and `reading` (status, latency, number of platforms, error code). Logs never hold audio, or anything the visitor said or typed.

## Rebuild the directory

`npm run build-directory -- path/to/gateway/data/directory.json` rebuilds `data/directory.json` from `prototype/directory.json` and a local copy of `steffentchr/gateway`'s directory. It keeps European platforms only and prints a report of what it dropped and what needs review. Commit the result: the service reads the committed file.

## Infercom probe

`npm run probe -- path/to/clip.wav` checks Infercom before the real client is trusted. It needs `INFERCOM_API_KEY` in the environment. `INFERCOM_BASE_URL`, `INFERCOM_TRANSCRIPTION_MODEL` and `INFERCOM_READING_MODEL` are optional overrides. It lists the models and their regions, sends the WAV to Whisper three ways (with language detection, with a language set and with `stream`), and asks Gemma for JSON. It ends with one line per open question. Record a few seconds of your own voice for the clip and keep it out of the repository. Without a path it sends a generated tone, which only checks that the format is accepted. The script never prints the key.

## Deploy to Railway

Railway builds the repository with Railpack, which reads Node.js 24 from `.node-version` and starts the service with `npm start`. There is no Railway config file: Railway no longer lets new services use `railway.json`.

1. Create a service from this GitHub repository.
2. Under Variables, set `INFERCOM_API_KEY`. Set `ALLOWED_ORIGIN` too if the site is reached through more than one domain.
3. Under Settings, Deploy, set the health check path to `/health`.
4. Generate or attach a domain.
5. Run the pre-deploy check below.

## Pre-deploy check

Before each deploy, open the deployed page in a browser with a real microphone:

- [ ] Talk for about twenty seconds in Danish. Words appear while you talk and settle at each pause.
- [ ] The reading comes back in Danish within a few seconds, with highlighted phrases and recommendations that fit.
- [ ] Do the same in English.
- [ ] Each recommendation's link opens the platform's own site.
- [ ] Type an introduction instead of talking, and get a reading.
- [ ] The three examples still work.
- [ ] The Railway logs show event lines with counts and timings only.
