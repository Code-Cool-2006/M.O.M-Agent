const { app, BrowserWindow, ipcMain, desktopCapturer } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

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
const STATE_DIR = path.join(require('os').homedir(), '.mom-agent');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const SETTINGS_FILE = path.join(STATE_DIR, 'settings.json');

// Load .env file only in local development so packaged apps do not bundle secrets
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

  mainWindow.once('ready-to-show', () => mainWindow.show());
}

if (!isSquirrelStartup) {
  app.whenReady().then(() => {
    loadDotEnv();
    fs.mkdirSync(STATE_DIR, { recursive: true });
    createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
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
function getSettings() {
  const defaults = {
    geminiModel: 'gemini-3.6-flash',
    geminiApiKey: app.isPackaged ? '' : (process.env.GEMINI_API_KEY || ''),
  };
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
      return { ...defaults, ...saved };
    }
  } catch { /* use defaults */ }
  return defaults;
}

ipcMain.handle('settings:get', () => getSettings());

ipcMain.handle('settings:save', (_e, settings) => {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
  if (settings.geminiApiKey) {
    process.env.GEMINI_API_KEY = settings.geminiApiKey;
  }
  return { ok: true };
});

// ── Gemini File API & Resilient Calling Helpers ────────────────────────
async function uploadFileToGemini(audioBuffer, mimeType, apiKey, sender) {
  const sizeMB = (audioBuffer.length / (1024 * 1024)).toFixed(1);
  if (sender) {
    sender.send('progress', {
      step: 'uploading',
      message: `Uploading meeting audio (${sizeMB} MB) to Gemini...`,
    });
  }

  const initRes = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${apiKey}`, {
    method: 'POST',
    headers: {
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(audioBuffer.length),
      'X-Goog-Upload-Header-Content-Type': mimeType || 'audio/webm',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      file: { display_name: `meeting_audio_${Date.now()}` },
    }),
    signal: AbortSignal.timeout(60000),
  });

  if (!initRes.ok) {
    const errText = await initRes.text();
    throw new Error(`Failed to initiate Gemini file upload (${initRes.status}): ${errText}`);
  }

  const uploadUrl = initRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('Gemini File API did not return an upload URL.');
  }

  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(audioBuffer.length),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: audioBuffer,
    signal: AbortSignal.timeout(180000),
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Failed to upload audio file data (${uploadRes.status}): ${errText}`);
  }

  const fileData = await uploadRes.json();
  let file = fileData?.file;
  if (!file || !file.name) {
    throw new Error('Gemini File API did not return valid file metadata.');
  }

  // Poll until file state becomes ACTIVE (essential for large audio files > 30 min)
  let pollAttempts = 0;
  const maxPollAttempts = 45; // Wait up to ~90s if file is being ingested
  while (file.state === 'PROCESSING' && pollAttempts < maxPollAttempts) {
    pollAttempts++;
    if (sender) {
      sender.send('progress', {
        step: 'uploading',
        message: `Processing meeting audio on Google servers (${pollAttempts * 2}s)...`,
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
    try {
      const checkRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/${file.name}?key=${apiKey}`, {
        signal: AbortSignal.timeout(15000),
      });
      if (checkRes.ok) {
        file = await checkRes.json();
      }
    } catch (pollErr) {
      console.warn('Error checking file status:', pollErr.message);
    }
  }

  if (file.state === 'FAILED') {
    throw new Error('Gemini audio processing failed on Google servers.');
  }

  return file;
}

async function deleteGeminiFile(fileName, apiKey) {
  if (!fileName) return;
  try {
    await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileName}?key=${apiKey}`, {
      method: 'DELETE',
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    console.warn(`Failed to clean up Gemini file ${fileName}:`, err.message);
  }
}

async function callGemini(model, apiKey, payload, sender) {
  const preferredModel = model || 'gemini-3.6-flash';

  // Priority list with currently active models and audio specialists
  const modelsToTry = Array.from(new Set([
    preferredModel,
    'gemini-3.6-flash',
    'gemini-3.8-flash',
    'gemini-3.5-transcribe',
    'gemini-3.7-flash',
  ])).filter(Boolean);

  let lastError = null;

  for (let mi = 0; mi < modelsToTry.length; mi++) {
    const m = modelsToTry[mi];
    const maxRetries = 3;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${apiKey}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(180000), // 3-minute timeout for heavy audio transcription
        });

        if (res.ok) {
          return await res.json();
        }

        const errText = await res.text();
        lastError = new Error(`Gemini API error [${m}] (${res.status}): ${errText}`);

        // If model doesn't exist or is deprecated (404), break immediately to try next fallback model
        if (res.status === 404) {
          console.warn(`Model ${m} returned 404, moving to next model...`);
          break;
        }

        const isTransient = res.status === 503 || res.status === 429 || res.status === 500 || res.status === 504;

        if (isTransient && attempt < maxRetries) {
          // Exponential backoff with jitter (5s, 10s, 20s...) so spikes in demand can subside
          const baseDelay = Math.pow(2, attempt) * 2500;
          const jitter = Math.floor(Math.random() * 1500);
          const delayMs = Math.min(25000, baseDelay + jitter);

          if (sender) {
            sender.send('progress', {
              step: 'retrying',
              message: `${m} busy (${res.status}). Retrying in ${Math.round(delayMs / 1000)}s (attempt ${attempt}/${maxRetries})...`,
            });
          }
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }

        // Retries exhausted for this model: break out to try next fallback model
        break;
      } catch (err) {
        lastError = err;
        if (attempt < maxRetries) {
          const delayMs = (attempt * 3000) + Math.floor(Math.random() * 1000);
          if (sender) {
            sender.send('progress', {
              step: 'retrying',
              message: `Connection glitch (${err.message}). Retrying in ${Math.round(delayMs / 1000)}s (attempt ${attempt}/${maxRetries})...`,
            });
          }
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        break;
      }
    }

    // If another fallback model is available, notify and try next
    if (mi < modelsToTry.length - 1 && sender) {
      sender.send('progress', {
        step: 'retrying',
        message: `${m} unavailable. Switching to fallback model (${modelsToTry[mi + 1]})...`,
      });
    }
  }

  throw lastError || new Error('All Gemini models failed to process request.');
}

async function transcribeAudioWithGemini(audioBuffer, mimeType, apiKey, model, sender) {
  let uploadedFile = null;
  try {
    // 1. Upload via Gemini File API and wait for ACTIVE status
    uploadedFile = await uploadFileToGemini(audioBuffer, mimeType, apiKey, sender);
    if (!uploadedFile || !uploadedFile.uri) {
      throw new Error('Gemini File API did not return a valid file URI.');
    }

    if (sender) {
      sender.send('progress', {
        step: 'transcribing',
        message: 'Transcribing meeting speech with Gemini AI...',
      });
    }

    const prompt = `You are an expert meeting transcription assistant.
Listen carefully to the recorded audio of this meeting and transcribe all spoken dialogue word-for-word.
Prepend approximate timestamps formatted as [MM:SS] to each line.
Example format:
[00:04] Alex: Good morning everyone, let's start the sync.
[00:12] Sarah: Thanks Alex, I have updated the release notes.
If there is no audible speech, return "[NO_SPEECH]".
Output only the raw transcript text, with no preamble or code fences.`;

    const payload = {
      contents: [
        {
          parts: [
            {
              fileData: {
                mimeType: uploadedFile.mimeType || mimeType || 'audio/webm',
                fileUri: uploadedFile.uri,
              },
            },
            { text: prompt },
          ],
        },
      ],
      generationConfig: {
        maxOutputTokens: 8192,
      },
    };

    const data = await callGemini(model, apiKey, payload, sender);
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return text.trim();
  } finally {
    // Always clean up the temporary uploaded audio from Google storage
    if (uploadedFile?.name) {
      await deleteGeminiFile(uploadedFile.name, apiKey);
    }
  }
}

async function generateMomWithGemini(transcript, title, apiKey, model, sender) {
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

  const prompt = `You are an expert executive secretary generating Minutes of Meeting (MOM) from a call transcript.
The transcript may contain filler words or transcription artifacts — ignore them.

Meeting title: ${title || 'Meeting'}

Transcript:
---
${cleanTx}
---

Return ONLY a valid JSON object (no markdown, no backticks, no commentary) adhering strictly to this schema:
{
  "title": string,
  "attendees": [string],
  "agenda": [string],
  "discussion_points": [string],
  "decisions": [string],
  "action_items": [{"task": string, "owner": string}],
  "next_steps": [string]
}`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
    },
  };

  const data = await callGemini(model, apiKey, payload, sender);
  let raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();

  try {
    return JSON.parse(raw);
  } catch {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) return JSON.parse(jsonMatch[0]);
    throw new Error('Failed to parse Gemini MOM JSON response.');
  }
}

