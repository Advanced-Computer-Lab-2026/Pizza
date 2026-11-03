// Vite otherwise responds to a refused/reset backend connection with an empty 500.
export function apiProxyFailure(error, request, response) {
  console.warn(`[api proxy] ${request.method} ${request.url}: ${error.code || 'connection failure'}`);
  if (response.headersSent || response.writableEnded || response.destroyed) return;
  response.writeHead(503, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Retry-After': '1'
  });
  response.end(JSON.stringify({ message: 'The API server is temporarily unavailable or restarting. Wait a moment and retry. If this continues, check the backend terminal and database connection.' }));
}

export const devApiProxy = {
  target: 'http://127.0.0.1:5000',
  configure(proxy) { proxy.on('error', apiProxyFailure); }
};
