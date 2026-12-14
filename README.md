# Rebuild Readings

Turns a short spoken introduction into a playful reading and recommends European social platforms. See `SPEC.md`.

## Infercom probe

`npm run probe -- path/to/clip.wav` checks Infercom before the real client is trusted. It needs `INFERCOM_API_KEY` in the environment. `INFERCOM_BASE_URL`, `INFERCOM_TRANSCRIPTION_MODEL` and `INFERCOM_READING_MODEL` are optional overrides. It lists the models and their regions, sends the WAV to Whisper three ways (with language detection, with a language set and with `stream`), and asks Gemma for JSON. It ends with one line per open question. Record a few seconds of your own voice for the clip and keep it out of the repository. Without a path it sends a generated tone, which only checks that the format is accepted. The script never prints the key.

## Directory

`npm run build-directory -- path/to/gateway/data/directory.json` rebuilds `data/directory.json` from `prototype/directory.json` and a local copy of `steffentchr/gateway`'s directory. It keeps European platforms only and prints a report of what it dropped and what needs review. Commit the result: the service reads the committed file.
