function apiError(message, status, errors = [], cause) {
  const error = new Error(message, cause ? { cause } : undefined);
  error.status = status;
  error.errors = Array.isArray(errors) ? errors : [];
  return error;
}

export async function api(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch('/api' + path, {
      method, credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (cause) {
    throw apiError('Cannot connect to the server. Please try again.', undefined, [], cause);
  }
  if (response.status === 204) return null;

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
    throw apiError(typeof data?.message === 'string' && data.message ? data.message : 'Request failed. Please try again.', response.status, data?.errors);
  }
  return data;
}
