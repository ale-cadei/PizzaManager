'use strict';
/* Il protocollo MCP che serve agli strumenti di PizzaManager (docs/plans/110):
 * JSON-RPC su HTTP con risposte JSON semplici. Funzioni pure: la rete sta in
 * lib/mcp-http.js, cosa fanno gli strumenti in lib/child-sessions.js. */

const SERVER_NAME = 'pizzamanager';
const FALLBACK_PROTOCOL = '2025-06-18';
const ERR = Object.freeze({ METHOD: -32601, PARAMS: -32602, INTERNAL: -32603 });

/**
 * I controlli che non dipendono da chi chiama. L'Host ferma il DNS rebinding;
 * un Origin, qualunque sia, vuol dire che la richiesta parte da una pagina web.
 * @returns {number|null} lo stato HTTP del rifiuto, null se si può proseguire
 */
function checkRequest({ method, headers }, port) {
  if (headers.origin !== undefined) return 403;
  if (headers.host !== `127.0.0.1:${port}` && headers.host !== `localhost:${port}`) return 403;
  return method === 'POST' ? null : 405;
}

const isMessage = (m) => Boolean(m) && typeof m === 'object' && !Array.isArray(m) && typeof m.method === 'string';

/**
 * @param {object} msg messaggio JSON-RPC già letto
 * @param {{ tools: object[], call: (name: string, args: unknown, ctx: object) => Promise<object>, ctx?: object }} o
 * @returns {Promise<{ status: number, body: object|null }>}
 */
async function handleMessage(msg, { tools, call, ctx }) {
  if (!isMessage(msg)) return { status: 400, body: null };
  if (msg.id === undefined) return { status: 202, body: null };
  const result = (value) => ({ status: 200, body: { jsonrpc: '2.0', id: msg.id, result: value } });
  const error = (code, message) => ({ status: 200, body: { jsonrpc: '2.0', id: msg.id, error: { code, message } } });
  const params = msg.params || {};

  switch (msg.method) {
    case 'initialize':
      return result({
        protocolVersion: params.protocolVersion || FALLBACK_PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: '1' },
      });
    // Claude lo chiede prima di initialize e accetta un risultato vuoto (spike, piano 110)
    case 'server/discover':
    case 'ping':
      return result({});
    case 'tools/list':
      return result({ tools });
    case 'tools/call':
      if (!tools.some((t) => t.name === params.name)) return error(ERR.PARAMS, 'Strumento sconosciuto.');
      try {
        return result(await call(params.name, params.arguments, ctx));
      } catch (e) {
        console.error(`[mcp] ${params.name}:`, e);
        return error(ERR.INTERNAL, 'Errore interno di PizzaManager.');
      }
    default:
      return error(ERR.METHOD, 'Metodo non supportato.');
  }
}

module.exports = { checkRequest, handleMessage, SERVER_NAME };
