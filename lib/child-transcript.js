'use strict';
/* La conversazione di una sessione figlia (docs/plans/110): quale file è, cosa
 * dice e, per Codex, se il turno è finito.
 *
 * L'id di Claude lo si sceglie all'avvio (`--session-id`). Quello di Codex si
 * trova dopo: stessa cartella, nato dopo la scheda, con lo stesso compito. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { claudeSessionFiles, projectsDir } = require('./claude-sessions');
const { codexRolloutFiles, codexIdFromFile, rolloutFromLines, sessionsDir } = require('./codex-sessions');
const { claudeMessages, codexMessages, parseRecord } = require('./transcripts');
const { taskSummary, TASK_PREFIX } = require('./mcp-inject');

/* In testa al rollout ci sono le istruzioni di sistema, prima del compito */
const HEAD_BYTES = 512 * 1024;
/* L'inizio e la fine dell'ultimo turno stanno in fondo */
const TAIL_BYTES = 256 * 1024;
/* L'ora di nascita di tmux è in secondi, e i due orologi si leggono in momenti diversi */
const START_SLACK_MS = 2000;

const NOT_FOUND = Object.freeze({ ok: false, error: 'La conversazione non c\'è ancora: riprova fra poco.' });

function readLines(file, { head = 0, tail = 0 }) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const length = Math.min(size, head || tail);
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, head ? 0 : size - length);
    return buf.subarray(0, n).toString('utf8').split('\n');
  } finally {
    fs.closeSync(fd);
  }
}

const TURN_STATES = { task_started: 'running', task_complete: 'waiting', turn_aborted: 'waiting' };

/** @returns {'running'|'waiting'} dall'ultimo inizio o fine turno */
function codexTurnState(lines) {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const obj = parseRecord(lines[i]);
    const state = obj && obj.type === 'event_msg' && obj.payload && TURN_STATES[obj.payload.type];
    if (state) return state;
  }
  return 'running';
}

/**
 * Il turno di Claude dalla conversazione, per quando non ci sono hook (un
 * comando col suo `--settings`). null se non c'è ancora nessun messaggio.
 */
function claudeTurnState(lines) {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const obj = parseRecord(lines[i]);
    if (!obj || obj.isSidechain || (obj.type !== 'user' && obj.type !== 'assistant')) continue;
    return obj.type === 'assistant' && obj.message && obj.message.stop_reason === 'end_turn' ? 'waiting' : 'running';
  }
  return null;
}

const claudeFileState = (file) => claudeTurnState(readLines(file, { tail: TAIL_BYTES }));

const codexFileState = (file) => codexTurnState(readLines(file, { tail: TAIL_BYTES }));

function isTheTask(lines, task) {
  const first = codexMessages(lines).find((m) => m.role === 'user');
  if (!first || !first.text.startsWith(TASK_PREFIX)) return false;
  return taskSummary(first.text.slice(TASK_PREFIX.length)) === task;
}

/* Codex scrive il percorso vero, la madre può esserci arrivata da un link */
function realPath(p) {
  try { return fs.realpathSync(p); } catch { return p; }
}

/**
 * @param {{ cwd: string, task: string, startedAt: number, exclude?: string[], home?: string, sessionsRoot?: string }} o
 *   `task` come lo dà taskSummary; `exclude` le conversazioni già di altre sessioni
 * @returns {{ id: string, file: string } | null}
 */
function findCodexConversation({ cwd, task, startedAt, exclude = [], home, sessionsRoot = sessionsDir(home) }) {
  const since = startedAt - START_SLACK_MS;
  const folder = realPath(cwd);
  for (const file of codexRolloutFiles(sessionsRoot)) {
    if (exclude.includes(codexIdFromFile(file))) continue;
    try {
      if (fs.statSync(file).mtimeMs < since) continue;
      const lines = readLines(file, { head: HEAD_BYTES });
      const meta = rolloutFromLines(lines);
      if (meta && realPath(meta.cwd) === folder && Date.parse(meta.created) >= since && isTheTask(lines, task)) return { id: meta.id, file };
    } catch (e) {
      if (e.code !== 'ENOENT') console.error('[sessioni figlie] rollout non leggibile:', file, e.message);
    }
  }
  return null;
}

/* L'id non entra mai in un percorso: si cerca fra i file elencati */
function conversationFile({ type, conversationId, configDir, home, sessionsRoot = sessionsDir(home) }) {
  if (type === 'codex') return codexRolloutFiles(sessionsRoot).find((f) => codexIdFromFile(f) === conversationId) || null;
  const base = configDir ? path.join(configDir, 'projects') : projectsDir(home || os.homedir());
  if (!fs.existsSync(base)) return null;
  const hit = claudeSessionFiles(base).files.find((f) => f.id === conversationId);
  return hit ? hit.file : null;
}

/** @returns {Promise<{ ok: true, messages: Array<{role: string, text: string}> } | { ok: false, error: string }>} */
async function readChildMessages({ type, conversationId, configDir = null, home, sessionsRoot }) {
  const file = conversationId ? conversationFile({ type, conversationId, configDir, home, sessionsRoot }) : null;
  if (!file) return NOT_FOUND;
  const lines = (await fs.promises.readFile(file, 'utf8')).split('\n');
  return { ok: true, messages: type === 'codex' ? codexMessages(lines) : claudeMessages(lines) };
}

module.exports = { findCodexConversation, codexTurnState, codexFileState, claudeTurnState, claudeFileState, conversationFile, readChildMessages, NOT_FOUND };
