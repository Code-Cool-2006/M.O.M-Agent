const { app, BrowserWindow, ipcMain, desktopCapturer } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const os = require('node:os');

// Enable WebGPU for in-renderer Local AI (WebLLM)
app.commandLine.appendSwitch('enable-unsafe-webgpu');

// Handle Windows Squirrel installer lifecycle events natively
function handleSquirrelEvent() {
  if (process.platform !== 'win32') return false;
  const cmd = process.argv[1];
  const target = path.basename(process.execPath);
  if (cmd === '--squirrel-install' || cmd === '--squirrel-updated') {
    const updateExe = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
    spawn(updateExe, ['--createShortcut=' + target], { detached: true }).on('close', () => app.quit());
    return true;
  }
  if (cmd === '--squirrel-uninstall') {
    const updateExe = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
    spawn(updateExe, ['--removeShortcut=' + target], { detached: true }).on('close', () => app.quit());
    return true;
  }
  if (cmd === '--squirrel-obsolete') {
    app.quit();
    return true;
  }
  return false;
}

const isSquirrelStartup = handleSquirrelEvent();

// ── Paths ──────────────────────────────────────────────────────────────
const STATE_DIR = path.join(os.homedir(), '.mom-agent');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const SETTINGS_FILE = path.join(STATE_DIR, 'settings.json');

// Load .env file only in local development
function loadDotEnv() {
  if (app.isPackaged) return;
  const envPath = path.join(app.getAppPath(), '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const idx = line.indexOf('=');
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (!process.env[key] && val) process.env[key] = val;
  }
}

// ── Window ─────────────────────────────────────────────────────────────
let mainWindow;

function createWindow() {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'assets', 'icon.png')
    : path.join(app.getAppPath(), 'assets', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#1e1e1e',
    icon: fs.existsSync(iconPath) ? iconPath : path.join(app.getAppPath(), 'assets', 'icon.ico'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Vite dev server in development, built file in production
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)
    );
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // Fallback to ensure window always displays even if ready-to-show is delayed
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
      mainWindow.focus();
    }
  }, 1000);
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  if (!isSquirrelStartup) {
    app.whenReady().then(() => {
      loadDotEnv();
      fs.mkdirSync(STATE_DIR, { recursive: true });

      // Clean up any stale state.json left behind by app closing or crash during recording
      if (fs.existsSync(STATE_FILE)) {
        try {
          const stale = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
          if (stale && stale.session_dir && fs.existsSync(stale.session_dir)) {
            const audioWebm = path.join(stale.session_dir, 'audio.webm');
            const audioWav = path.join(stale.session_dir, 'audio.wav');
            const txFile = path.join(stale.session_dir, 'transcript.txt');
            const hasData = (fs.existsSync(audioWebm) && fs.statSync(audioWebm).size > 0) ||
                            (fs.existsSync(audioWav) && fs.statSync(audioWav).size > 0) ||
                            (fs.existsSync(txFile) && fs.statSync(txFile).size > 0);
            if (!hasData) {
              try { fs.rmSync(stale.session_dir, { recursive: true, force: true }); } catch {}
            }
          }
        } catch {}
        try { fs.unlinkSync(STATE_FILE); } catch {}
      }

      createWindow();
    });

    app.on('window-all-closed', () => {
      if (process.platform !== 'darwin') app.quit();
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  }
}

// ── Window control IPC ─────────────────────────────────────────────────
ipcMain.on('app:minimize', () => mainWindow?.minimize());
ipcMain.on('app:maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.on('app:close', () => mainWindow?.close());

// ── Desktop Capturer (System Loopback Audio Source ID) ─────────────────
ipcMain.handle('desktop-capturer:get-sources', async () => {
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    return sources.map((s) => ({ id: s.id, name: s.name }));
  } catch (err) {
    console.error('Failed to get desktop sources:', err);
    return [];
  }
});

// ── Settings IPC ───────────────────────────────────────────────────────
function normalizeWhisperModelName(name) {
  if (!name || name === 'tiny' || name === 'Xenova/whisper-tiny.en') return 'Xenova/whisper-tiny.en';
  if (name === 'base' || name === 'Xenova/whisper-base.en') return 'Xenova/whisper-base.en';
  if (!name.includes('/')) return `Xenova/whisper-${name}.en`;
  return name;
}

const DEFAULT_WHISPER_MODEL = 'Xenova/whisper-tiny.en';
const DEFAULT_OLLAMA_ENDPOINT = 'http://localhost:11434';
const DEFAULT_LLM_MODEL = 'llama3.2:1b';

function getSettings() {
  const defaults = {
    provider: 'heuristic', // 'heuristic' (Option 4: 0 MB Offline) | 'webllm' (Option 3: WebGPU Local) | 'gemini' (Cloud) | 'local' (Ollama)
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: 'gemini-3.6-flash',
    webllmModel: 'SmolLM2-135M-Instruct-q4f16_1-MLC',
    ollamaEndpoint: DEFAULT_OLLAMA_ENDPOINT,
    ollamaModel: DEFAULT_LLM_MODEL,
    whisperModel: DEFAULT_WHISPER_MODEL,
    chunkInterval: 5,
  };
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
      const merged = { ...defaults, ...saved };
      if (!merged.geminiApiKey && process.env.GEMINI_API_KEY) {
        merged.geminiApiKey = process.env.GEMINI_API_KEY;
      }
      merged.whisperModel = normalizeWhisperModelName(merged.whisperModel);
      return merged;
    }
  } catch { /* use defaults */ }
  return defaults;
}

