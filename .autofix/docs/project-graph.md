# Project Graph Map: M.O.M-Agent

- **Total Project Files:** 34
- **Code Modules Indexed:** 22
- **Internal Dependency Edges:** 12

## Dependency Graph
- `src/renderer/App.jsx` → `src/renderer/components/MomViewer.jsx`
- `src/renderer/App.jsx` → `src/renderer/components/ProcessingSteps.jsx`
- `src/renderer/App.jsx` → `src/renderer/components/RecordingView.jsx`
- `src/renderer/App.jsx` → `src/renderer/components/SettingsPanel.jsx`
- `src/renderer/App.jsx` → `src/renderer/components/Sidebar.jsx`
- `src/renderer/App.jsx` → `src/renderer/components/TitleBar.jsx`
- `src/renderer/App.jsx` → `src/renderer/hooks/useSession.js`
- `src/renderer/components/RecordingView.jsx` → `src/renderer/hooks/useTimer.js`
- `src/renderer/main.jsx` → `src/renderer/App.jsx`
- `src/services/__tests__.js` → `src/services/heuristicNlpService.js`
- `src/services/__tests__.js` → `src/services/localLlmService.js`
- `src/services/__tests__.js` → `src/services/whisperService.js`

## Modules & Symbols
- **`src/renderer/App.jsx`** (116 lines): `App()`, `handleSelectSession()`, `handleNewMeeting()`, `handleSettingsClick()`, `handleDeleteSession()`, `renderContent()`
  - imports: `src/renderer/components/TitleBar.jsx`, `src/renderer/components/Sidebar.jsx`, `src/renderer/components/RecordingView.jsx`, `src/renderer/components/ProcessingSteps.jsx`, `src/renderer/components/MomViewer.jsx`, `src/renderer/components/SettingsPanel.jsx`, `src/renderer/hooks/useSession.js`
  - used by: `src/renderer/main.jsx`
- **`src/renderer/components/RecordingView.jsx`** (97 lines): `RecordingView()`, `handleToggle()`
  - imports: `src/renderer/hooks/useTimer.js`
  - used by: `src/renderer/App.jsx`
- **`src/services/__tests__.js`** (67 lines): `runTests()`
  - imports: `src/services/whisperService.js`, `src/services/localLlmService.js`, `src/services/heuristicNlpService.js`
- **`src/renderer/components/MomViewer.jsx`** (203 lines): `formatDate()`, `momToMarkdown()`, `MomViewer()`, `handleShowTranscript()`, `handleExport()`
  - used by: `src/renderer/App.jsx`
- **`src/renderer/components/ProcessingSteps.jsx`** (81 lines): `getStepState()`, `ProcessingSteps()`
  - used by: `src/renderer/App.jsx`
- **`src/renderer/components/SettingsPanel.jsx`** (440 lines): `SettingsPanel()`, `handleTestConnection()`, `handleSave()`, `update()`
  - used by: `src/renderer/App.jsx`
- **`src/renderer/components/Sidebar.jsx`** (75 lines): `formatDate()`, `Sidebar()`
  - used by: `src/renderer/App.jsx`
- **`src/renderer/components/TitleBar.jsx`** (42 lines): `TitleBar()`
  - used by: `src/renderer/App.jsx`
- **`src/renderer/hooks/useSession.js`** (447 lines): `downsampleTo16k()`, `useSession()`
  - used by: `src/renderer/App.jsx`
- **`src/renderer/hooks/useTimer.js`** (28 lines): `useTimer()`, `update()`
  - used by: `src/renderer/components/RecordingView.jsx`
- **`src/services/heuristicNlpService.js`** (287 lines): `cleanSentence()`, `extractAttendees()`, `extractAgenda()`, `extractDecisions()`, `extractActionItems()`, `extractNextSteps()`, `extractDiscussionPoints()`, `generateMomHeuristic()`
  - used by: `src/services/__tests__.js`
- **`src/services/localLlmService.js`** (212 lines): `checkOllamaHealth()`, `generateMomLocal()`
  - used by: `src/services/__tests__.js`
- **`src/services/whisperService.js`** (248 lines): `formatTimestamp()`, `calculateRms()`, `cleanWhisperText()`, `getPipeline()`, `transcribeChunk()`, `transcribeAudioFile()`
  - used by: `src/services/__tests__.js`
- **`src/renderer/main.jsx`** (11 lines): *(top-level script)*
  - imports: `src/renderer/App.jsx`
- **`forge.config.js`** (37 lines): *(top-level script)*
- **`src/main.js`** (1252 lines): `handleSquirrelEvent()`, `loadDotEnv()`, `createWindow()`, `normalizeWhisperModelName()`, `getSettings()`, `formatTimestamp()`, `calculateRms()`, `cleanWhisperText()`, `getWhisperPipeline()`, `transcribeChunk()`, `transcribeAudioFile()`, `checkOllamaHealth()`, `generateMomLocal()`, `generateMomWithGemini()`, `cleanHeuristicSentence()`, `extractHeuristicAttendees()`, `extractHeuristicAgenda()`, `extractHeuristicDecisions()`, `extractHeuristicActionItems()`, `extractHeuristicNextSteps()`, `extractHeuristicDiscussionPoints()`, `generateMomHeuristic()`, `generateMomWithRendererWebllm()`, `processSessionAudio()`
- **`src/preload.js`** (54 lines): `handler()`
- **`src/renderer/components/MeetingSummary.js`** (29 lines): `MeetingSummary()`
- **`src/renderer/services/webllmService.js`** (90 lines): `isWebGpuSupported()`, `generateMomWithWebLlm()`
- **`vite.main.config.mjs`** (10 lines): *(top-level script)*
- **`vite.preload.config.mjs`** (10 lines): *(top-level script)*
- **`vite.renderer.config.mjs`** (7 lines): *(top-level script)*

## Other Files
`.gitignore`, `README.md`, `assets/icon.ico`, `assets/icon.png`, `autofix.bat`, `docs/project-brief.md`, `index.html`, `package-lock.json`, `package.json`, `src/renderer/assets/icon.png`, `src/renderer/index.css`, `src/renderer/index.html`
