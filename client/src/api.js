import { showToast } from './ui/feedback.js';
import { startApiRead } from './apiReadActivity.js';

function apiError(message, status, errors = [], cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.status = status;
  error.errors = Array.isArray(errors) ? errors : [];
  return error;
}

async function request(path, options) {
  try {
    return await fetch('/api' + path, options);
  } catch (cause) {
    throw apiError('Cannot connect to the server. Please try again.', undefined, [], cause);
  }
}

// Reads a JSON response body, turning failures into readable errors that keep the HTTP status.
async function readJson(response) {
  let content;
  try {
    content = await response.text();
  } catch (cause) {
    throw apiError('The server response was interrupted. Please try again.', response.status, [], cause);
  }
  if (!content.trim()) {
    throw apiError('The server returned an empty response. Please try again.', response.status);
  }
  let data;
  try {
    data = JSON.parse(content);
  } catch (cause) {
    throw apiError('The server returned an invalid response. Please try again.', response.status, [], cause);
  }
  if (!response.ok) {
    const error = apiError(typeof data?.message === 'string' && data.message ? data.message : 'Request failed. Please try again.', response.status, data?.errors);
    if (['priorities', 'recommendation'].includes(data?.recovery?.stage) &&
        Number.isInteger(data.recovery.attempts) && data.recovery.attempts >= 0 && data.recovery.attempts <= 2 && data.recovery.maxAttempts === 2) {
      error.recovery = { stage: data.recovery.stage, attempts: data.recovery.attempts, maxAttempts: 2 };
    }
    throw error;
  }
  return data;
}

export async function api(path, { method = 'GET', body, notify = true, readOnly = false } = {}) {
  const changingData = !['GET', 'HEAD'].includes(method.toUpperCase());
  const finishRead = !changingData || readOnly ? startApiRead() : null;
  try {
    const options = {
      method, credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    };
    let data;
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await request(path, options);
        data = response.status === 204 ? null : await readJson(response);
        break;
      } catch (error) {
        // Never replay a write: the server may have committed it before disconnecting.
        const transient = error.status === undefined || [502, 503, 504].includes(error.status) ||
          (error.status === 500 && /empty response/.test(error.message));
        if (changingData || !transient || attempt >= 2) throw error;
        await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 250 : 750));
      }
    }
    if (notify && changingData && !path.includes('/validate') && !path.endsWith('/preview')) {
      const fallback = method.toUpperCase() === 'DELETE' ? 'The selected record was removed.'
        : 'Your changes were saved.';
      showToast(data?.message || fallback);
    }
    return data;
  } catch (error) {
    if (notify && changingData) showToast(error.message, 'error');
    throw error;
  } finally {
    finishRead?.();
  }
}

// REQ 56: downloads a file (such as a PDF) with its server-provided file name. A failure is read
// as the usual JSON error, and a response of the wrong type is refused, so a broken file is never saved.
export async function apiDownload(path, { type, filename } = {}) {
  const finishRead = startApiRead();
  try {
    const response = await request(path, { credentials: 'include', headers: { 'X-Requested-With': 'GUC-Portal' } });
    if (!response.ok) {
      await readJson(response);
      throw apiError('Request failed. Please try again.', response.status);
    }
    if (type && !(response.headers.get('Content-Type') || '').startsWith(type)) {
      throw apiError('The server returned an unexpected file. Please try again.', response.status);
    }
    let blob;
    try {
      blob = await response.blob();
    } catch (cause) {
      throw apiError('The download was interrupted. Please try again.', response.status, [], cause);
    }
    if (!blob.size) throw apiError('The server returned an empty file. Please try again.', response.status);
    const named = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1];
    return { blob, filename: named || filename };
  } finally {
    finishRead();
  }
}

// REQ 158: uploads a file as the raw request body (the server validates type, content and size).
// Like other writes it is never replayed automatically; callers retry with the same idempotency headers.
export async function apiUpload(path, file, headers = {}) {
  const response = await request(path, {
    method: 'POST', credentials: 'include',
    headers: { 'X-Requested-With': 'GUC-Portal', 'Content-Type': file.type || 'application/octet-stream', ...headers },
    body: file,
  });
  return readJson(response);
}

// Saves a downloaded file through a temporary link, as the schedule download (REQ 49) does.
export function saveFile({ blob, filename }) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  showToast('Your download is ready.');
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