ipcMain.handle('settings:get', () => getSettings());

ipcMain.handle('settings:save', (_e, settings) => {
  const current = getSettings();
  const updated = { ...current, ...settings };
  updated.whisperModel = normalizeWhisperModelName(updated.whisperModel);
  if (updated.geminiApiKey) {
    process.env.GEMINI_API_KEY = updated.geminiApiKey;
  }
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(updated, null, 2));
  return { ok: true };
});

ipcMain.handle('llm:test-connection', async (_e, endpoint) => {
  return await checkOllamaHealth(endpoint);
});

// ── Whisper Speech-to-Text Engine ──────────────────────────────────────
let activeWhisperPipeline = null;
let activeWhisperModelName = null;
let whisperPipelinePromise = null;

const WHISPER_HALLUCINATIONS = new Set([
  'you', 'thank you', 'thank you.', 'thanks for watching', 'thanks for watching!',
  'subtitles by', 'subtitles by the amara.org community', '[blank_audio]', '[silence]',
  'bye.', 'bye', 'mbc', '.', '..', '...',
]);

function formatTimestamp(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}]`;
}

function calculateRms(float32Array) {
  if (!float32Array || float32Array.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < float32Array.length; i++) {
    sum += float32Array[i] * float32Array[i];
  }
  return Math.sqrt(sum / float32Array.length);
}

function cleanWhisperText(rawText) {
  if (!rawText) return '';
  const text = rawText.trim();
  const lower = text.toLowerCase().replace(/^[^\w]+|[^\w]+$/g, '');
  if (WHISPER_HALLUCINATIONS.has(lower) || text.length <= 1) {
    return '';
  }
  return text;
}

async function getWhisperPipeline(modelName = DEFAULT_WHISPER_MODEL, onProgress) {
  const targetModel = modelName || DEFAULT_WHISPER_MODEL;
  if (activeWhisperPipeline && activeWhisperModelName === targetModel) {
    return activeWhisperPipeline;
  }
  if (whisperPipelinePromise && activeWhisperModelName === targetModel) {
    return whisperPipelinePromise;
  }
  activeWhisperModelName = targetModel;
  whisperPipelinePromise = (async () => {
    const { pipeline, env } = await import('@xenova/transformers');
    const CACHE_DIR = path.join(os.homedir(), '.mom-agent', 'models');
    env.cacheDir = CACHE_DIR;
    env.allowLocalModels = true;
    const p = await pipeline('automatic-speech-recognition', targetModel, {
      progress_callback: (info) => {
        if (onProgress && info && info.status) onProgress(info);
      },
    });
    activeWhisperPipeline = p;
    return p;
  })();
  return whisperPipelinePromise;
}

async function transcribeChunk(float32Array, timeOffsetSeconds = 0, modelName = DEFAULT_WHISPER_MODEL) {
  if (!float32Array) return null;

  let samples = float32Array;
  if (samples instanceof ArrayBuffer) {
    samples = new Float32Array(samples);
  } else if (ArrayBuffer.isView(samples) && !(samples instanceof Float32Array)) {
    samples = new Float32Array(samples.buffer, samples.byteOffset, samples.byteLength / 4);
  }

  if (!samples || samples.length === 0) return null;

  const rms = calculateRms(samples);
  if (rms < 0.0035) return null;

  const transcriber = await getWhisperPipeline(modelName);
  const result = await transcriber(samples, {
    language: 'english',
    task: 'transcribe',
    chunk_length_s: 30,
    stride_length_s: 5,
  });

  const raw = (result?.text || '').trim();
  const text = cleanWhisperText(raw);
  if (!text) return null;

  const timestamp = formatTimestamp(timeOffsetSeconds);
  return {
    text: `${timestamp} ${text}`,
    rawText: text,
    timestamp,
    timeOffset: timeOffsetSeconds,
  };
}

async function transcribeAudioFile(filePath, modelName = DEFAULT_WHISPER_MODEL, sender) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Audio file not found: ${filePath}`);
  }
  if (sender) {
    sender.send('progress', {
      step: 'transcribing',
      message: 'Decoding audio file with FFmpeg...',
    });
  }

  const pcmBuffer = await new Promise((resolve, reject) => {
    const ffmpegProcess = spawn('ffmpeg', [
      '-hide_banner',
      '-loglevel', 'error',
      '-i', filePath,
      '-f', 'f32le',
      '-ar', '16000',
      '-ac', '1',
      'pipe:1',
    ]);
    const chunks = [];
    ffmpegProcess.stdout.on('data', (d) => chunks.push(d));
    ffmpegProcess.stderr.on('data', (err) => console.warn('ffmpeg stderr:', err.toString()));
    ffmpegProcess.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`FFmpeg exited with error code ${code}`));
    });
    ffmpegProcess.on('error', (err) => reject(err));
  });

  const sampleCount = Math.floor(pcmBuffer.length / 4);
  const float32Array = new Float32Array(pcmBuffer.buffer, pcmBuffer.byteOffset, sampleCount);
  const samplesPerChunk = 15 * 16000;
  const transcriptLines = [];

  const transcriber = await getWhisperPipeline(modelName, (info) => {
    if (sender && info.status === 'progress') {
      sender.send('progress', {
        step: 'transcribing',
        message: `Loading Whisper model (${Math.round(info.progress || 0)}%)...`,
      });
    }
  });

  const numChunks = Math.ceil(float32Array.length / samplesPerChunk);
  for (let i = 0; i < numChunks; i++) {
    const startSample = i * samplesPerChunk;
    const endSample = Math.min(startSample + samplesPerChunk, float32Array.length);
    const slice = float32Array.subarray(startSample, endSample);
    const offsetSeconds = Math.floor(startSample / 16000);

    const rms = calculateRms(slice);
    if (rms >= 0.0035) {
      if (sender) {
        sender.send('progress', {
          step: 'transcribing',
          message: `Transcribing audio chunk ${i + 1}/${numChunks} (${formatTimestamp(offsetSeconds)})...`,
        });
      }
      const res = await transcriber(slice, {
        language: 'english',
        task: 'transcribe',
        chunk_length_s: 30,
      });
      const cleaned = cleanWhisperText(res?.text || '');
      if (cleaned) {
        transcriptLines.push(`${formatTimestamp(offsetSeconds)} ${cleaned}`);
      }
    }
  }

  if (transcriptLines.length === 0) return '[NO_SPEECH]';
  return transcriptLines.join('\n');
}

