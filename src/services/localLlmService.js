const DEFAULT_OLLAMA_ENDPOINT = 'http://localhost:11434';
const DEFAULT_MODEL = 'llama3.2';

/**
 * Checks connectivity to the local Ollama instance and retrieves installed models.
 * @param {string} endpoint Base URL (e.g. http://localhost:11434)
 * @returns {Promise<{ ok: boolean, models: string[], error?: string }>}
 */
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
    // If /api/tags failed, also check OpenAI-compatible /v1/models (e.g. LM Studio)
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

/**
 * Generates Minutes of Meeting (MOM) from transcript using a local LLM (Ollama or OpenAI-compatible endpoint).
 * @param {string} transcript Spoken transcript of the call
 * @param {string} title Meeting title
 * @param {object} options Configuration { endpoint, model, sender }
 * @returns {Promise<object>} Structured MOM object
 */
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
  const model = options.model || DEFAULT_MODEL;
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

  // First try Ollama native endpoint (/api/generate)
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
      signal: AbortSignal.timeout(240000), // 4-minute timeout for CPU local inference
    });

    if (res.ok) {
      const data = await res.json();
      rawResponse = data.response || '';
      succeeded = true;
    }
  } catch (err) {
    console.warn(`Ollama native /api/generate attempt failed:`, err.message);
  }

  // If native failed, try OpenAI-compatible /v1/chat/completions (LM Studio, vLLM, etc.)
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

  // Sanitize and parse JSON response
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

  // Normalize fields to ensure renderer compatibility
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

module.exports = {
  DEFAULT_OLLAMA_ENDPOINT,
  DEFAULT_MODEL,
  checkOllamaHealth,
  generateMomLocal,
};
