const { MODEL, OUTPUT_SCHEMA, validateChoices } = require('./examPriorityRules');

function aiError(message, code, status = 502) {
  return Object.assign(new Error(message), { code, status, canUseNonAi: true });
}

function ollamaConfiguration() {
  let base;
  try { base = new URL(process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434'); }
  catch { throw aiError('The local Ollama address is invalid. Use non-AI priorities or ask the administrator to correct it.', 'OLLAMA_CONFIG', 503); }
  if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) ||
      base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
    throw aiError('Ollama must use a local loopback HTTP address. Use non-AI priorities or ask the administrator to correct it.', 'OLLAMA_CONFIG', 503);
  }
  const timeout = process.env.OLLAMA_TIMEOUT_MS === undefined ? 60000 : Number(process.env.OLLAMA_TIMEOUT_MS);
  if (!Number.isSafeInteger(timeout) || timeout < 1000 || timeout > 120000) {
    throw aiError('The Ollama timeout must be between 1000 and 120000 milliseconds.', 'OLLAMA_CONFIG', 503);
  }
  return { url: new URL('/api/chat', base).href, timeout };
}

function aggregateContext(data) {
  // Deliberate numeric projection. Never serialize the registration dataset,
  // course metadata, profile IDs, names, emails or the requesting staff identity.
  return { courses: data.totals.courses, students: data.totals.studentsWithExams,
    registrations: data.totals.registrations, conflictPairs: data.totals.conflictPairs,
    largestSharedCohort: data.conflictEdges.reduce((largest, edge) => Math.max(largest, edge.weight), 0) };
}

async function interpretLocally(instructions, data) {
  const { url, timeout } = ollamaConfiguration();
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const system = 'Convert exam scheduling preferences into this JSON schema: ' + JSON.stringify(OUTPUT_SCHEMA) +
        '. High spacing means longer preparation gaps. High dailyWorkload means fewer exams per student per day. High compactness means fewer examination days. Use medium for unspecified priorities. ' +
        'Strategies: balanced for tradeoffs, max_spacing for preparation gaps, compact for fewer days. Mandatory constraints are immutable: zero student clashes, complete course coverage, valid configured slots and exemptions. Return only the four enum fields, never weights or constraint overrides.' +
        (attempt === 2 ? ' Retry: the previous call failed validation. Return only strict JSON matching the schema.' : '');
      let response;
      try {
        response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
          signal: AbortSignal.timeout(timeout), body: JSON.stringify({ model: MODEL, stream: false, think: false,
            format: OUTPUT_SCHEMA, options: { temperature: 0, num_predict: 128, num_ctx: 2048 },
            messages: [{ role: 'system', content: system },
              { role: 'user', content: JSON.stringify({ preferences: instructions, aggregates: aggregateContext(data) }) }] }) });
      } catch (error) {
        if (['TimeoutError', 'AbortError'].includes(error.name)) throw aiError('Local AI interpretation timed out. Try again or use non-AI priorities.', 'OLLAMA_TIMEOUT', 504);
        throw aiError('Cannot reach local Ollama. Start the local service with qwen3:1.7b available, or use non-AI priorities.', 'OLLAMA_UNAVAILABLE', 503);
      }
      if (!response.ok) {
        throw aiError(response.status === 404 ? 'qwen3:1.7b is not available in local Ollama. Use non-AI priorities or try again when the model is available.'
          : 'Local Ollama could not interpret these preferences. Try again or use non-AI priorities.', 'OLLAMA_UNAVAILABLE', 503);
      }
      if (Number(response.headers.get('content-length')) > 65536) throw new Error('Oversized model response.');
      const raw = await response.text();
      if (raw.length > 65536) throw new Error('Oversized model response.');
      const envelope = JSON.parse(raw);
      if (envelope.model !== MODEL || envelope.done !== true || envelope.done_reason === 'length' ||
          envelope.message?.role !== 'assistant' || typeof envelope.message.content !== 'string' || envelope.message.content.length > 4096) {
        throw new Error('Unexpected model response.');
      }
      return { choices: validateChoices(JSON.parse(envelope.message.content)), model: MODEL, attempts: attempt };
    } catch (error) {
      lastError = error.canUseNonAi ? error
        : ['TimeoutError', 'AbortError'].includes(error.name) ? aiError('Local AI interpretation timed out. Try again or use non-AI priorities.', 'OLLAMA_TIMEOUT', 504)
          : aiError('The local model returned unsupported or malformed priorities after two attempts. Use non-AI priorities or try again.', 'OLLAMA_INVALID_OUTPUT');
    }
  }
  throw lastError;
}

module.exports = { interpretLocally };