// ── Unified Session Audio Processing ──────────────────────────────────
async function processSessionAudio(sessionId, sender) {
  const sessionDir = path.join(STATE_DIR, sessionId);
  if (!fs.existsSync(sessionDir)) {
    throw new Error('Session folder does not exist.');
  }

  let audioPath = path.join(sessionDir, 'audio.webm');
  let mimeType = 'audio/webm';
  if (!fs.existsSync(audioPath) || fs.statSync(audioPath).size === 0) {
    audioPath = path.join(sessionDir, 'audio.wav');
    mimeType = 'audio/wav';
  }

  if (!fs.existsSync(audioPath) || fs.statSync(audioPath).size === 0) {
    throw new Error('No audio file found in this session.');
  }

  const settings = getSettings();
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const msg = 'Gemini API Key is missing. Please configure your API key in Settings.';
    if (sender) sender.send('progress', { step: 'error', message: msg, sessionId });
    throw new Error(msg);
  }

  const model = settings.geminiModel || 'gemini-2.5-flash';
  const audioBuffer = fs.readFileSync(audioPath);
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

  // 1. Transcribe audio with Gemini File API
  if (sender) sender.send('progress', { step: 'transcribing', message: 'Transcribing meeting audio with Gemini...', sessionId });
  const transcript = await transcribeAudioWithGemini(audioBuffer, mimeType, apiKey, model, sender);
  fs.writeFileSync(txFile, transcript || '', 'utf-8');

  // 2. Generate structured MOM with Gemini
  if (sender) sender.send('progress', { step: 'summarizing', message: 'Generating Minutes of Meeting with Gemini...', sessionId });
  const mom = await generateMomWithGemini(transcript, title, apiKey, model, sender);
  fs.writeFileSync(momFile, JSON.stringify(mom, null, 2), 'utf-8');

  // 3. Save session metadata
  meta.title = meta.title || title;
  meta.session_id = sessionId;
  meta.started_at = meta.started_at || parseInt(sessionId.replace('session_', ''), 10) || (Date.now() / 1000);
  meta.ended_at = Date.now() / 1000;
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));

  if (sender) sender.send('progress', { step: 'done', message: 'Done!', sessionId });
  return { ok: true, sessionId };
}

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
