# MOM Agent (Local-First Edition)

100% Node.js / Electron desktop app that automates meeting minutes generation for any video call — Teams, Google Meet, Zoom, Slack, etc.

Captures system audio and microphone natively in Electron -> **continuously transcribes speech in real time on-device using local Whisper AI** -> generates structured Minutes of Meeting (MOM) locally using **Ollama (e.g. Llama 3.2)**. **100% private, on-device, and zero API keys required.**

## Features
- **Continuous Live Transcription:** Real-time on-device speech-to-text powered by native Transformers.js (ONNX Whisper). Live flowing transcript snippets appear on-screen with timestamps as the meeting happens.
- **Local LLM for Meeting Minutes (MOM):** Structured MOM generation (Agenda, Discussion Points, Decisions, Action Items with Owners, Next Steps) processed locally via Ollama (`llama3.2`, `qwen2.5`, `mistral`, etc.) or any OpenAI-compatible local endpoint.
- **Full Call Audio Capture:** Mixes system loopback audio and your microphone via Web Audio API.
- **Zero Python / Zero C++ Setup:** Runs completely within Electron and Node.js using native ONNX runtime. Works out of the box on any Windows PC.
- **100% Private Local AI:** Everything stays on your machine.
- **Session History & Archive:** Stored locally under `~/.mom-agent/` with search, transcript inspection, and Markdown exports.

## Requirements
- Node.js 18+ (for local development)
- [Ollama](https://ollama.com/) (for local LLM inference):
  ```bash
  ollama run llama3.2
  ```

## Development

```bash
npm install
npm start
```

## Running Tests

```bash
npm test
```

## Packaging

```bash
npm run make
```
Outputs standalone portable zip and Windows installer into `out/make/`.
