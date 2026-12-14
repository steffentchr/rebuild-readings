# rebuild-readings

Rebuild Readings turns a short spoken self-introduction into a playful reading and recommends European social apps. It is a port of a claude.ai artifact prototype to a self-hosted Node/TypeScript service on Railway. Transcription and the reading both run on Infercom: Whisper Large v3 and Gemma 4 31B.

Read these before working:

- `SPEC.md`: the spec. It is also issue #1 and is the source of truth for scope and decisions.
- `HANDOFF.md`: context from the chat where this started. It covers the Infercom facts, the gateway directory, decisions taken and open questions.
- `prototype/index.html`: the exact design. Keep its look, markup, examples and flow. Replace only `claude.use('dictation')` and `claude.use('sample')`.
- `prototype/directory.json`: the original 691-app list, one of the two directory sources.

Rules:

- The repository is public. No secrets, and no TwentyThree internal material.
- Tests go through two seams: the WebSocket session and the reading endpoint. Infercom is faked behind one client module.
- Write in British English, in short declarative sentences.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `steffentchr/rebuild-readings`, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
