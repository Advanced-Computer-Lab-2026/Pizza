const { MODEL } = require('./examPriorityRules');
const aiError = (message, code, status = 502) => Object.assign(new Error(message), { code, status, canUseNonAi: true });
function configuration() {
  let base;
  try { base = new URL(process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434'); }
  catch { throw aiError('The local Ollama address is invalid. Correct it or continue manually.', 'OLLAMA_CONFIG', 503); }
  if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || base.username || base.password ||
      base.pathname !== '/' || base.search || base.hash) throw aiError('Ollama must use a local loopback HTTP address. Correct it or continue manually.', 'OLLAMA_CONFIG', 503);
  const timeout = process.env.OLLAMA_TIMEOUT_MS === undefined ? 60000 : Number(process.env.OLLAMA_TIMEOUT_MS);
  if (!Number.isSafeInteger(timeout) || timeout < 1000 || timeout > 120000) throw aiError('The Ollama timeout must be between 1000 and 120000 milliseconds.', 'OLLAMA_CONFIG', 503);
  return { url: new URL('/api/chat', base).href, timeout };
}
// A single request. Callers validate application facts and retry at most once.
// No startup probes, model downloads, redirects or remote endpoints.
async function requestJson({ schema, messages, purpose, numPredict = 128, numCtx = 2048 }) {
  const { url, timeout } = configuration();
  let response;
  try {
    response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(timeout),
      body: JSON.stringify({ model: MODEL, stream: false, think: false, format: schema,
        options: { temperature: 0, num_predict: numPredict, num_ctx: numCtx }, messages }) });
  } catch (error) {
    if (['TimeoutError', 'AbortError'].includes(error.name)) throw aiError(`Local AI ${purpose} timed out. Try again or continue manually.`, 'OLLAMA_TIMEOUT', 504);
    throw aiError('Cannot reach local Ollama. Start the local service with qwen3:1.7b available, or continue manually.', 'OLLAMA_UNAVAILABLE', 503);
  }
  if (!response.ok) throw aiError(response.status === 404 ? 'qwen3:1.7b is not available in local Ollama. Continue manually or try again when it is available.'
    : `Local Ollama could not complete the ${purpose}. Try again or continue manually.`, 'OLLAMA_UNAVAILABLE', 503);
  if (Number(response.headers.get('content-length')) > 65536) throw new Error('Oversized model response.');
  let raw;
  try { raw = await response.text(); }
  catch (error) {
    if (['TimeoutError', 'AbortError'].includes(error.name)) throw aiError(`Local AI ${purpose} timed out. Try again or continue manually.`, 'OLLAMA_TIMEOUT', 504);
    throw error;
  }
  if (raw.length > 65536) throw new Error('Oversized model response.');
  const envelope = JSON.parse(raw);
  if (envelope.model !== MODEL || envelope.done !== true || envelope.done_reason === 'length' || envelope.message?.role !== 'assistant' ||
      typeof envelope.message.content !== 'string' || envelope.message.content.length > 4096) throw new Error('Unexpected model response.');
  return JSON.parse(envelope.message.content);
}
// REQ136: both AI stages use this one bounded retry and failure contract.
async function requestValidatedJson({ stage, purpose, schema, messages, validate, invalidMessage, invalidCode, numPredict, numCtx }) {
  const failure = (error, attempts) => Object.assign(error.canUseNonAi ? error : aiError(invalidMessage, invalidCode),
    { recovery: { stage, attempts, maxAttempts: 2 } });
  try { configuration(); } catch (error) { throw failure(error, 0); }
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const value = await requestJson({ schema, purpose, messages: messages(attempt), numPredict, numCtx });
      return { value: validate(value), model: MODEL, attempts: attempt };
    } catch (error) { lastError = failure(error, attempt); }
  }
  throw lastError;
}
module.exports = { aiError, configuration, requestJson, requestValidatedJson };
