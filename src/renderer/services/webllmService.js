/**
 * In-Browser WebGPU / WebLLM Service
 *
 * Runs compact LLMs (e.g. SmolLM2-135M ~90MB) entirely inside Electron's Chromium
 * renderer via WebGPU shaders. No external desktop service or Ollama required.
 */

let engineInstance = null;
let currentModelName = null;

export async function isWebGpuSupported() {
  if (typeof navigator === 'undefined' || !navigator.gpu) return false;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

export async function generateMomWithWebLlm(transcript, title, modelName = 'SmolLM2-135M-Instruct-q4f16_1-MLC', onProgress) {
  const supported = await isWebGpuSupported();
  if (!supported) {
    throw new Error('WebGPU is not available or supported by your graphics hardware/driver.');
  }

  const { CreateMLCEngine } = await import('@mlc-ai/web-llm');

  const targetModel = modelName || 'SmolLM2-135M-Instruct-q4f16_1-MLC';

  if (!engineInstance || currentModelName !== targetModel) {
    if (onProgress) onProgress('Initializing WebGPU shader engine...');
    engineInstance = await CreateMLCEngine(targetModel, {
      initProgressCallback: (report) => {
        if (onProgress && report && report.text) {
          onProgress(report.text);
        }
      },
    });
    currentModelName = targetModel;
  }

  if (onProgress) onProgress('WebGPU model generating Minutes of Meeting...');

  const prompt = `You are an expert executive secretary generating structured Minutes of Meeting (MOM).
Title: ${title || 'Meeting'}

Transcript:
${transcript}

Return ONLY a valid JSON object matching this schema:
{
  "title": "${title || 'Meeting'}",
  "attendees": ["Person 1", "Person 2"],
  "agenda": ["Agenda item 1"],
  "discussion_points": ["Point 1", "Point 2"],
  "decisions": ["Decision 1"],
  "action_items": [{"task": "Task description", "owner": "Owner"}],
  "next_steps": ["Step 1"]
}`;

  const completion = await engineInstance.chat.completions.create({
    messages: [
      { role: 'system', content: 'You are a professional assistant that generates valid JSON meeting minutes.' },
      { role: 'user', content: prompt },
    ],
    temperature: 0.2,
    response_format: { type: 'json_object' },
  });

  const raw = completion.choices?.[0]?.message?.content || '{}';
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleaned);

  return {
    title: parsed.title || title || 'Meeting',
    attendees: Array.isArray(parsed.attendees) ? parsed.attendees : [],
    agenda: Array.isArray(parsed.agenda) ? parsed.agenda : [],
    discussion_points: Array.isArray(parsed.discussion_points) ? parsed.discussion_points : [],
    decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
    action_items: Array.isArray(parsed.action_items)
      ? parsed.action_items.map((i) => ({
          task: typeof i === 'string' ? i : (i.task || 'Task'),
          owner: typeof i === 'object' && i.owner ? i.owner : 'Team',
        }))
      : [],
    next_steps: Array.isArray(parsed.next_steps) ? parsed.next_steps : [],
  };
}
