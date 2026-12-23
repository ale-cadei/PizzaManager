// lib/mcp-protocol.js e lib/mcp-http.js: il server degli strumenti (piano 110)
const assert = require('node:assert');
const { test } = require('node:test');
const http = require('node:http');
const { handleMessage, checkRequest } = require('../lib/mcp-protocol');
const { createMcpServer } = require('../lib/mcp-http');

const TOOLS = [{ name: 'eco', description: 'ripete', inputSchema: { type: 'object' } }];
const call = async (name, args) => ({ content: [{ type: 'text', text: `${name}:${args.x}` }] });
const msg = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });

test('initialize ripete la versione del protocollo chiesta dal client', async () => {
  const r = await handleMessage(msg('initialize', { protocolVersion: '2025-06-18' }), { tools: TOOLS, call });
  assert.equal(r.status, 200);
  assert.equal(r.body.result.protocolVersion, '2025-06-18');
  assert.equal(r.body.result.serverInfo.name, 'pizzamanager');
});

test('tools/list e tools/call', async () => {
  assert.deepEqual((await handleMessage(msg('tools/list'), { tools: TOOLS, call })).body.result.tools, TOOLS);
  const r = await handleMessage(msg('tools/call', { name: 'eco', arguments: { x: 3 } }, 'a'), { tools: TOOLS, call });
  assert.equal(r.body.id, 'a');
  assert.equal(r.body.result.content[0].text, 'eco:3');
});

test('strumento sconosciuto e metodo sconosciuto: errori JSON-RPC', async () => {
  assert.equal((await handleMessage(msg('tools/call', { name: 'altro' }), { tools: TOOLS, call })).body.error.code, -32602);
  assert.equal((await handleMessage(msg('resources/list'), { tools: TOOLS, call })).body.error.code, -32601);
});

test('server/discover di Claude riceve un risultato vuoto, le notifiche un 202', async () => {
  assert.deepEqual((await handleMessage(msg('server/discover'), { tools: TOOLS, call })).body.result, {});
  const r = await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, { tools: TOOLS, call });
  assert.deepEqual(r, { status: 202, body: null });
});

test('un messaggio malformato è un 400', async () => {
  for (const m of [null, [], 'x', { id: 1 }]) assert.equal((await handleMessage(m, { tools: TOOLS, call })).status, 400);
});

test('un errore dello strumento non fa uscire dettagli interni', async () => {
  const oldError = console.error; console.error = () => {};
  try {
    const r = await handleMessage(msg('tools/call', { name: 'eco' }), { tools: TOOLS, call: async () => { throw new Error('/percorso/segreto'); } });
    assert.equal(r.body.error.code, -32603);
    assert.ok(!JSON.stringify(r).includes('segreto'));
  } finally { console.error = oldError; }
});

test('checkRequest: solo POST, solo il nostro Host, mai da una pagina web', () => {
  const ok = { host: '127.0.0.1:4000' };
  assert.equal(checkRequest({ method: 'POST', headers: ok }, 4000), null);
  assert.equal(checkRequest({ method: 'POST', headers: { host: 'localhost:4000' } }, 4000), null);
  assert.equal(checkRequest({ method: 'GET', headers: ok }, 4000), 405);
  assert.equal(checkRequest({ method: 'POST', headers: { host: 'evil.example:4000' } }, 4000), 403, 'DNS rebinding');
  assert.equal(checkRequest({ method: 'POST', headers: { host: '127.0.0.1:4001' } }, 4000), 403);
  assert.equal(checkRequest({ method: 'POST', headers: { ...ok, origin: 'http://127.0.0.1:4000' } }, 4000), 403);
  assert.equal(checkRequest({ method: 'POST', headers: { ...ok, origin: 'null' } }, 4000), 403);
});

function request(port, { body = '{}', headers = {}, method = 'POST' } = {}) {
  let req;
  const done = new Promise((resolve, reject) => {
    req = http.request({ host: '127.0.0.1', port, method, headers }, (res) => {
      let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
  return { req, done };
}

async function withServer(opts, fn) {
  const s = createMcpServer({ tools: TOOLS, authenticate: async (t) => (t === 'buono' ? { id: 'madre' } : null), call: async () => ({ content: [] }), ...opts });
  const port = await s.start(0);
  try { await fn(port, s); } finally { await s.stop(); }
}
const AUTH = { authorization: 'Bearer buono' };

test('http: la chiamata arriva con la sessione che la fa', async () => {
  let seen = null;
  await withServer({ call: async (name, args, ctx) => { seen = ctx.caller; return { content: [] }; } }, async (port) => {
    const r = await request(port, { headers: AUTH, body: JSON.stringify(msg('tools/call', { name: 'eco', arguments: {} })) }).done;
    assert.equal(r.status, 200);
    assert.deepEqual(seen, { id: 'madre' });
  });
});

test('http: senza token o con quello sbagliato 401, JSON rotto 400, corpo enorme 413', async () => {
  await withServer({}, async (port) => {
    assert.equal((await request(port).done).status, 401);
    assert.equal((await request(port, { headers: { authorization: 'Bearer altro' } }).done).status, 401);
    assert.equal((await request(port, { headers: AUTH, body: '{rotto' }).done).status, 400);
    assert.equal((await request(port, { headers: AUTH, body: 'x'.repeat(300 * 1024) }).done).status, 413);
  });
});

test('http: ascolta solo su 127.0.0.1', async () => {
  await withServer({}, async (port, s) => assert.equal(s.address().address, '127.0.0.1'));
});

test('http: se il client se ne va, l attesa si annulla', async () => {
  let aborted;
  const wasAborted = new Promise((r) => { aborted = r; });
  let started;
  const wasStarted = new Promise((r) => { started = r; });
  const slow = (name, args, { signal }) => new Promise((resolve) => {
    signal.addEventListener('abort', () => { aborted(true); resolve({ content: [] }); });
    started();
  });
  await withServer({ call: slow }, async (port) => {
    const { req, done } = request(port, { headers: AUTH, body: JSON.stringify(msg('tools/call', { name: 'eco' })) });
    done.catch(() => {});
    await wasStarted;
    req.destroy();
    assert.equal(await wasAborted, true);
  });
});

test('http: porta salvata occupata → se ne prende un altra', async () => {
  await withServer({}, async (port) => {
    const other = createMcpServer({ tools: [], authenticate: async () => null, call: async () => null });
    const got = await other.start(port);
    try { assert.notEqual(got, port); assert.ok(got > 0); } finally { await other.stop(); }
  });
});