// ── Local LLM Service (Ollama / OpenAI-Compatible) ─────────────────────
async function checkOllamaHealth(endpoint = DEFAULT_OLLAMA_ENDPOINT) {
  const cleanEndpoint = (endpoint || DEFAULT_OLLAMA_ENDPOINT).replace(/\/+$/, '');
  try {
    const res = await fetch(`${cleanEndpoint}/api/tags`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}: ${res.statusText}`, models: [] };
    }

    const data = await res.json();
    const models = Array.isArray(data?.models)
      ? data.models.map((m) => m.name || m.model).filter(Boolean)
      : [];

    return { ok: true, models };
  } catch (err) {
    try {
      const v1Res = await fetch(`${cleanEndpoint}/v1/models`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(3000),
      });
      if (v1Res.ok) {
        const v1Data = await v1Res.json();
        const models = Array.isArray(v1Data?.data)
          ? v1Data.data.map((m) => m.id).filter(Boolean)
          : [];
        return { ok: true, models, isV1: true };
      }
    } catch {}

    return {
      ok: false,
      error: `Could not connect to Ollama at ${cleanEndpoint}. Make sure Ollama is running. (${err.message})`,
      models: [],
    };
  }
}

async function generateMomLocal(transcript, title, options = {}) {
  const cleanTx = (transcript || '').trim();
  if (!cleanTx || cleanTx === '[NO_SPEECH]') {
    return {
      title: title || 'Meeting',
      attendees: [],
      agenda: [],
      discussion_points: ['No spoken conversation detected in the recording.'],
      decisions: [],
      action_items: [],
      next_steps: [],
    };
  }

  const endpoint = (options.endpoint || DEFAULT_OLLAMA_ENDPOINT).replace(/\/+$/, '');
  const model = options.model || DEFAULT_LLM_MODEL;
  const sender = options.sender;

  if (sender) {
    sender.send('progress', {
      step: 'summarizing',
      message: `Analyzing transcript with local LLM (${model})...`,
    });
  }

  const systemPrompt = `You are an expert executive secretary generating structured Minutes of Meeting (MOM) from a call transcript.
Ignore filler words, stutters, or minor speech recognition quirks.
Extract all key points, attendees, decisions, and action items with owners accurately.
You must reply ONLY with a valid JSON object matching this schema exactly:
{
  "title": "Meeting Title",
  "attendees": ["Person 1", "Person 2"],
  "agenda": ["Agenda item 1", "Agenda item 2"],
  "discussion_points": ["Key discussion point 1", "Key discussion point 2"],
  "decisions": ["Agreed decision 1", "Agreed decision 2"],
  "action_items": [{"task": "Task description", "owner": "Assigned person or Unassigned"}],
  "next_steps": ["Immediate next step 1"]
}`;

  const userPrompt = `Meeting Title: ${title || 'Meeting'}

Transcript:
---
${cleanTx}
---

Generate the Minutes of Meeting JSON now. Respond with JSON only.`;

  let rawResponse = '';
  let succeeded = false;

  try {
    const res = await fetch(`${endpoint}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        prompt: `${systemPrompt}\n\n${userPrompt}`,
        format: 'json',
        stream: false,
        options: {
          temperature: 0.2,
          num_ctx: 8192,
        },
      }),
      signal: AbortSignal.timeout(240000),
    });

    if (res.ok) {
      const data = await res.json();
      rawResponse = data.response || '';
      succeeded = true;
    }
  } catch (err) {
    console.warn(`Ollama native /api/generate attempt failed:`, err.message);
  }

  if (!succeeded) {
    try {
      const v1Url = endpoint.endsWith('/v1') ? `${endpoint}/chat/completions` : `${endpoint}/v1/chat/completions`;
      const res = await fetch(v1Url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.2,
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(240000),
      });

      if (res.ok) {
        const data = await res.json();
        rawResponse = data.choices?.[0]?.message?.content || '';
        succeeded = true;
      } else {
        const errBody = await res.text();
        throw new Error(`LLM endpoint error (${res.status}): ${errBody}`);
      }
    } catch (err) {
      throw new Error(`Failed to communicate with local LLM at ${endpoint}. Ensure Ollama is running ('ollama run ${model}'). (${err.message})`);
    }
  }

  let cleaned = rawResponse.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        parsed = JSON.parse(jsonMatch[0]);
      } catch {}
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Local LLM produced an invalid JSON response for the Minutes of Meeting.');
  }

  return {
    title: parsed.title || title || 'Meeting',
    attendees: Array.isArray(parsed.attendees) ? parsed.attendees : [],
    agenda: Array.isArray(parsed.agenda) ? parsed.agenda : [],
    discussion_points: Array.isArray(parsed.discussion_points) ? parsed.discussion_points : [],
    decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
    action_items: Array.isArray(parsed.action_items)
      ? parsed.action_items.map((item) => ({
          task: typeof item === 'string' ? item : (item.task || 'Task'),
          owner: typeof item === 'object' && item.owner ? item.owner : 'Team',
        }))
      : [],
    next_steps: Array.isArray(parsed.next_steps) ? parsed.next_steps : [],
  };
}

