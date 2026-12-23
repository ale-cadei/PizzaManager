'use strict';
/* Il server HTTP degli strumenti (docs/plans/110): solo su 127.0.0.1, un token
 * per sessione. La porta si riusa da un avvio all'altro: le sessioni tmux
 * sopravvivono all'app e tengono l'indirizzo con cui sono nate. */
const http = require('http');
const { checkRequest, handleMessage } = require('./mcp-protocol');

const HOST = '127.0.0.1';
const PATH = '/mcp';
const MAX_BODY_BYTES = 256 * 1024;
const BEARER_RE = /^Bearer (\S+)$/;

/** Il corpo della richiesta, o null se supera il limite. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (d) => {
      size += d.length;
      if (size <= MAX_BODY_BYTES) chunks.push(d);
    });
    req.on('end', () => resolve(size > MAX_BODY_BYTES ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

/**
 * @param {{ tools: object[], authenticate: (token: string|null) => Promise<object|null>,
 *   call: (name: string, args: unknown, ctx: { caller: object, signal: AbortSignal }) => Promise<object> }} o
 */
function createMcpServer({ tools, authenticate, call }) {
  let port = 0;

  async function respond(req, signal) {
    const refused = checkRequest(req, port);
    if (refused) return { status: refused, body: null };
    const token = (BEARER_RE.exec(req.headers.authorization || '') || [])[1] || null;
    const caller = token ? await authenticate(token) : null;
    if (!caller) return { status: 401, body: null };
    const text = await readBody(req);
    if (text === null) return { status: 413, body: null };
    return handleMessage(parseJson(text), { tools, call, ctx: { caller, signal } });
  }

  const server = http.createServer((req, res) => {
    const gone = new AbortController();
    res.on('close', () => { if (!res.writableFinished) gone.abort(); });
    respond(req, gone.signal).catch((e) => {
      console.error('[mcp] richiesta non riuscita:', e);
      return { status: 500, body: null };
    }).then(({ status, body }) => {
      if (res.destroyed) return;
      res.writeHead(status, body ? { 'content-type': 'application/json' } : {});
      res.end(body ? JSON.stringify(body) : undefined);
    });
  });

  const listen = (wanted) => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(wanted, HOST, () => {
      server.removeListener('error', reject);
      port = server.address().port;
      resolve(port);
    });
  });

  return {
    /** @returns {Promise<number>} la porta presa: quella chiesta, o un'altra se è occupata */
    start: (wanted = 0) => listen(wanted).catch((e) => {
      if (!wanted || (e.code !== 'EADDRINUSE' && e.code !== 'EACCES')) throw e;
      console.error(`[mcp] porta ${wanted} non disponibile (${e.code}): le sessioni già aperte non raggiungono gli strumenti`);
      return listen(0);
    }),
    stop: () => new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
    address: () => server.address(),
  };
}

module.exports = { createMcpServer, PATH };
