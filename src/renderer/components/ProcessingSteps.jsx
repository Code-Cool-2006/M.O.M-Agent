import React from 'react';

const STEPS = [
  { key: 'stopping', label: 'Stopping recording' },
  { key: 'uploading', label: 'Preparing audio' },
  { key: 'transcribing', label: 'Transcribing speech with Whisper AI' },
  { key: 'summarizing', label: 'Generating Minutes of Meeting with Ollama' },
  { key: 'done', label: 'Done!' },
];

function getStepState(stepKey, currentStep) {
  if (currentStep === 'error') return 'pending';
  // Treat retrying as active during transcribing/summarizing
  if (currentStep === 'retrying') return stepKey === 'transcribing' ? 'active' : 'pending';
  const currentIdx = STEPS.findIndex((s) => s.key === currentStep);
  const stepIdx = STEPS.findIndex((s) => s.key === stepKey);
  if (stepIdx < currentIdx) return 'done';
  if (stepIdx === currentIdx) return currentStep === 'done' ? 'done' : 'active';
  return 'pending';
}

export default function ProcessingSteps({ currentStep, progressMessage, errorMessage, onDismiss, onRetry }) {
  if (currentStep === 'error') {
    return (
      <div className="processing" style={{ maxWidth: '480px', margin: '0 auto', textAlign: 'center' }}>
        <div className="processing__title" style={{ color: '#ef4444' }}>Processing Error</div>
        <div style={{ color: '#d1d5db', fontSize: '14px', margin: '16px 0 24px', lineHeight: '1.5', background: 'rgba(239, 68, 68, 0.1)', padding: '14px 18px', borderRadius: '8px', border: '1px solid rgba(239, 68, 68, 0.3)', wordBreak: 'break-word' }}>
          {errorMessage || 'An error occurred during meeting processing.'}
        </div>
        <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
          {onRetry && (
            <button
              className="settings__save-btn"
              style={{ width: 'auto', padding: '8px 24px', background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', cursor: 'pointer' }}
              onClick={onRetry}
            >
              🔄 Retry Processing
            </button>
          )}
          {onDismiss && (
            <button
              className="settings__save-btn"
              style={{ width: 'auto', padding: '8px 24px', background: '#374151', cursor: 'pointer' }}
              onClick={onDismiss}
            >
              Dismiss
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="processing">
      <div className="processing__title">Processing Meeting</div>
      <div className="processing__steps">
        {STEPS.map((step) => {
          const state = getStepState(step.key, currentStep);
          return (
            <div
              key={step.key}
              className={`processing__step processing__step--${state}`}
            >
              <div className="processing__step-icon">
                {state === 'done' ? '✓' : state === 'active' ? '◌' : '○'}
              </div>
              <div className="processing__step-label">{step.label}</div>
            </div>
          );
        })}
      </div>
      {progressMessage && (
        <div style={{ color: '#9ca3af', fontSize: '13px', marginTop: '20px', textAlign: 'center' }}>
          {progressMessage}
        </div>
      )}
    </div>
  );
}