// ── Gemini Cloud AI Service (Zero Disk Space / Instant) ───────────────
async function generateMomWithGemini(transcript, title, apiKey, model = 'gemini-3.6-flash', sender) {
  const cleanTx = (transcript || '').trim();
  if (!cleanTx || cleanTx === '[NO_SPEECH]') {
    return {
      title: title || 'Meeting',
      attendees: [],
      agenda: [],
      discussion_points: ['No spoken conversation detected in the recording.'],
      decisions: [],
      action_items: [],
      next_steps: [],
    };
  }

  const prompt = `You are an expert executive secretary generating structured Minutes of Meeting (MOM) from a call transcript.
Ignore filler words, stutters, or minor speech recognition quirks.
Extract all key points, attendees, decisions, and action items with owners accurately.
Meeting Title: ${title || 'Meeting'}

Transcript:
---
${cleanTx}
---

Return ONLY a valid JSON object matching this schema exactly:
{
  "title": "${title || 'Meeting'}",
  "attendees": ["Person 1", "Person 2"],
  "agenda": ["Agenda item 1"],
  "discussion_points": ["Discussion point 1"],
  "decisions": ["Decision 1"],
  "action_items": [{"task": "Task description", "owner": "Assigned person or Team"}],
  "next_steps": ["Next step 1"]
}`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
    },
  };

  const modelsToTry = [model, 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-flash-latest'].filter(Boolean);
  let lastError = null;

  for (const m of modelsToTry) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(60000),
      });

      if (res.ok) {
        const data = await res.json();
        let raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
        raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
        const parsed = JSON.parse(raw);
        return {
          title: parsed.title || title || 'Meeting',
          attendees: Array.isArray(parsed.attendees) ? parsed.attendees : [],
          agenda: Array.isArray(parsed.agenda) ? parsed.agenda : [],
          discussion_points: Array.isArray(parsed.discussion_points) ? parsed.discussion_points : [],
          decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
          action_items: Array.isArray(parsed.action_items)
            ? parsed.action_items.map((item) => ({
                task: typeof item === 'string' ? item : (item.task || 'Task'),
                owner: typeof item === 'object' && item.owner ? item.owner : 'Team',
              }))
            : [],
          next_steps: Array.isArray(parsed.next_steps) ? parsed.next_steps : [],
        };
      } else {
        const errText = await res.text();
        lastError = new Error(`Gemini API error (${res.status}): ${errText}`);
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('Failed to generate MOM with Gemini.');
}

// ── Heuristic NLP Engine (Option 4: 0 MB Offline Instant) ──────────────
const HEURISTIC_NON_NAME_WORDS = new Set([
  'today', 'tomorrow', 'yesterday', 'everyone', 'everybody', 'anyone', 'someone',
  'thanks', 'thank', 'sorry', 'here', 'there', 'where', 'when', 'what', 'which',
  'now', 'please', 'let', 'lets', 'also', 'well', 'just', 'good', 'morning', 'afternoon',
  'evening', 'so', 'we', 'they', 'you', 'yes', 'yeah', 'yep', 'no', 'nope', 'team',
  'all', 'both', 'none', 'first', 'second', 'third', 'last', 'next', 'then', 'finally',
  'meeting', 'call', 'sync', 'project', 'sprint', 'update', 'status', 'issue', 'bug',
  'feature', 'item', 'agenda', 'minutes', 'notes', 'action', 'decision', 'step', 'steps',
]);

const HEURISTIC_FILLER_PATTERNS = [
  /^(?:um|uh|er|ah|like|you know|so yeah|basically|actually|right|okay|ok)\b/gi,
  /\b(?:um|uh|er|ah)\b/gi,
];

function cleanHeuristicSentence(str) {
  if (!str) return '';
  let s = str.trim();
  for (const pat of HEURISTIC_FILLER_PATTERNS) {
    s = s.replace(pat, ' ');
  }
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > 0) {
    s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  return s;
}

