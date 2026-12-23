'use strict';
// Server MCP finto (streamable HTTP, risposte JSON): misura token e durata delle chiamate.
const http = require('http'); const fs = require('fs');
const TOKEN = process.env.SPIKE_TOKEN; const t0 = Date.now();
const log = (o) => fs.appendFileSync('server.log', JSON.stringify({ t: Math.round((Date.now() - t0) / 1000), ...o }) + '\n');
const TOOLS = [{ name: 'wait_session', description: 'Waits the given seconds, then returns a code.', inputSchema: { type: 'object', properties: { seconds: { type: 'number' } }, required: ['seconds'] } }];
http.createServer((req, res) => {
  const who = req.url; let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    const auth = req.headers.authorization === `Bearer ${TOKEN}`;
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    if (!auth) { log({ who, auth, raw: String(req.headers.authorization || 'assente').replace(TOKEN, 'TOKEN') }); res.writeHead(401).end(); return; }
    const m = JSON.parse(body); log({ who, auth, method: m.method, args: m.params && m.params.arguments, host: req.headers.host, origin: req.headers.origin });
    if (m.id === undefined) { res.writeHead(202).end(); return; }
    const send = (result) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result })); };
    if (m.method === 'initialize') return send({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'pizza', version: '0' } });
    if (m.method === 'tools/list') return send({ tools: TOOLS });
    if (m.method === 'tools/call') {
      const s = Number(m.params.arguments.seconds); let done = false;
      res.on('close', () => { if (!done) log({ who, event: 'CLIENT HA CHIUSO PRIMA', s }); });
      setTimeout(() => { done = true; log({ who, event: 'risposta', s }); send({ content: [{ type: 'text', text: `codice MARGHERITA-${s}` }] }); }, s * 1000);
      return;
    }
    send({});
  });
}).listen(0, '127.0.0.1', function () { fs.writeFileSync('port', String(this.address().port)); });
