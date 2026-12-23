'use strict';
/* Il motore delle sessioni figlie sopra le sessioni dell'app (docs/plans/110):
 * l'interfaccia che lib/child-sessions.js si aspetta, tradotta in sessioni
 * tmux, file dei segnali e conversazioni su disco.
 *
 * La scheda la apre il renderer: qui si tiene la richiesta in attesa, e al
 * renderer va solo il suo numero. Il compito lo riprende il main allo spawn. */
const crypto = require('crypto');
const path = require('path');
const { childInjection, childProfile, taskSummary } = require('./mcp-inject');
const { findCodexConversation, codexFileState, claudeFileState, conversationFile, readChildMessages, NOT_FOUND } = require('./child-transcript');
const { claudeQuotaTarget } = require('./usage/claude-target');
const { findProfile, resolveProfileCommand } = require('./command-profiles');

const OPEN_TIMEOUT_MS = 30000;
/* La conversazione nasce appena l'agente riceve il compito. Se dopo questo
   tempo non c'è, è fermo prima: la prima volta in un progetto chiede se
   fidarsi della cartella, e quella domanda non manda nessun segnale. */
const START_MS = 20000;
const SIGNAL_STATES = Object.freeze({ waiting: 'waiting', permission: 'permission' });

/**
 * @param {{ listSessions: () => Promise<object[]>, terminate: (name: string) => Promise<{ok: boolean}>,
 *   openTab: (request: object) => void, readSignal: (name: string) => string|null,
 *   profiles: { load: () => object }, claudeProfileId?: () => string|null, openTimeoutMs?: number }} o
 *   `claudeProfileId` il profilo scelto per i Claude aperti da Codex
 */
function createChildEngine({ listSessions, terminate, openTab, readSignal, profiles, claudeProfileId = () => null, openTimeoutMs = OPEN_TIMEOUT_MS }) {
  /** Schede chieste al renderer e non ancora nate. */
  const pending = new Map();
  /** Sessione → conversazione di Codex, trovata una volta sola. */
  const codexConversations = new Map();
  /** Sessione → file della conversazione di Claude, cercato una volta sola. */
  const claudeFiles = new Map();

  const find = async (id) => (await listSessions()).find((s) => s.name === id) || null;

  function start({ mother, agent, prompt, name, cwd }) {
    const { profile, error } = childProfile(profiles.load(), mother, agent, claudeProfileId());
    if (error) return Promise.resolve({ ok: false, error });
    const childRequest = crypto.randomUUID();
    const task = taskSummary(prompt);
    const conversationId = agent === 'claude' ? crypto.randomUUID() : null;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(childRequest);
        resolve({ ok: false, error: 'La finestra di PizzaManager non ha aperto la scheda.' });
      }, openTimeoutMs);
      const settle = (r) => { clearTimeout(timer); pending.delete(childRequest); resolve(r.ok ? { ...r, profile: profile.label || null } : r); };
      pending.set(childRequest, { used: false, agent, prompt, conversationId, task, mother, settle });
      openTab({
        childRequest, conversationId, type: agent, name, cwd, commandProfileId: profile.id, task, parent: mother.id, parentLabel: mother.label,
        claudeAccountId: agent === 'claude' && mother.type === 'claude' ? mother.accountId || null : null,
      });
    });
  }

  /** Quello che serve allo spawn di una figlia chiesta da `start`. Vale una volta sola. */
  function extrasFor(type, childRequest) {
    const p = pending.get(childRequest);
    if (!p || p.used || p.agent !== type) return { error: 'Richiesta di sessione non valida o scaduta.' };
    p.used = true;
    const { args, env } = childInjection(type, { prompt: p.prompt, conversationId: p.conversationId });
    return {
      args, env,
      meta: { parent: p.mother.id, parent_label: taskSummary(p.mother.label), task: p.task, ...(p.conversationId ? { resume_id: p.conversationId } : {}) },
    };
  }

  /** Com'è andato lo spawn. */
  function started(childRequest, result) {
    const p = pending.get(childRequest);
    if (p) p.settle(result.ok ? { ok: true, id: result.session, cwd: result.cwd } : { ok: false, error: result.error });
  }

  /** Le conversazioni di Codex stanno in CODEX_HOME, se il comando o l'ambiente lo spostano. */
  function codexSessionsRoot(session) {
    const profile = findProfile(profiles.load(), 'codex', session.profileId);
    const resolved = profile ? resolveProfileCommand(profile, { env: process.env }) : null;
    const home = (resolved && resolved.ok && resolved.env.CODEX_HOME) || process.env.CODEX_HOME;
    return home ? path.join(home, 'sessions') : undefined;
  }

  /** La stessa cartella di configurazione che ha usato lo spawn. */
  function claudeConfigDir(session) {
    const target = claudeQuotaTarget({ tab: { type: 'claude', commandProfileId: session.profileId }, profiles });
    return target && target.configDir;
  }

  const stateBeforeStart = (s) => (Date.now() - s.createdAt > START_MS ? 'permission' : 'running');

  function claudeState(s) {
    const signal = readSignal(s.name);
    if (signal) return SIGNAL_STATES[signal] || 'running';
    const file = claudeFiles.get(s.name) || conversationFile({ type: 'claude', conversationId: s.resumeId, configDir: claudeConfigDir(s) });
    if (!file) return stateBeforeStart(s);
    claudeFiles.set(s.name, file);
    return claudeFileState(file) || stateBeforeStart(s);
  }

  async function codexConversation(session) {
    const known = codexConversations.get(session.name);
    if (known) return known;
    const found = findCodexConversation({
      cwd: session.cwd, task: session.task, startedAt: session.createdAt, sessionsRoot: codexSessionsRoot(session),
      exclude: [...codexConversations.values()].map((c) => c.id),
    });
    if (found) codexConversations.set(session.name, found);
    return found;
  }

  async function state(id) {
    const s = await find(id);
    if (!s) return 'gone';
    if (s.type !== 'codex') return claudeState(s);
    const conversation = await codexConversation(s);
    if (conversation) return codexFileState(conversation.file);
    return stateBeforeStart(s);
  }

  async function messages(id) {
    const s = await find(id);
    if (!s) return { ok: false, error: 'La sessione è chiusa.' };
    if (s.type === 'codex') {
      const conversation = await codexConversation(s);
      return conversation ? readChildMessages({ type: 'codex', conversationId: conversation.id, sessionsRoot: codexSessionsRoot(s) }) : NOT_FOUND;
    }
    return readChildMessages({ type: 'claude', conversationId: s.resumeId, configDir: claudeConfigDir(s) });
  }

  return {
    start, state, messages, extrasFor, started,
    children: async (mother) => (await listSessions()).filter((s) => s.parent === mother).map((s) => ({ id: s.name, type: s.type })),
    stop: (id) => terminate(id),
  };
}

module.exports = { createChildEngine };
