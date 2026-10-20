import React, { useState, useEffect, useRef } from 'react';
import { useTimer } from '../hooks/useTimer';

export default function RecordingView({ status, liveTranscript = [], onStart, onStop }) {
  const [title, setTitle] = useState('');
  const isRecording = status.recording;
  const { display } = useTimer(isRecording, status.started_at);
  const transcriptEndRef = useRef(null);

  useEffect(() => {
    if (isRecording && transcriptEndRef.current) {
      transcriptEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [liveTranscript, isRecording]);

  const handleToggle = async () => {
    if (isRecording) {
      onStop();
    } else {
      await onStart(title || 'Meeting');
      setTitle('');
    }
  };

  return (
    <div className="recording">
      <input
        className="recording__title-input"
        type="text"
        placeholder="Meeting title..."
        value={isRecording ? (status.title || '') : title}
        onChange={(e) => setTitle(e.target.value)}
        disabled={isRecording}
        onKeyDown={(e) => e.key === 'Enter' && !isRecording && handleToggle()}
      />

      <div className="recording__btn-wrap">
        <button
          className={`recording__btn ${isRecording ? 'recording__btn--recording' : ''}`}
          onClick={handleToggle}
          title={isRecording ? 'Stop recording' : 'Start recording'}
        >
          {isRecording ? '⏹' : '⏵'}
        </button>
        {isRecording && <div className="recording__btn-ring" />}
      </div>

      {isRecording ? (
        <>
          <div className="recording__timer">{display}</div>
          <div className="recording__status">
            <div className="recording__status-dot" />
            <span className="recording__status-text">Continuous Live Transcription Active</span>
          </div>

          <div className="recording__live-container">
            <div className="recording__live-header">
              <div className="recording__live-badge">
                <span className="recording__live-pulse-dot" />
                Live Speech Feed (Whisper AI)
              </div>
              <div className="recording__live-count">
                {liveTranscript.length} {liveTranscript.length === 1 ? 'phrase' : 'phrases'} transcribed
              </div>
            </div>

            <div className="recording__live-scroll">
              {liveTranscript.length === 0 ? (
                <div className="recording__live-empty">
                  <div className="recording__live-empty-icon">🎙️</div>
                  <div>Listening for speech...</div>
                  <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>
                    Speak into your microphone or play system audio to see real-time transcription.
                  </div>
                </div>
              ) : (
                liveTranscript.map((chunk) => (
                  <div key={chunk.id} className="recording__live-bubble">
                    <span className="recording__live-timestamp">{chunk.timestamp}</span>
                    <span className="recording__live-text">{chunk.text}</span>
                  </div>
                ))
              )}
              <div ref={transcriptEndRef} />
            </div>
          </div>
        </>
      ) : (
        <div className="recording__idle-text">
          Enter a meeting title and hit the button to start recording.
          Speech will be continuously transcribed live on-device with local Whisper AI.
        </div>
      )}
    </div>
  );
}
