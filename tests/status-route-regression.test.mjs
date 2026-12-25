import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createStatusRouteHandler } from '../route-handler.js';

function mockResponse() {
  return {
    statusCode: 0, headers: null, body: '', headersSent: false, writableEnded: false, destroyed: false,
    writeHead(status, headers) { this.statusCode = status; this.headers = headers; this.headersSent = true; return this; },
    end(body) { if (body !== undefined) this.body += String(body); this.writableEnded = true; return this; },
  };
}
const messages = { auth: '认证失效', 'read-failed': '额度服务暂不可用', disabled: '已关闭' };

test('status route trusts the webServer-admitted Peer and returns JSON without re-admitting raw req', async () => {
  let reads = 0;
  const res = mockResponse();
  const handler = createStatusRouteHandler({ read: async () => { reads++; return { state: 'ok', data: { usage: { rolling: { percent: 12 } } }, stale: false, updatedAt: 123 }; }, messages });
  await handler({}, res, { id: 'owner-peer' });
  assert.equal(reads, 1);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { usage: { rolling: { percent: 12 } }, stale: false, updatedAt: 123 });
});

test('missing Peer gets a JSON 401 instead of an empty response', async () => {
  const res = mockResponse();
  await createStatusRouteHandler({ read: async () => ({ state: 'ok', data: {} }), messages })({}, res, undefined);
  assert.equal(res.statusCode, 401);
  assert.match(JSON.parse(res.body).error, /认证/);
});

test('unavailable and failed reads still answer JSON and invoke diagnostics', async () => {
  const seen = [];
  const res = mockResponse();
  await createStatusRouteHandler({
    read: async () => { throw new Error('vendor down'); }, messages,
    onUnavailable: r => seen.push(r.code),
  })({}, res, { id: 'p' });
  assert.equal(res.statusCode, 502);
  assert.equal(JSON.parse(res.body).error, '额度服务暂不可用');
  assert.deepEqual(seen, ['read-failed']);

  const res2 = mockResponse();
  await createStatusRouteHandler({ read: async () => ({ state: 'disabled', data: null }), messages })({}, res2, { id: 'p' });
  assert.equal(res2.statusCode, 503);
  assert.equal(JSON.parse(res2.body).error, '已关闭');
});

test('diagnostics or serialization failures cannot produce an empty 502', async () => {
  const res = mockResponse();
  const circular = {}; circular.self = circular;
  await createStatusRouteHandler({
    read: async () => ({ state: 'ok', data: circular }),
    messages, onUnavailable: () => { throw new Error('diagnostics failed'); },
    onError: () => { throw new Error('diagnostics failed'); },
  })({}, res, { id: 'p' });
  assert.equal(res.statusCode, 502);
  assert.match(JSON.parse(res.body).error, /稍后再试/);
});

test('server registration and client parser use the DSH 0.3 authenticated contract', () => {
  const dir = new URL('../', import.meta.url);
  const server = fs.readFileSync(new URL('index.js', dir), 'utf8');
  const client = fs.readFileSync(new URL('client.js', dir), 'utf8');
  assert.match(server, /auth:\s*'required'/);
  assert(!server.includes('connection.admit(req)'));
  assert(!client.includes('response.json()'));
  assert(client.includes('readStatusJson(response)'));
});
