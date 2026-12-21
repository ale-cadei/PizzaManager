/* I consumi della barra in un thread a parte (docs/plans/108).
 *
 * Il primo giro legge tutte le conversazioni della settimana: 500 MB misurati,
 * quasi due secondi. Nel main process fermava i terminali a ogni avvio: i
 * tasti restavano in coda e comparivano tutti insieme. Come per la ricerca
 * (lib/search-worker.js) lo stesso file fa da thread, quando lo carica un
 * Worker, e da client per il main (`createUsageWorker`).
 *
 * Il thread vive quanto l'app: la cache dei file già letti, quella di opencode
 * e quella della quota stanno lì dentro, e a regime un giro costa millisecondi.
 */
'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const ROLE = 'usage';

const failure = (e) => ({ ok: false, error: String((e && e.message) || e), usage: null });
/** Alla UI va solo il messaggio: lo stack resta nel log. */
const logged = (e) => { console.error('usage-snapshot fallito:', e); return failure(e); };

/**
 * L'ambiente con il PATH della shell di login. Il main lo chiede alla shell una
 * volta e lo tiene in memoria sua (lib/login-path.js): il thread non lo vede, e
 * senza non troverebbe un opencode installato con nvm. Le altre grafie della
 * chiave si tolgono: in un thread `Path` e `PATH` sono due voci anche su Windows.
 */
function applyLoginPath(env, loginPath) {
  if (!loginPath) return { ...env };
  const rest = Object.entries(env).filter(([k]) => k.toUpperCase() !== 'PATH');
  return { ...Object.fromEntries(rest), PATH: loginPath };
}

/**
 * L'ambiente del thread. Su Windows il main trova una variabile comunque sia
 * scritta (`$userprofile` in un profilo di comando), la copia che riceve un
 * thread no: qui si rimette la stessa regola.
 */
function threadEnv(env, loginPath, { platform = process.platform } = {}) {
  const next = applyLoginPath(env, loginPath);
  if (platform !== 'win32') return next;
  const keys = new Map(Object.keys(next).map((k) => [k.toUpperCase(), k]));
  return new Proxy(next, {
    get: (target, k) => (typeof k === 'string' && keys.has(k.toUpperCase()) ? target[keys.get(k.toUpperCase())] : target[k]),
  });
}

/** Con una home finta (test) si leggono solo i suoi file, e opencode non si lancia. */
function collectorsFor(home) {
  if (!home) return {};
  const { collectClaudeUsage } = require('./claude-usage');
  const { collectCodexUsage } = require('./codex-usage');
  const { collectOpencodeUsage } = require('./opencode-usage');
  return {
    claude: (o) => collectClaudeUsage({ ...o, home }),
    codex: (o) => collectCodexUsage({ ...o, home }),
    opencode: (o) => collectOpencodeUsage({ ...o, binary: null }),
  };
}

function runThread({ dir, home }) {
  const { collectUsage } = require('./index');
  const { createProfileStore } = require('../profiles');
  const profiles = dir ? createProfileStore({ dir }) : null;
  const collectors = collectorsFor(home);
  parentPort.on('message', async ({ id, active, tab, loginPath }) => {
    let result = null;
    try {
      process.env = threadEnv(process.env, loginPath);
      result = { ok: true, usage: await collectUsage({ active, tab, profiles, limitsDir: dir, collectors }) };
    } catch (e) {
      result = logged(e);
    }
    parentPort.postMessage({ id, result });
  });
}

if (!isMainThread && workerData && workerData.role === ROLE) runThread(workerData);

/**
 * Client per il main process. Il thread parte alla prima richiesta e, se muore,
 * riparte alla successiva.
 * @param {{ dir?: string|null, home?: string }} [opts] `dir` è la cartella dati
 *   (tetti osservati e profili): senza, niente quota chiesta al server. `home`
 *   diversa solo nei test
 * @returns {{ collect: (req?: {active?: object|null, tab?: object|null, loginPath?: string}) => Promise<object>,
 *             close: () => Promise<void> }}
 */
function createUsageWorker({ dir = null, home } = {}) {
  let worker = null;
  let lastId = 0;
  let pending = new Map(); // id -> { resolve, worker }

  function settle(id, result) {
    const waiting = pending.get(id);
    if (!waiting) return;
    pending = new Map([...pending].filter(([k]) => k !== id));
    // Da fermo il thread non deve tenere in vita il processo
    if (!pending.size && worker) worker.unref();
    waiting.resolve(result);
  }

  /** Il thread `w` non c'è più: risponde a chi aspettava lui, non a chi aspetta quello nuovo. */
  function lost(w, e) {
    if (worker === w) worker = null;
    [...pending].filter(([, p]) => p.worker === w).forEach(([id]) => settle(id, failure(e)));
  }

  function start() {
    const w = new Worker(__filename, { workerData: { role: ROLE, dir, home } });
    w.on('message', ({ id, result }) => settle(id, result));
    w.on('error', (e) => { logged(e); lost(w, e); });
    w.on('exit', () => lost(w, 'il thread dei consumi è terminato'));
    return w;
  }

  /** Non rifiuta mai: gli errori tornano come `{ ok: false, error, usage: null }`. */
  function collect({ active = null, tab = null, loginPath = '' } = {}) {
    lastId += 1;
    const id = lastId;
    return new Promise((resolve) => {
      try {
        if (!worker) worker = start();
        pending = new Map(pending).set(id, { resolve, worker });
        worker.ref();
        worker.postMessage({ id, active, tab, loginPath });
      } catch (e) {
        const failed = logged(e);
        if (pending.has(id)) settle(id, failed);
        else resolve(failed);
      }
    });
  }

  async function close() {
    const w = worker;
    if (!w) return;
    lost(w, 'lettura dei consumi interrotta');
    await w.terminate();
  }

  return { collect, close };
}

module.exports = { createUsageWorker, applyLoginPath, threadEnv };
