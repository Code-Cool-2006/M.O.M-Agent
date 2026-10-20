const assert = require('node:assert');
const { formatTimestamp, calculateRms, transcribeChunk } = require('./whisperService.js');
const { checkOllamaHealth, generateMomLocal, DEFAULT_OLLAMA_ENDPOINT } = require('./localLlmService.js');

async function runTests() {
  console.log('--- 1. Testing Whisper Service Helpers ---');
  assert.strictEqual(formatTimestamp(0), '[00:00]');
  assert.strictEqual(formatTimestamp(65), '[01:05]');
  assert.strictEqual(formatTimestamp(125), '[02:05]');
  console.log('✓ formatTimestamp passed');

  // Silence detection
  const silence = new Float32Array(16000 * 2);
  const rmsSilence = calculateRms(silence);
  assert.strictEqual(rmsSilence, 0);
  console.log('✓ calculateRms on silence = 0 passed');

  // Chunk transcription on silence should return null (no hallucination)
  const silentChunkResult = await transcribeChunk(silence, 0);
  assert.strictEqual(silentChunkResult, null);
  console.log('✓ transcribeChunk on silence correctly returned null (no hallucination)');

  console.log('\n--- 2. Testing Local LLM Service ---');
  // Check health on offline/dummy port
  const healthResult = await checkOllamaHealth('http://127.0.0.1:9999');
  assert.strictEqual(healthResult.ok, false);
  assert.ok(healthResult.error.includes('Could not connect'));
  console.log('✓ checkOllamaHealth gracefully handled offline port');

  // Test empty transcript handling
  const emptyMom = await generateMomLocal('', 'Team Standup');
  assert.strictEqual(emptyMom.title, 'Team Standup');
  assert.ok(Array.isArray(emptyMom.action_items));
  assert.ok(Array.isArray(emptyMom.decisions));
  console.log('✓ generateMomLocal on empty transcript produced valid fallback structure');

  console.log('\n--- 3. Testing Option 4: Heuristic NLP Engine (0 MB Offline) ---');
  const { generateMomHeuristic } = require('./heuristicNlpService.js');
  const sampleTranscript = [
    '[00:00] Good morning everyone, welcome to the Sprint Planning meeting.',
    '[00:05] Today we will discuss the auth service upgrade and database migration.',
    '[00:12] Alice: I will implement the OAuth token refresh by Wednesday.',
    '[00:18] Bob will test the database migration script on staging.',
    '[00:25] We decided to deploy the new auth service before Friday.',
    '[00:32] We agreed to postpone the UI redesign to the next sprint.',
    '[00:40] Next step is to schedule a follow-up sync on Thursday at 2 PM.',
  ].join('\n');

  const heuristicMom = generateMomHeuristic(sampleTranscript, 'Sprint Planning');
  assert.strictEqual(heuristicMom.title, 'Sprint Planning');
  assert.ok(heuristicMom.attendees.includes('Alice'), 'Expected Alice in attendees');
  assert.ok(heuristicMom.attendees.includes('Bob'), 'Expected Bob in attendees');
  assert.ok(heuristicMom.agenda.length > 0, 'Expected non-empty agenda');
  assert.ok(heuristicMom.decisions.length >= 1, 'Expected at least 1 decision');
  assert.ok(heuristicMom.action_items.length >= 2, 'Expected action items with owners');
  assert.ok(heuristicMom.action_items.some((a) => a.owner.toLowerCase() === 'bob'), 'Expected Bob action item');
  assert.ok(heuristicMom.next_steps.length >= 1, 'Expected at least 1 next step');
  console.log('✓ generateMomHeuristic successfully extracted attendees, decisions, action items, and next steps');

  console.log('\nAll automated verification tests passed successfully! 🎉');
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
