import React, { useState, useEffect } from 'react';

export default function SettingsPanel() {
  const [settings, setSettings] = useState({
    provider: 'heuristic', // 'heuristic' | 'webllm' | 'gemini' | 'local'
    geminiApiKey: '',
    geminiModel: 'gemini-3.6-flash',
    webllmModel: 'SmolLM2-135M-Instruct-q4f16_1-MLC',
    ollamaEndpoint: 'http://localhost:11434',
    ollamaModel: 'llama3.2:1b',
    whisperModel: 'Xenova/whisper-tiny.en',
    chunkInterval: 5,
  });
  const [saved, setSaved] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [webGpuAvailable, setWebGpuAvailable] = useState(null);
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState(null);
  const [detectedModels, setDetectedModels] = useState([]);

  useEffect(() => {
    window.momAPI.getSettings().then((data) => {
      if (data) {
        setSettings((prev) => ({ ...prev, ...data }));
      }
    });

    if (typeof navigator !== 'undefined' && navigator.gpu) {
      navigator.gpu
        .requestAdapter()
        .then((adapter) => setWebGpuAvailable(Boolean(adapter)))
        .catch(() => setWebGpuAvailable(false));
    } else {
      setWebGpuAvailable(false);
    }
  }, []);

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setConnectionStatus(null);
    try {
      const res = await window.momAPI.testLlmConnection(settings.ollamaEndpoint || 'http://localhost:11434');
      if (res && res.ok) {
        setConnectionStatus({
          ok: true,
          message: `Connected successfully! Found ${res.models?.length || 0} installed model(s).`,
        });
        if (res.models && res.models.length > 0) {
          setDetectedModels(res.models);
        }
      } else {
        setConnectionStatus({
          ok: false,
          message: res?.error || 'Could not connect. Ensure Ollama is running (`ollama serve`).',
        });
      }
    } catch (err) {
      setConnectionStatus({
        ok: false,
        message: err.message || 'Connection failed.',
      });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSave = async () => {
    await window.momAPI.saveSettings(settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const update = (key, value) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
  };

  const provider = settings.provider || 'heuristic';

  return (
    <div className="settings">
      <h1 className="settings__title">Settings</h1>
      <p className="settings__subtitle">
        Configure how M.O.M Agent transcribes audio and generates structured meeting minutes.
      </p>

      {/* Provider Selector Tabs */}
      <div className="settings__group">
        <label className="settings__label">AI Engine Provider (Select Low-Storage Option)</label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px', background: 'rgba(255, 255, 255, 0.03)', padding: '6px', borderRadius: '12px', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
          <button
            type="button"
            className="settings__test-btn"
            style={{
              padding: '10px 12px',
              height: 'auto',
              background: provider === 'heuristic' ? '#6366f1' : 'transparent',
              color: provider === 'heuristic' ? '#ffffff' : '#94a3b8',
              fontWeight: provider === 'heuristic' ? 600 : 500,
              boxShadow: provider === 'heuristic' ? '0 4px 12px rgba(99, 102, 241, 0.35)' : 'none',
              border: 'none',
              textAlign: 'left',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
            onClick={() => update('provider', 'heuristic')}
          >
            <span style={{ fontSize: '13px' }}>⚡ Local NLP Engine</span>
            <span style={{ fontSize: '11px', opacity: 0.85 }}>0 MB Disk • 100% Offline • Instant</span>
          </button>

          <button
            type="button"
            className="settings__test-btn"
            style={{
              padding: '10px 12px',
              height: 'auto',
              background: provider === 'webllm' ? '#6366f1' : 'transparent',
              color: provider === 'webllm' ? '#ffffff' : '#94a3b8',
              fontWeight: provider === 'webllm' ? 600 : 500,
              boxShadow: provider === 'webllm' ? '0 4px 12px rgba(99, 102, 241, 0.35)' : 'none',
              border: 'none',
              textAlign: 'left',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
            onClick={() => update('provider', 'webllm')}
          >
            <span style={{ fontSize: '13px' }}>🎮 WebGPU Local AI</span>
            <span style={{ fontSize: '11px', opacity: 0.85 }}>SmolLM2 (~90 MB) • In-Browser GPU</span>
          </button>

          <button
            type="button"
            className="settings__test-btn"
            style={{
              padding: '10px 12px',
              height: 'auto',
              background: provider === 'gemini' ? '#6366f1' : 'transparent',
              color: provider === 'gemini' ? '#ffffff' : '#94a3b8',
              fontWeight: provider === 'gemini' ? 600 : 500,
              boxShadow: provider === 'gemini' ? '0 4px 12px rgba(99, 102, 241, 0.35)' : 'none',
              border: 'none',
              textAlign: 'left',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
            onClick={() => update('provider', 'gemini')}
          >
            <span style={{ fontSize: '13px' }}>☁️ Gemini Cloud AI</span>
            <span style={{ fontSize: '11px', opacity: 0.85 }}>0 MB Disk • High Quality</span>
          </button>

          <button
            type="button"
            className="settings__test-btn"
            style={{
              padding: '10px 12px',
              height: 'auto',
              background: provider === 'local' ? '#6366f1' : 'transparent',
              color: provider === 'local' ? '#ffffff' : '#94a3b8',
              fontWeight: provider === 'local' ? 600 : 500,
              boxShadow: provider === 'local' ? '0 4px 12px rgba(99, 102, 241, 0.35)' : 'none',
              border: 'none',
              textAlign: 'left',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
            onClick={() => update('provider', 'local')}
          >
            <span style={{ fontSize: '13px' }}>🦙 Ollama Local</span>
            <span style={{ fontSize: '11px', opacity: 0.85 }}>Requires External Daemon</span>
          </button>
        </div>
      </div>

      {/* Option 4: Local Heuristic NLP Details */}
      {provider === 'heuristic' && (
        <div className="settings__group" style={{ background: 'rgba(34, 197, 94, 0.08)', padding: '16px', borderRadius: '10px', border: '1px solid rgba(34, 197, 94, 0.25)' }}>
          <div style={{ fontWeight: 600, fontSize: '14px', color: '#86efac', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>⚡ Zero Disk Space (0 MB) & 100% Offline</span>
            <span style={{ fontSize: '11px', background: 'rgba(34, 197, 94, 0.2)', padding: '2px 8px', borderRadius: '12px', color: '#4ade80' }}>Recommended for low storage</span>
          </div>
          <div style={{ fontSize: '13px', color: '#cbd5e1', lineHeight: 1.6 }}>
            Our built-in rule-based NLP engine intelligently parses spoken dialogues, automatically extracting:
          </div>
          <ul style={{ margin: '8px 0 0 18px', padding: 0, fontSize: '12px', color: '#94a3b8', lineHeight: 1.6 }}>
            <li><strong>Attendees:</strong> Automatically detected from speaker introductions and greeting patterns.</li>
            <li><strong>Agendas:</strong> Key topics and meeting objectives outlined in the discussion.</li>
            <li><strong>Decisions:</strong> Explicit resolutions, agreed items, and approvals.</li>
            <li><strong>Action Items:</strong> Commitments mapped directly to owners (e.g. <em>"Alice will test the API"</em>).</li>
            <li><strong>Next Steps:</strong> Deadlines, follow-up dates, and scheduled reviews.</li>
          </ul>
        </div>
      )}

      {/* Option 3: WebGPU WebLLM Details */}
      {provider === 'webllm' && (
        <>
          <div className="settings__group" style={{ background: 'rgba(99, 102, 241, 0.08)', padding: '16px', borderRadius: '10px', border: '1px solid rgba(99, 102, 241, 0.25)' }}>
            <div style={{ fontWeight: 600, fontSize: '14px', color: '#c7d2fe', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>🎮 In-Browser WebGPU AI</span>
              {webGpuAvailable === true && (
                <span style={{ fontSize: '11px', background: 'rgba(34, 197, 94, 0.2)', padding: '2px 8px', borderRadius: '12px', color: '#4ade80' }}>
                  🟢 WebGPU Ready
                </span>
              )}
              {webGpuAvailable === false && (
                <span style={{ fontSize: '11px', background: 'rgba(239, 68, 68, 0.2)', padding: '2px 8px', borderRadius: '12px', color: '#f87171' }}>
                  ⚠️ WebGPU not detected (auto-falls back to Local NLP)
                </span>
              )}
            </div>
            <div style={{ fontSize: '12px', color: '#94a3b8', lineHeight: 1.5 }}>
              Executes compact LLM weights inside Chromium via GPU compute shaders. No external software or background services required.
            </div>
          </div>

          <div className="settings__group">
            <label className="settings__label">WebGPU Model</label>
            <select
              className="settings__select"
              value={settings.webllmModel || 'SmolLM2-135M-Instruct-q4f16_1-MLC'}
              onChange={(e) => update('webllmModel', e.target.value)}
            >
              <option value="SmolLM2-135M-Instruct-q4f16_1-MLC">SmolLM2 135M (~90 MB — Recommended for Low Storage)</option>
              <option value="Qwen2.5-0.5B-Instruct-q4f16_1-MLC">Qwen 2.5 0.5B (~350 MB — Higher Accuracy)</option>
            </select>
            <p className="settings__hint">
              Cached locally in your browser storage upon first use. If WebGPU is unavailable on your system, it automatically falls back to the Local NLP Engine.
            </p>
          </div>
        </>
      )}

      {/* Gemini Cloud Details */}
      {provider === 'gemini' && (
        <>
          <div className="settings__group" style={{ background: 'rgba(99, 102, 241, 0.08)', padding: '14px 16px', borderRadius: '10px', border: '1px solid rgba(99, 102, 241, 0.2)' }}>
            <div style={{ fontWeight: 600, fontSize: '13px', color: '#c7d2fe', marginBottom: '4px' }}>
              ⚡ 0 MB Disk Space Required
            </div>
            <div style={{ fontSize: '12px', color: '#94a3b8', lineHeight: 1.5 }}>
              Generates structured Meeting Minutes using Google Gemini Flash. Zero local storage or model download needed.
            </div>
          </div>

          <div className="settings__group">
            <label className="settings__label">Gemini API Key</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                className="settings__input"
                type={showKey ? 'text' : 'password'}
                value={settings.geminiApiKey || ''}
                onChange={(e) => update('geminiApiKey', e.target.value)}
                placeholder="Loaded from .env automatically"
                style={{ flex: 1 }}
              />
              <button
                type="button"
                className="titlebar__icon-btn"
                style={{ padding: '0 12px', height: '38px', borderRadius: '6px', border: '1px solid #333' }}
                onClick={() => setShowKey(!showKey)}
                title={showKey ? 'Hide key' : 'Show key'}
              >
                {showKey ? '🙈' : '👁'}
              </button>
            </div>
            <p className="settings__hint">
              Free API key from Google AI Studio. Pre-loaded from your project <code>.env</code> file.
            </p>
          </div>

          <div className="settings__group">
            <label className="settings__label">Gemini Model</label>
            <select
              className="settings__select"
              value={settings.geminiModel || 'gemini-3.6-flash'}
              onChange={(e) => update('geminiModel', e.target.value)}
            >
              <option value="gemini-3.6-flash">Gemini 3.6 Flash (Fast & Recommended)</option>
              <option value="gemini-3.8-flash">Gemini 3.8 Flash (Latest Flash)</option>
              <option value="gemini-flash-latest">Gemini Flash Latest</option>
            </select>
          </div>
        </>
      )}

      {/* Ollama Local Details */}
      {provider === 'local' && (
        <>
          <div className="settings__group">
            <label className="settings__label">Ollama Server Endpoint</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                className="settings__input"
                type="text"
                value={settings.ollamaEndpoint || 'http://localhost:11434'}
                onChange={(e) => update('ollamaEndpoint', e.target.value)}
                placeholder="http://localhost:11434"
                style={{ flex: 1 }}
              />
              <button
                type="button"
                className="settings__test-btn"
                onClick={handleTestConnection}
                disabled={testingConnection}
              >
                {testingConnection ? 'Testing...' : 'Test Connection'}
              </button>
            </div>
            {connectionStatus && (
              <div
                className={`settings__status-badge ${
                  connectionStatus.ok ? 'settings__status-badge--success' : 'settings__status-badge--error'
                }`}
              >
                {connectionStatus.ok ? '🟢' : '🔴'} {connectionStatus.message}
              </div>
            )}
            <p className="settings__hint">
              Connects to your local Ollama instance (default <code>http://localhost:11434</code>).
            </p>
          </div>

          <div className="settings__group">
            <label className="settings__label">Ollama Model</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                className="settings__input"
                type="text"
                value={settings.ollamaModel || 'llama3.2:1b'}
                onChange={(e) => update('ollamaModel', e.target.value)}
                placeholder="llama3.2:1b"
                style={{ flex: 1 }}
              />
              {detectedModels.length > 0 && (
                <select
                  className="settings__select"
                  style={{ width: 'auto' }}
                  onChange={(e) => update('ollamaModel', e.target.value)}
                  value={detectedModels.includes(settings.ollamaModel) ? settings.ollamaModel : ''}
                >
                  <option value="" disabled>Select detected model...</option>
                  {detectedModels.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              )}
            </div>

            {/* Low-Disk Space Presets */}
            <div style={{ marginTop: '10px' }}>
              <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                Low-Storage Presets (Click to Select):
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {[
                  { id: 'llama3.2:1b', label: '⚡ Llama 3.2 1B (~1.3 GB)' },
                  { id: 'qwen2.5:0.5b', label: '🪶 Qwen 2.5 0.5B (~398 MB)' },
                  { id: 'smollm2:135m', label: '📦 SmolLM2 135M (~270 MB)' },
                ].map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="settings__test-btn"
                    style={{
                      height: '32px',
                      padding: '0 10px',
                      fontSize: '11px',
                      background: settings.ollamaModel === preset.id ? 'rgba(99, 102, 241, 0.25)' : 'rgba(255, 255, 255, 0.05)',
                      borderColor: settings.ollamaModel === preset.id ? '#6366f1' : 'rgba(255, 255, 255, 0.1)',
                      color: settings.ollamaModel === preset.id ? '#c7d2fe' : '#94a3b8',
                    }}
                    onClick={() => update('ollamaModel', preset.id)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <p className="settings__hint" style={{ marginTop: '10px' }}>
              Run in your terminal to install: <code>ollama run {settings.ollamaModel || 'llama3.2:1b'}</code>
            </p>
          </div>
        </>
      )}

      {/* Speech-to-Text Whisper Settings */}
      <div className="settings__group">
        <label className="settings__label">Local Whisper Speech-to-Text Model</label>
        <select
          className="settings__select"
          value={settings.whisperModel || 'Xenova/whisper-tiny.en'}
          onChange={(e) => update('whisperModel', e.target.value)}
        >
          <option value="Xenova/whisper-tiny.en">Whisper Tiny.en (~39 MB — Ultra Fast CPU Inference, Cached)</option>
          <option value="Xenova/whisper-base.en">Whisper Base.en (~73 MB — Balanced Accuracy)</option>
        </select>
        <p className="settings__hint">
          Runs directly on-device with ONNX Runtime for live meeting captions.
        </p>
      </div>

      <div className="settings__group">
        <label className="settings__label">
          Live Transcription Chunk Interval: <strong>{settings.chunkInterval || 5}s</strong>
        </label>
        <input
          type="range"
          min="3"
          max="15"
          step="1"
          value={settings.chunkInterval || 5}
          onChange={(e) => update('chunkInterval', parseInt(e.target.value, 10))}
          style={{ width: '100%', accentColor: '#6366f1' }}
        />
        <p className="settings__hint">
          Audio is chunked and transcribed every {settings.chunkInterval || 5} seconds to display live speech bubbles.
        </p>
      </div>

      <button className="settings__save-btn" onClick={handleSave}>
        Save Settings
      </button>

      {saved && (
        <div className="settings__toast">
          ✓ Settings saved successfully
        </div>
      )}
    </div>
  );
}
