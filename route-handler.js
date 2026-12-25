const FALLBACK = '额度暂不可用，请稍后再试。';

function sendJson(res, status, value) {
  if (res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Wrap an authenticated status read in a route handler that always answers JSON.
 * DSH's webServer admits the request and passes the Peer; do not re-authenticate
 * the raw IncomingMessage here (0.3 changed that API).
 */
export function createStatusRouteHandler({ read, messages = {}, onUnavailable, onError }) {
  return async function statusRouteHandler(_req, res, peer) {
    try {
      if (!peer) {
        sendJson(res, 401, { error: '连接未通过认证，请重新打开或刷新 DSH。' });
        return;
      }
      const result = await Promise.resolve().then(read).catch(() => ({
        state: 'unavailable', code: 'read-failed', data: null,
      }));
      const ok = result?.state === 'ok';
      if (!ok) {
        try { onUnavailable?.(result); } catch {}
      }
      const code = ok ? 200 : result?.code === 'auth' ? 401
        : result?.state === 'not-configured' || result?.state === 'disabled' ? 503 : 502;
      const payload = ok
        ? { ...result.data, stale: !!result.stale, updatedAt: result.updatedAt ?? null }
        : { error: messages[result?.code] ?? messages[result?.state] ?? FALLBACK };
      sendJson(res, code, payload);
    } catch (error) {
      try { onError?.(error); } catch {}
      try {
        if (res.headersSent) {
          if (!res.writableEnded && !res.destroyed) res.end();
        } else {
          sendJson(res, 502, { error: FALLBACK });
        }
      } catch {
        if (!res.writableEnded && !res.destroyed) { try { res.end(); } catch {} }
      }
    }
  };
}
