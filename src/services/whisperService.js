const { pipeline, env } = require('@xenova/transformers');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

// Cache models locally in user's .mom-agent directory
const CACHE_DIR = path.join(os.homedir(), '.mom-agent', 'models');
env.cacheDir = CACHE_DIR;
env.allowLocalModels = true;

const DEFAULT_WHISPER_MODEL = 'Xenova/whisper-tiny.en';

let activePipeline = null;
let activeModelName = null;
let pipelinePromise = null;

// Filter out common Whisper hallucinated artifacts during pauses or low volume
const HALLUCINATIONS = new Set([
  'you',
  'thank you',
  'thank you.',
  'thanks for watching',
  'thanks for watching!',
  'subtitles by',
  'subtitles by the amara.org community',
  '[blank_audio]',
  '[silence]',
  'bye.',
  'bye',
  'mbc',
  '.',
  '..',
  '...',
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
  let text = rawText.trim();
  const lower = text.toLowerCase().replace(/^[^\w]+|[^\w]+$/g, '');
  if (HALLUCINATIONS.has(lower) || text.length <= 1) {
    return '';
  }
  return text;
}

/**
 * Returns or initializes the Whisper pipeline instance.
 * @param {string} modelName Model identifier
 * @param {Function} [onProgress] Optional progress callback during model load
 * @returns {Promise<any>} Whisper pipeline
 */
async function getPipeline(modelName = DEFAULT_WHISPER_MODEL, onProgress) {
  const targetModel = modelName || DEFAULT_WHISPER_MODEL;
  if (activePipeline && activeModelName === targetModel) {
    return activePipeline;
  }

  if (pipelinePromise && activeModelName === targetModel) {
    return pipelinePromise;
  }

  activeModelName = targetModel;
  pipelinePromise = pipeline('automatic-speech-recognition', targetModel, {
    progress_callback: (info) => {
      if (onProgress && info && info.status) {
        onProgress(info);
      }
    },
  }).then((p) => {
    activePipeline = p;
    return p;
  });

  return pipelinePromise;
}

/**
 * Transcribes a 16kHz mono Float32Array audio chunk.
 * @param {Float32Array} float32Array Raw 16kHz PCM audio samples
 * @param {number} timeOffsetSeconds Timestamp offset for this chunk
 * @param {string} modelName Whisper model name
 * @returns {Promise<{ text: string, rawText: string, timestamp: string, timeOffset: number } | null>}
 */
async function transcribeChunk(float32Array, timeOffsetSeconds = 0, modelName = DEFAULT_WHISPER_MODEL) {
  if (!float32Array) return null;

  let samples = float32Array;
  if (samples instanceof ArrayBuffer) {
    samples = new Float32Array(samples);
  } else if (ArrayBuffer.isView(samples) && !(samples instanceof Float32Array)) {
    samples = new Float32Array(samples.buffer, samples.byteOffset, samples.byteLength / 4);
  }

  if (!samples || samples.length === 0) return null;

  // Check audio volume to prevent phantom hallucinations on dead silence
  const rms = calculateRms(samples);
  if (rms < 0.0035) {
    return null; // Skip silence
  }

  const transcriber = await getPipeline(modelName);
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

/**
 * Transcribes an entire audio file (webm, wav, etc.) using ffmpeg decoding + Whisper.
 * @param {string} filePath Absolute path to audio file
 * @param {string} modelName Whisper model
 * @param {object} sender Electron IPC sender for progress updates
 * @returns {Promise<string>} Full timestamped transcript
 */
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

  // Use ffmpeg to decode audio file into 16kHz 32-bit float mono PCM via stdout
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
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new Error(`FFmpeg exited with error code ${code}`));
      }
    });
    ffmpegProcess.on('error', (err) => reject(err));
  });

  const sampleCount = Math.floor(pcmBuffer.length / 4);
  const float32Array = new Float32Array(
    pcmBuffer.buffer,
    pcmBuffer.byteOffset,
    sampleCount
  );

  const totalDurationSeconds = sampleCount / 16000;
  const chunkSeconds = 15;
  const samplesPerChunk = chunkSeconds * 16000;
  const transcriptLines = [];

  const transcriber = await getPipeline(modelName, (info) => {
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

  if (transcriptLines.length === 0) {
    return '[NO_SPEECH]';
  }

  return transcriptLines.join('\n');
}

module.exports = {
  DEFAULT_WHISPER_MODEL,
  formatTimestamp,
  calculateRms,
  getPipeline,
  transcribeChunk,
  transcribeAudioFile,
};
