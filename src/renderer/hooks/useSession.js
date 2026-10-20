import { useState, useEffect, useCallback, useRef } from 'react';

function downsampleTo16k(inputSamples, inputSampleRate) {
  if (inputSampleRate === 16000) return inputSamples;
  const ratio = inputSampleRate / 16000;
  const newLength = Math.round(inputSamples.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < inputSamples.length; i++) {
      accum += inputSamples[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : inputSamples[offsetBuffer];
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

export function useSession() {
  const [sessions, setSessions] = useState([]);
  const [status, setStatus] = useState({ recording: false });
  const [progress, setProgress] = useState({ step: null, message: '' }); // { step, message }
  const [errorMessage, setErrorMessage] = useState(null);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [liveTranscript, setLiveTranscript] = useState([]);

  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const audioCtxRef = useRef(null);
  const scriptNodeRef = useRef(null);
  const muteGainRef = useRef(null);
  const pcmAccumulatorRef = useRef([]);
  const activeStreamsRef = useRef([]);
  const activeSessionIdRef = useRef(null);
  const sessionStartTimeRef = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const [list, st] = await Promise.all([
        window.momAPI.listSessions(),
        window.momAPI.getStatus(),
      ]);
      setSessions(list || []);
      setStatus(st || { recording: false });
      if (st && st.recording && st.session_id) {
        activeSessionIdRef.current = st.session_id;
        setActiveSessionId(st.session_id);
      }
    } catch (err) {
      console.error('Failed to refresh sessions:', err);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Listen for progress updates from main process during stop/reprocess
  useEffect(() => {
    const unsub = window.momAPI.onProgress((data) => {
      if (data.sessionId) {
        activeSessionIdRef.current = data.sessionId;
        setActiveSessionId(data.sessionId);
      }
      if (data.step === 'error') {
        setProgress({ step: 'error', message: data.message || 'Processing failed.' });
        setErrorMessage(data.message || 'Processing failed.');
        refresh();
      } else {
        setProgress({ step: data.step, message: data.message || '' });
        if (data.step === 'done') {
          setTimeout(() => {
            setProgress({ step: null, message: '' });
            setErrorMessage(null);
            refresh();
          }, 1200);
        }
      }
    });
    return unsub;
  }, [refresh]);

  // Listen for live continuous transcription chunks from Whisper
  useEffect(() => {
    const unsubTranscript = window.momAPI.onTranscriptChunk((data) => {
      if (data && data.text) {
        setLiveTranscript((prev) => [
          ...prev,
          {
            id: `${data.timeOffset || Date.now()}_${Math.random()}`,
            timestamp: data.timestamp || '',
            text: data.rawText || data.text,
            fullText: data.text,
          },
        ]);
      }
    });
    return unsubTranscript;
  }, []);

  // Listen for WebLLM generation requests from main process (Option 3: WebGPU)
  useEffect(() => {
    if (!window.momAPI || !window.momAPI.onWebllmGenerate) return;
    const unsub = window.momAPI.onWebllmGenerate(async ({ sessionId, transcript, title, model }) => {
      try {
        setProgress({ step: 'summarizing', message: 'Initializing WebGPU shader engine...' });
        const { generateMomWithWebLlm } = await import('../services/webllmService.js');
        const mom = await generateMomWithWebLlm(transcript, title, model, (statusText) => {
          setProgress({ step: 'summarizing', message: statusText });
        });
        window.momAPI.sendWebllmResult(sessionId, { ok: true, mom });
      } catch (err) {
        console.warn('WebLLM generation failed in renderer:', err);
        window.momAPI.sendWebllmResult(sessionId, { ok: false, error: err.message });
      }
    });
    return unsub;
  }, []);

  // Clean up all active audio tracks, processors, and contexts
  const cleanupAudio = useCallback(() => {
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {}
    recorderRef.current = null;
    chunksRef.current = [];

    if (scriptNodeRef.current) {
      try {
        scriptNodeRef.current.disconnect();
        scriptNodeRef.current.onaudioprocess = null;
      } catch {}
      scriptNodeRef.current = null;
    }

    if (muteGainRef.current) {
      try {
        muteGainRef.current.disconnect();
      } catch {}
      muteGainRef.current = null;
    }

    pcmAccumulatorRef.current = [];

    activeStreamsRef.current.forEach((stream) => {
      try {
        stream.getTracks().forEach((t) => t.stop());
      } catch {}
    });
    activeStreamsRef.current = [];

    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
  }, []);

  const startSession = useCallback(async (title) => {
    setErrorMessage(null);
    setLiveTranscript([]);
    cleanupAudio();

    // 1. Initialize session in main process
    const result = await window.momAPI.startSession(title);
    if (!result || !result.ok) {
      setErrorMessage(result?.error || 'Failed to start session.');
      return result;
    }

    activeSessionIdRef.current = result.session_id;
    sessionStartTimeRef.current = Date.now();

    // 2. Acquire audio streams (system loopback + microphone)
    let systemStream = null;
    let micStream = null;

    try {
      const sources = await window.momAPI.getDesktopSources();
      const primarySource = sources && sources.length > 0 ? sources[0] : null;

      if (primarySource) {
        systemStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            mandatory: {
              chromeMediaSource: 'desktop',
            },
          },
          video: {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: primarySource.id,
            },
          },
        });
        // Release video track immediately; we only capture system audio
        systemStream.getVideoTracks().forEach((track) => track.stop());
        activeStreamsRef.current.push(systemStream);
      }
    } catch (err) {
      console.warn('System loopback audio capture unavailable, falling back to mic:', err);
    }

    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      activeStreamsRef.current.push(micStream);
    } catch (err) {
      console.warn('Microphone capture unavailable:', err);
    }

    // 3. Mix audio streams via Web Audio API
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const audioCtx = new AudioCtx();
    audioCtxRef.current = audioCtx;
    const destination = audioCtx.createMediaStreamDestination();

    let hasAudioTrack = false;
    if (systemStream && systemStream.getAudioTracks().length > 0) {
      const sysSource = audioCtx.createMediaStreamSource(new MediaStream(systemStream.getAudioTracks()));
      sysSource.connect(destination);
      hasAudioTrack = true;
    }

    if (micStream && micStream.getAudioTracks().length > 0) {
      const micSource = audioCtx.createMediaStreamSource(micStream);
      micSource.connect(destination);
      hasAudioTrack = true;
    }

    if (!hasAudioTrack) {
      cleanupAudio();
      const err = 'No audio stream available. Please check microphone/system audio permissions.';
      setErrorMessage(err);
      return { error: err };
    }

    // 4. Start recording full session via MediaRecorder with speech-optimized bitrate (48 kbps)
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';

    const recorder = new MediaRecorder(destination.stream, {
      mimeType,
      audioBitsPerSecond: 48000,
    });
    chunksRef.current = [];

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunksRef.current.push(e.data);
      }
    };

    recorder.start(1000); // 1-second chunks for permanent storage
    recorderRef.current = recorder;

    // 5. Setup continuous real-time chunk processor for Whisper live transcription
    let settings = {};
    try {
      settings = await window.momAPI.getSettings();
    } catch {}

    const chunkSeconds = Math.max(4, Math.min(15, settings?.chunkInterval || 6));
    const targetSampleCount = audioCtx.sampleRate * chunkSeconds;
    pcmAccumulatorRef.current = [];

    const bufferSize = 4096;
    const scriptNode = audioCtx.createScriptProcessor(bufferSize, 1, 1);
    scriptNodeRef.current = scriptNode;

    const muteGain = audioCtx.createGain();
    muteGain.gain.value = 0;
    muteGainRef.current = muteGain;

    scriptNode.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      pcmAccumulatorRef.current.push(new Float32Array(input));

      let totalLen = 0;
      for (let i = 0; i < pcmAccumulatorRef.current.length; i++) {
        totalLen += pcmAccumulatorRef.current[i].length;
      }

      if (totalLen >= targetSampleCount) {
        const merged = new Float32Array(totalLen);
        let offset = 0;
        for (let i = 0; i < pcmAccumulatorRef.current.length; i++) {
          merged.set(pcmAccumulatorRef.current[i], offset);
          offset += pcmAccumulatorRef.current[i].length;
        }
        pcmAccumulatorRef.current = [];

        const downsampled = downsampleTo16k(merged, audioCtx.sampleRate);
        const curSessionId = activeSessionIdRef.current;
        const elapsedSecs = Math.max(0, Math.floor((Date.now() - sessionStartTimeRef.current) / 1000) - chunkSeconds);

        if (curSessionId) {
          window.momAPI.sendAudioChunk(
            curSessionId,
            downsampled.buffer,
            elapsedSecs
          ).catch((err) => console.warn('Live chunk error:', err));
        }
      }
    };

    destination.connect(scriptNode);
    scriptNode.connect(muteGain);
    muteGain.connect(audioCtx.destination);

    await refresh();
    return { ok: true, session_id: result.session_id };
  }, [cleanupAudio, refresh]);

  const stopSession = useCallback(async () => {
    setProgress({ step: 'stopping', message: 'Finalizing recording and live transcription...' });
    setErrorMessage(null);

    const sessionId = activeSessionIdRef.current;
    const recorder = recorderRef.current;

    // Flush any remaining accumulated audio if at least ~1.5s
    if (pcmAccumulatorRef.current.length > 0 && audioCtxRef.current && sessionId) {
      try {
        let totalLen = 0;
        for (let i = 0; i < pcmAccumulatorRef.current.length; i++) {
          totalLen += pcmAccumulatorRef.current[i].length;
        }
        if (totalLen >= audioCtxRef.current.sampleRate * 1.5) {
          const merged = new Float32Array(totalLen);
          let offset = 0;
          for (let i = 0; i < pcmAccumulatorRef.current.length; i++) {
            merged.set(pcmAccumulatorRef.current[i], offset);
            offset += pcmAccumulatorRef.current[i].length;
          }
          const downsampled = downsampleTo16k(merged, audioCtxRef.current.sampleRate);
          const elapsedSecs = Math.max(0, Math.floor((Date.now() - sessionStartTimeRef.current) / 1000));
          await window.momAPI.sendAudioChunk(sessionId, downsampled.buffer, elapsedSecs);
        }
      } catch (err) {
        console.warn('Error flushing final audio chunk:', err);
      }
    }

    // Collect recorded audio
    if (recorder && recorder.state !== 'inactive') {
      try {
        if (typeof recorder.requestData === 'function') {
          recorder.requestData();
        }
      } catch {}
      await new Promise((resolve) => {
        recorder.onstop = () => setTimeout(resolve, 50);
        recorder.stop();
      });
    }

    // Package audio chunks into array buffer and send to main process
    if (sessionId) {
      const blob = chunksRef.current.length > 0
        ? new Blob(chunksRef.current, { type: 'audio/webm' })
        : new Blob([new Uint8Array(44)], { type: 'audio/wav' });
      const buffer = await blob.arrayBuffer();
      await window.momAPI.saveAudio(sessionId, new Uint8Array(buffer));
    }

    // Clean up streams & audio context
    cleanupAudio();

    // Trigger AI summarization and MOM generation in main process
    try {
      const result = await window.momAPI.stopSession();
      if (result && result.error) {
        setProgress({ step: 'error', message: result.error });
        setErrorMessage(result.error);
      }
      return result;
    } catch (err) {
      setProgress({ step: 'error', message: err.message || 'Error stopping session' });
      setErrorMessage(err.message || 'Error stopping session');
      return { error: err.message };
    }
  }, [cleanupAudio]);

  const reprocessSession = useCallback(async (sessionId) => {
    if (!sessionId) return;
    activeSessionIdRef.current = sessionId;
    setActiveSessionId(sessionId);
    setProgress({ step: 'uploading', message: 'Starting audio processing...' });
    setErrorMessage(null);

    try {
      const result = await window.momAPI.reprocessSession(sessionId);
      if (result && result.error) {
        setProgress({ step: 'error', message: result.error });
        setErrorMessage(result.error);
      }
      return result;
    } catch (err) {
      setProgress({ step: 'error', message: err.message || 'Reprocessing failed.' });
      setErrorMessage(err.message || 'Reprocessing failed.');
      return { error: err.message };
    }
  }, []);

  const dismissError = useCallback(() => {
    setProgress({ step: null, message: '' });
    setErrorMessage(null);
    refresh();
  }, [refresh]);

  const deleteSession = useCallback(async (sessionId) => {
    await window.momAPI.deleteSession(sessionId);
    await refresh();
  }, [refresh]);

  return {
    sessions,
    status,
    processing: progress.step,
    progressMessage: progress.message,
    activeSessionId,
    errorMessage,
    liveTranscript,
    dismissError,
    startSession,
    stopSession,
    reprocessSession,
    deleteSession,
    refresh,
  };
}