function extractHeuristicAttendees(lines) {
  const attendees = new Set();
  for (const line of lines) {
    const speakerMatch = line.match(/^(?:\[\d{2}:\d{2}\]\s*)?(?:\[([^\]]+)\]|([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s*:)/);
    if (speakerMatch) {
      const candidate = (speakerMatch[1] || speakerMatch[2] || '').trim();
      if (candidate && !HEURISTIC_NON_NAME_WORDS.has(candidate.toLowerCase()) && !/^\d+$/.test(candidate)) {
        attendees.add(candidate);
      }
    }
    const greetingMatches = line.matchAll(/\b(?:hi|hello|welcome|thanks|thank you)\s+([A-Z][a-z]+)\b/gi);
    for (const gm of greetingMatches) {
      const name = gm[1].trim();
      if (!HEURISTIC_NON_NAME_WORDS.has(name.toLowerCase())) {
        attendees.add(name.charAt(0).toUpperCase() + name.slice(1).toLowerCase());
      }
    }
    const assignMatches = line.matchAll(/\b([A-Z][a-z]+)\s+(?:will|shall|is going to|to|must|can)\s+/g);
    for (const am of assignMatches) {
      const name = am[1].trim();
      if (!HEURISTIC_NON_NAME_WORDS.has(name.toLowerCase()) && name.length >= 3) {
        attendees.add(name);
      }
    }
  }
  return Array.from(attendees);
}

function extractHeuristicAgenda(lines, fallbackTitle) {
  const agendaItems = [];
  const agendaRegexes = [
    /\b(?:agenda(?:\s+is|\s+today|\s*:|\s+items?)?|today we will discuss|let's discuss|let's review|we are here to|we're here to|purpose of (?:this|the) meeting is to|focus is on)\s+(?:to\s+)?([^.!?]+)/i,
    /\b(?:first item|topic 1|item 1|primary goal)\s*[:\-]?\s*([^.!?]+)/i,
  ];
  for (const line of lines) {
    for (const regex of agendaRegexes) {
      const match = line.match(regex);
      if (match && match[1]) {
        const item = cleanHeuristicSentence(match[1]);
        if (item.length > 5 && !agendaItems.includes(item)) {
          agendaItems.push(item);
        }
      }
    }
  }
  if (agendaItems.length === 0 && fallbackTitle && fallbackTitle !== 'Meeting') {
    agendaItems.push(`Discuss and review ${fallbackTitle}`);
  }
  return agendaItems;
}

function extractHeuristicDecisions(lines) {
  const decisions = [];
  const decisionRegexes = [
    /\b(?:we\s+)?(?:decided|agreed|concluded|settled|resolved|approved|confirmed)\s+(?:that\s+|to\s+|on\s+)?([^.!?]+)/i,
    /\b(?:consensus is|final call is|decision is|the decision was)\s*[:\-]?\s*([^.!?]+)/i,
    /\b(?:we will go with|we're going with|let's go with)\s+([^.!?]+)/i,
  ];
  for (const line of lines) {
    for (const regex of decisionRegexes) {
      const match = line.match(regex);
      if (match && match[1]) {
        const d = cleanHeuristicSentence(match[1]);
        if (d.length > 6 && !decisions.includes(d)) {
          decisions.push(d);
        }
      }
    }
  }
  return decisions;
}

function extractHeuristicActionItems(lines) {
  const actionItems = [];
  const seenTasks = new Set();
  for (const line of lines) {
    const ownerAction = line.match(/\b([A-Z][a-z]+)\s+(?:will|shall|is going to|to|must|should)\s+([^.!?]+)/i);
    if (ownerAction) {
      const candidateName = ownerAction[1].trim();
      const rawTask = ownerAction[2].trim();
      if (!HEURISTIC_NON_NAME_WORDS.has(candidateName.toLowerCase()) && rawTask.length > 4) {
        const owner = candidateName.charAt(0).toUpperCase() + candidateName.slice(1).toLowerCase();
        const task = cleanHeuristicSentence(rawTask);
        const key = `${owner}:${task.toLowerCase()}`;
        if (!seenTasks.has(key)) {
          seenTasks.add(key);
          actionItems.push({ task, owner });
          continue;
        }
      }
    }
    const selfAction = line.match(/\bI will\s+([^.!?]+)/i);
    if (selfAction && selfAction[1]) {
      const task = cleanHeuristicSentence(selfAction[1]);
      const key = `Speaker:${task.toLowerCase()}`;
      if (!seenTasks.has(key) && task.length > 4) {
        seenTasks.add(key);
        actionItems.push({ task, owner: 'Speaker / Owner' });
        continue;
      }
    }
    const imperative = line.match(/\b(?:action item|please|need to|make sure to|ensure|don't forget to|assigned to\s+([A-Z][a-z]+)?)\s*[:\-]?\s*([^.!?]+)/i);
    if (imperative) {
      const assigned = imperative[1] ? imperative[1].trim() : 'Team';
      const rawTask = (imperative[2] || imperative[0]).replace(/^(?:action item|please|need to|make sure to|ensure|don't forget to)\s*[:\-]?\s*/i, '').trim();
      const task = cleanHeuristicSentence(rawTask);
      const owner = (!HEURISTIC_NON_NAME_WORDS.has(assigned.toLowerCase()) && assigned !== 'Team')
        ? assigned.charAt(0).toUpperCase() + assigned.slice(1).toLowerCase()
        : 'Team';
      const key = `${owner}:${task.toLowerCase()}`;
      if (!seenTasks.has(key) && task.length > 4) {
        seenTasks.add(key);
        actionItems.push({ task, owner });
      }
    }
  }
  return actionItems;
}

function extractHeuristicNextSteps(lines) {
  const nextSteps = [];
  const nextStepRegexes = [
    /\b(?:next steps?|follow[- ]up|reconvene|next meeting|next sync|deadline|by next (?:week|month)|by tomorrow|by (?:monday|tuesday|wednesday|thursday|friday))\s*[:\s\-]+([^.!?]+)/i,
    /\b(?:schedule|set up)\s+(?:a\s+)?(?:follow[- ]up|sync|meeting|session)\s+([^.!?]+)/i,
  ];
  for (const line of lines) {
    for (const regex of nextStepRegexes) {
      const match = line.match(regex);
      if (match && match[1]) {
        const ns = cleanHeuristicSentence(match[1]);
        if (ns.length > 5 && !nextSteps.includes(ns)) {
          nextSteps.push(ns);
        }
      }
    }
  }
  return nextSteps;
}

function extractHeuristicDiscussionPoints(lines) {
  const points = [];
  const minLength = 20;
  for (const raw of lines) {
    const line = raw.replace(/^\[\d{2}:\d{2}\]\s*/, '').trim();
    if (line.length < minLength) continue;
    if (/^(?:can you hear me|testing|hello everyone|good morning|thanks everyone|bye|thank you)\b/i.test(line)) {
      continue;
    }
    const cleaned = cleanHeuristicSentence(line);
    if (cleaned.length >= minLength && !points.includes(cleaned)) {
      points.push(cleaned);
      if (points.length >= 8) break;
    }
  }
  if (points.length === 0 && lines.length > 0) {
    const combined = lines.map((l) => l.replace(/^\[\d{2}:\d{2}\]\s*/, '').trim()).filter(Boolean).join(' ');
    if (combined) {
      points.push(cleanHeuristicSentence(combined.slice(0, 150) + (combined.length > 150 ? '...' : '')));
    }
  }
  return points;
}

function generateMomHeuristic(transcript, title = 'Meeting') {
  const cleanTx = (transcript || '').trim();
  if (!cleanTx || cleanTx === '[NO_SPEECH]') {
    return {
      title: title || 'Meeting',
      attendees: [],
      agenda: [],
      discussion_points: ['No spoken conversation detected in the recording.'],
      decisions: [],
      action_items: [],
      next_steps: [],
    };
  }

  const rawLines = cleanTx
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const lines = [];
  for (const raw of rawLines) {
    const timestampMatch = raw.match(/^\[\d{2}:\d{2}\]\s*/);
    const prefix = timestampMatch ? timestampMatch[0] : '';
    const body = raw.slice(prefix.length);
    const sentences = body.split(/(?<=[.!?])\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
    if (sentences.length > 1) {
      for (const s of sentences) {
        lines.push(`${prefix}${s}`);
      }
    } else {
      lines.push(raw);
    }
  }

  const attendees = extractHeuristicAttendees(lines);
  const agenda = extractHeuristicAgenda(lines, title);
  const decisions = extractHeuristicDecisions(lines);
  const actionItems = extractHeuristicActionItems(lines);
  const nextSteps = extractHeuristicNextSteps(lines);
  const discussionPoints = extractHeuristicDiscussionPoints(lines);

  return {
    title: title || 'Meeting',
    attendees,
    agenda: agenda.length > 0 ? agenda : [`Review discussion items for ${title}`],
    discussion_points: discussionPoints.length > 0 ? discussionPoints : ['Key discussion points discussed during session.'],
    decisions,
    action_items: actionItems,
    next_steps: nextSteps.length > 0 ? nextSteps : ['Follow up on assigned action items.'],
  };
}

// ── WebLLM In-Renderer IPC Bridge (Option 3) ───────────────────────────
function generateMomWithRendererWebllm(sessionId, transcript, title, model) {
  return new Promise((resolve, reject) => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.webContents) {
      return reject(new Error('Renderer window is not ready or destroyed.'));
    }

    const channel = `webllm:result:${sessionId}`;
    const timeout = setTimeout(() => {
      ipcMain.removeAllListeners(channel);
      reject(new Error('WebGPU generation timed out.'));
    }, 120000);

    ipcMain.once(channel, (_event, result) => {
      clearTimeout(timeout);
      if (result && result.ok && result.mom) {
        resolve(result.mom);
      } else {
        reject(new Error(result?.error || 'WebGPU model generation failed.'));
      }
    });

    mainWindow.webContents.send('webllm:generate', {
      sessionId,
      transcript,
      title,
      model: model || 'SmolLM2-135M-Instruct-q4f16_1-MLC',
    });
  });
}

// ── Unified Session Audio Processing ──────────────────────────────────
async function processSessionAudio(sessionId, sender) {
  const sessionDir = path.join(STATE_DIR, sessionId);
  if (!fs.existsSync(sessionDir)) {
    throw new Error('Session folder does not exist.');
  }

  let audioPath = path.join(sessionDir, 'audio.webm');
  if (!fs.existsSync(audioPath) || fs.statSync(audioPath).size === 0) {
    audioPath = path.join(sessionDir, 'audio.wav');
  }

  const hasAudioFile = fs.existsSync(audioPath) && fs.statSync(audioPath).size > 0;
  const settings = getSettings();
  const txFile = path.join(sessionDir, 'transcript.txt');
  const momFile = path.join(sessionDir, 'mom.json');
  const metaFile = path.join(sessionDir, 'meta.json');

  let title = 'Meeting';
  let meta = {};
  if (fs.existsSync(metaFile)) {
    try {
      meta = JSON.parse(fs.readFileSync(metaFile, 'utf-8'));
      if (meta.title) title = meta.title;
    } catch {}
  }

  // 1. Obtain transcript: either from continuous live transcription or audio file transcription
  let transcript = '';
  if (fs.existsSync(txFile)) {
    try {
      transcript = fs.readFileSync(txFile, 'utf-8').trim();
    } catch {}
  }

  if (!transcript || transcript === '[NO_SPEECH]') {
    if (hasAudioFile) {
      if (sender) sender.send('progress', { step: 'transcribing', message: 'Transcribing meeting audio with local Whisper AI...', sessionId });
      try {
        transcript = await transcribeAudioFile(audioPath, settings.whisperModel, sender);
        fs.writeFileSync(txFile, transcript || '', 'utf-8');
      } catch (whisperErr) {
        console.warn('Audio file transcription failed:', whisperErr);
        transcript = '[NO_SPEECH]';
      }
    } else {
      transcript = '[NO_SPEECH]';
    }
  }

  // 2. Generate structured Minutes of Meeting (MOM)
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY;
  let mom;
  let effectiveProvider = settings.provider || 'heuristic';

  if (effectiveProvider === 'heuristic') {
    // Option 4: Local Heuristic NLP Engine (0 MB Disk Space, 100% Offline, Instant)
    if (sender) sender.send('progress', { step: 'summarizing', message: 'Generating Minutes of Meeting with Local NLP Engine (0 MB Offline)...', sessionId });
    mom = generateMomHeuristic(transcript, title);
    effectiveProvider = 'heuristic';
  } else if (effectiveProvider === 'webllm') {
    // Option 3: In-Browser WebGPU Local AI (SmolLM2 ~90 MB)
    if (sender) sender.send('progress', { step: 'summarizing', message: 'Generating MOM via WebGPU Local AI...', sessionId });
    try {
      mom = await generateMomWithRendererWebllm(sessionId, transcript, title, settings.webllmModel);
      effectiveProvider = 'webllm';
    } catch (webllmErr) {
      console.warn('WebGPU generation failed, falling back to Local Heuristic NLP:', webllmErr.message);
      if (sender) sender.send('progress', { step: 'summarizing', message: 'WebGPU unavailable, falling back to Local NLP Engine...', sessionId });
      mom = generateMomHeuristic(transcript, title);
      effectiveProvider = 'heuristic (fallback)';
    }
  } else if (effectiveProvider === 'local') {
    // Local Ollama (if installed & running)
    const health = await checkOllamaHealth(settings.ollamaEndpoint);
    if (health.ok) {
      const model = settings.ollamaModel || DEFAULT_LLM_MODEL;
      if (sender) sender.send('progress', { step: 'summarizing', message: `Generating MOM with Ollama (${model})...`, sessionId });
      mom = await generateMomLocal(transcript, title, {
        endpoint: settings.ollamaEndpoint,
        model,
        sender,
      });
      effectiveProvider = 'ollama';
    } else {
      // Seamless offline fallback to Heuristic Engine
      if (sender) sender.send('progress', { step: 'summarizing', message: 'Ollama offline. Generating MOM with Local NLP Engine (0 MB Offline)...', sessionId });
      mom = generateMomHeuristic(transcript, title);
      effectiveProvider = 'heuristic (fallback)';
    }
  } else {
    // Gemini Cloud AI (0 MB Disk Space)
    if (apiKey) {
      const model = settings.geminiModel || 'gemini-3.6-flash';
      if (sender) sender.send('progress', { step: 'summarizing', message: `Generating Minutes of Meeting with Gemini Cloud (${model})...`, sessionId });
      try {
        mom = await generateMomWithGemini(transcript, title, apiKey, model, sender);
        effectiveProvider = 'gemini';
      } catch (geminiErr) {
        console.warn('Gemini error, falling back to Heuristic NLP:', geminiErr.message);
        if (sender) sender.send('progress', { step: 'summarizing', message: 'Gemini unavailable, using Local NLP Engine...', sessionId });
        mom = generateMomHeuristic(transcript, title);
        effectiveProvider = 'heuristic (fallback)';
      }
    } else {
      if (sender) sender.send('progress', { step: 'summarizing', message: 'No Gemini API key. Generating MOM with Local NLP Engine (0 MB Offline)...', sessionId });
      mom = generateMomHeuristic(transcript, title);
      effectiveProvider = 'heuristic (fallback)';
    }
  }

  fs.writeFileSync(momFile, JSON.stringify(mom, null, 2), 'utf-8');

  // 3. Save session metadata
  meta.title = meta.title || title;
  meta.session_id = sessionId;
  meta.started_at = meta.started_at || parseInt(sessionId.replace('session_', ''), 10) || (Date.now() / 1000);
  meta.ended_at = Date.now() / 1000;
  meta.provider = effectiveProvider;
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));

  if (sender) sender.send('progress', { step: 'done', message: 'Done!', sessionId });
  return { ok: true, sessionId };
}

// ── Continuous Audio Chunk IPC ─────────────────────────────────────────
ipcMain.handle('session:chunk-audio', async (_e, { sessionId, pcmData, timeOffset }) => {
  try {
    if (!sessionId || !pcmData) return { ok: false };
    const sessionDir = path.join(STATE_DIR, sessionId);
    if (!fs.existsSync(sessionDir)) {
      fs.mkdirSync(sessionDir, { recursive: true });
    }

    const settings = getSettings();
    const result = await transcribeChunk(
      pcmData,
      timeOffset || 0,
      settings.whisperModel
    );

    if (result && result.text) {
      const txFile = path.join(sessionDir, 'transcript.txt');
      const prevText = fs.existsSync(txFile) ? fs.readFileSync(txFile, 'utf-8').trim() : '';
      const newContent = prevText ? `${prevText}\n${result.text}` : result.text;
      fs.writeFileSync(txFile, newContent, 'utf-8');

      mainWindow?.webContents?.send('transcript:chunk', {
        sessionId,
        ...result,
      });

      return { ok: true, chunk: result };
    }

    return { ok: true, chunk: null };
  } catch (err) {
    console.error('Error processing audio chunk:', err);
    return { ok: false, error: err.message };
  }
});

// ── Session IPC ────────────────────────────────────────────────────────
ipcMain.handle('session:start', async (_e, title) => {
  if (fs.existsSync(STATE_FILE)) {
    return { error: 'A session is already running.' };
  }

  const sessionId = `session_${Math.floor(Date.now() / 1000)}`;
  const sessionDir = path.join(STATE_DIR, sessionId);
  fs.mkdirSync(sessionDir, { recursive: true });

  const state = {
    title: title || 'Meeting',
    session_dir: sessionDir,
    session_id: sessionId,
    started_at: Date.now() / 1000,
  };
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

  return { ok: true, ...state };
});

ipcMain.handle('session:save-audio', async (_e, { sessionId, buffer }) => {
  try {
    const sessionDir = path.join(STATE_DIR, sessionId);
    if (!fs.existsSync(sessionDir)) {
      fs.mkdirSync(sessionDir, { recursive: true });
    }
    const audioPath = path.join(sessionDir, 'audio.webm');
    fs.writeFileSync(audioPath, Buffer.from(buffer));
    return { ok: true, audioPath };
  } catch (err) {
    console.error('Failed to save audio file:', err);
    return { error: err.message };
  }
});

ipcMain.handle('session:stop', async (event) => {
  if (!fs.existsSync(STATE_FILE)) {
    return { error: 'No active session.' };
  }

  const sender = event.sender;
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
  } catch {
    return { error: 'Failed to read active session.' };
  }

  try {
    sender.send('progress', { step: 'stopping', message: 'Finalizing recording...' });

    // Clean up active session state file
    try { fs.unlinkSync(STATE_FILE); } catch {}

    return await processSessionAudio(state.session_id, sender);
  } catch (err) {
    console.error('Stop session processing failed:', err);
    try { fs.unlinkSync(STATE_FILE); } catch {}
    sender.send('progress', { step: 'error', message: err.message || 'Processing failed.', sessionId: state?.session_id });
    return { error: err.message || 'Processing failed.' };
  }
});

ipcMain.handle('session:reprocess', async (event, sessionId) => {
  const sender = event.sender;
  try {
    return await processSessionAudio(sessionId, sender);
  } catch (err) {
    console.error(`Reprocessing session ${sessionId} failed:`, err);
    sender.send('progress', { step: 'error', message: err.message || 'Reprocessing failed.', sessionId });
    return { error: err.message || 'Reprocessing failed.' };
  }
});

ipcMain.handle('session:status', () => {
  if (!fs.existsSync(STATE_FILE)) return { recording: false };
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
    return { recording: true, ...state };
  } catch {
    return { recording: false };
  }
});

ipcMain.handle('session:list', () => {
  if (!fs.existsSync(STATE_DIR)) return [];
  const dirs = fs.readdirSync(STATE_DIR)
    .filter((d) => d.startsWith('session_'))
    .sort()
    .reverse();

  return dirs.map((d) => {
    const dir = path.join(STATE_DIR, d);
    const meta = {};
    const metaFile = path.join(dir, 'meta.json');
    const momFile = path.join(dir, 'mom.json');

    if (fs.existsSync(metaFile)) {
      try {
        Object.assign(meta, JSON.parse(fs.readFileSync(metaFile, 'utf-8')));
      } catch {}
    } else {
      const ts = parseInt(d.replace('session_', ''), 10);
      meta.started_at = ts;
      meta.title = 'Meeting';
      meta.session_id = d;
    }

    const audioWebm = path.join(dir, 'audio.webm');
    const audioWav = path.join(dir, 'audio.wav');
    meta.hasMom = fs.existsSync(momFile);
    meta.hasAudio = (fs.existsSync(audioWebm) && fs.statSync(audioWebm).size > 0) ||
                    (fs.existsSync(audioWav) && fs.statSync(audioWav).size > 0);
    meta.session_id = meta.session_id || d;
    return meta;
  });
});

ipcMain.handle('session:get-mom', (_e, sessionId) => {
  const momFile = path.join(STATE_DIR, sessionId, 'mom.json');
  if (!fs.existsSync(momFile)) return null;
  try {
    return JSON.parse(fs.readFileSync(momFile, 'utf-8'));
  } catch {
    return null;
  }
});

ipcMain.handle('session:get-transcript', (_e, sessionId) => {
  const txFile = path.join(STATE_DIR, sessionId, 'transcript.txt');
  if (!fs.existsSync(txFile)) return null;
  try {
    return fs.readFileSync(txFile, 'utf-8');
  } catch {
    return null;
  }
});

ipcMain.handle('session:delete', (_e, sessionId) => {
  const sessionDir = path.join(STATE_DIR, sessionId);
  if (fs.existsSync(sessionDir)) {
    fs.rmSync(sessionDir, { recursive: true, force: true });
  }
  return { ok: true };
});
