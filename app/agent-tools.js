'use strict';
/**
 * Gli strumenti con cui un agente apre altre sessioni (docs/plans/110): accende
 * e spegne il server, dice a app/pty.js cosa aggiungere a ogni sessione, porta
 * al renderer le schede da aprire.
 *
 * Sta in app/ perché vive fra IPC, pty e finestra; regole, protocollo e file
 * stanno in lib/. Electron arriva come parametro: i test usano dei finti.
 */
const { createMcpServer } = require('../lib/mcp-http');
const { createChildSessions, TOOLS, AGENTS } = require('../lib/child-sessions');
const { createChildEngine } = require('../lib/child-engine');
const { createChildLog } = require('../lib/child-log');
const { createAgentToolsStore } = require('../lib/agent-tools-store');
const { listProfiles } = require('../lib/command-profiles');
const { prepareWorktree } = require('../lib/child-worktree');
const { toolsInjection, promptProblem, taskSummary } = require('../lib/mcp-inject');
const { TOKEN_ENV, createToken, hashToken, findByToken } = require('../lib/session-tokens');

/* OSC 9 di Codex: gli unici stati che il renderer può inoltrare */
const OSC_STATES = new Set(['waiting', 'permission']);
/* I metadati si scrivono in tmux dopo la nascita della sessione: un agente
   veloce si presenta prima che ci sia l'hash del suo token. */
const BIRTH_TRIES = 30;
const BIRTH_RETRY_MS = 100;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * @param {{ ipcMain: Electron.IpcMain, ptys: () => object, profiles: () => { load: () => object },
 *   signalStore: () => { read: (key: string) => string|null },
 *   sendToRenderer: (channel: string, payload: unknown) => void, dir: string, openTimeoutMs?: number }} o
 */
function createAgentTools({ ipcMain, ptys, profiles, signalStore, sendToRenderer, dir, openTimeoutMs }) {
  const store = createAgentToolsStore({ dir });
  const log = createChildLog({ dir });
  const engine = createChildEngine({
    listSessions: () => ptys().listLive({ strict: true }),
    terminate: (name) => ptys().terminateSession(name),
    openTab: (request) => sendToRenderer('child-session-open', request),
    readSignal: (name) => signalStore().read(name),
    profiles: { load: () => profiles().load() },
    claudeProfileId: () => store.load().claudeProfileId,
    openTimeoutMs,
  });
  const children = createChildSessions({ engine, log, prepareWorktree, promptProblem });

  let server = null;
  let port = 0;
  let error = null;
  /** Hash dei token appena dati, non ancora visti in tmux. */
  const issued = new Set();

  async function authenticate(token) {
    const hash = hashToken(token);
    const look = async () => findByToken(await ptys().listLive({ strict: true }), token);
    let s = await look();
    for (let i = 0; !s && issued.has(hash) && i < BIRTH_TRIES; i += 1) {
      await sleep(BIRTH_RETRY_MS);
      s = await look();
    }
    issued.delete(hash);
    return s && { id: s.name, type: s.type, cwd: s.cwd, label: s.label, profileId: s.profileId, accountId: s.accountId };
  }

  async function turnOn() {
    if (server) return;
    const next = createMcpServer({ tools: TOOLS, authenticate, call: children.call });
    const wanted = store.load().port;
    port = await next.start(wanted);
    server = next;
    // La porta salvata è quella con cui sono nate le sessioni vive: se è
    // occupata se ne usa un'altra solo per questa volta
    if (!wanted) store.save({ port });
    else if (port !== wanted) error = `La porta ${wanted} è occupata: le sessioni già aperte non raggiungono gli strumenti, le nuove sì.`;
  }

  async function turnOff() {
    const old = server;
    server = null;
    if (old) await old.stop();
  }

  /** Accende o spegne secondo la preferenza salvata. Un errore si mostra nel dialogo. */
  async function apply() {
    error = null;
    try {
      if (store.load().enabled && ptys().viaTmux) await turnOn(); else await turnOff();
    } catch (e) {
      console.error('[agent-tools] server non avviato:', e);
      error = `Server degli strumenti non avviato: ${e.message}`;
    }
    return status();
  }

  /* Al dialogo vanno solo id e nomi: nei comandi possono esserci segreti */
  const claudeProfiles = () => listProfiles(profiles().load(), 'claude').map(({ id, label }) => ({ id, label }));

  function status() {
    const { enabled, claudeProfileId } = store.load();
    const known = claudeProfiles();
    return {
      available: ptys().viaTmux, enabled, running: Boolean(server), error,
      claudeProfiles: known, claudeProfileId: known.some((p) => p.id === claudeProfileId) ? claudeProfileId : null,
    };
  }

  // Una modifica alla volta: due clic veloci non devono lasciare due server
  let queue = Promise.resolve();
  const applyInOrder = (before = () => {}) => {
    queue = queue.then(before).then(apply, (e) => {
      console.error('[agent-tools] preferenza non salvata:', e);
      return { ...status(), error: `Preferenza non salvata: ${e.message}` };
    });
    return queue;
  };

  ipcMain.handle('agent-tools-get', async () => status());
  ipcMain.handle('agent-tools-set', async (event, { enabled, claudeProfileId } = {}) => applyInOrder(() => {
    store.save({
      ...(enabled !== undefined ? { enabled: enabled === true } : {}),
      ...(claudeProfileId !== undefined ? { claudeProfileId } : {}),
    });
  }));
  ipcMain.handle('agent-tools-log', async () => {
    try {
      return { ok: true, entries: log.list() };
    } catch (e) {
      console.error('[agent-tools] registro non leggibile:', e);
      return { ok: false, error: 'Registro non leggibile.', entries: [] };
    }
  });
  ipcMain.on('agent-osc-signal', (event, { id, state } = {}) => {
    const session = OSC_STATES.has(state) ? ptys().sessionOf(id) : null;
    if (session) children.noteState(session, state);
  });

  /**
   * Cosa aggiungere a una sessione che sta per nascere.
   * `restored`: la parentela di una figlia ricreata dopo un riavvio.
   * @returns {{ args: string[], env: object, meta: object } | { error: string } | null}
   */
  function extrasFor({ type, childRequest = null, restored = null }) {
    if (childRequest) return engine.extrasFor(type, childRequest);
    if (restored) {
      return { args: [], env: { [TOKEN_ENV]: '' }, meta: { parent: restored.parent, parent_label: taskSummary(restored.parentLabel), task: taskSummary(restored.task) } };
    }
    if (!server || !AGENTS.includes(type)) return null;
    const token = createToken();
    const hash = hashToken(token);
    issued.add(hash);
    return { ...toolsInjection(type, { port, token }), meta: { mcp_hash: hash } };
  }

  return { start: () => applyInOrder(), stop: turnOff, extrasFor, childStarted: engine.started, noteState: children.noteState };
}

module.exports = { createAgentTools };
