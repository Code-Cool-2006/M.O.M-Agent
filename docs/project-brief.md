## M.O.M-Agent Project Brief

**Purpose**: Local-first desktop app for capturing system & mic audio, transcribing meetings live via Whisper, and generating structured Minutes of Meeting (MOM) using Ollama LLM or heuristic NLP.

**Key Features**:
- Audio capture (system + mic)
- Real-time transcription via @xenova/transformers
- MOM generation with local Ollama LLM or fallback NLP
- Electron/React desktop UI
- Local processing (no cloud dependency)

**Technologies**:
- Node.js + Electron
- React 18
- Whisper AI (local inference)
- Ollama LLM integration
- Heuristic NLP fallback

**Use Case**: Professional meeting documentation without internet reliance.