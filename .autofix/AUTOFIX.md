# Project: M.O.M-Agent

## What this project is
Local-first Node.js / Electron + React desktop app that captures system & mic audio, transcribes meetings live on-device via Whisper (`@xenova/transformers`), and generates structured Minutes of Meeting (MOM) via local Ollama LLM or an offline heuristic NLP fallback.

## How to run and test
- test: npm test
- direct test runner: node src/services/__tests__.js

## Rules
- CommonJS (`require` / `module.exports`) in `src/main.js`, `src/preload.js`, and `src/services/*.js`
- ES modules / React 18 JSX in `src/renderer/**`
- Never read or edit `.env`, `.git/`, or `forge.config.js` unless explicitly asked
- Every bug fix in `src/services/` must add or update an assertion in `src/services/__tests__.js` and pass `npm test`

## Where things are
- `src/main.js`, `src/preload.js` — Electron main process & IPC preload bridge
- `src/services/whisperService.js` — Whisper transcription, `formatTimestamp`, `calculateRms`, hallucination filter
- `src/services/localLlmService.js` — Ollama health check & local MOM generation
- `src/services/heuristicNlpService.js` — Offline heuristic NLP MOM extractor
- `src/services/__tests__.js` — Automated Node `assert` test suite (`npm test`)
- `src/renderer/` — React UI components, hooks (`useSession`, `useTimer`), and WebLLM renderer service
