// lib/child-engine.js: lo stato di una figlia Codex che non è ancora partita (piano 110)
const assert = require('node:assert');
const { test } = require('node:test');
const { createChildEngine } = require('../lib/child-engine');

const engineWith = (session) => createChildEngine({
  listSessions: async () => [session], terminate: async () => ({ ok: true }), openTab() {}, readSignal: () => null, profiles: { load: () => ({}) },
});
const codex = (ageMs) => ({ name: 'f', type: 'codex', cwd: '/cartella/che/non/esiste', task: 'compito mai visto', createdAt: Date.now() - ageMs });

test('Codex senza conversazione: all inizio sta partendo, poi è fermo su una domanda (fiducia nella cartella)', async () => {
  assert.equal(await engineWith(codex(1000)).state('f'), 'running');
  assert.equal(await engineWith(codex(60000)).state('f'), 'permission');
});

const fs = require('fs');
const os = require('os');
const path = require('path');
const { findCodexConversation, claudeTurnState } = require('../lib/child-transcript');

const claude = (ageMs) => ({ name: 'f', type: 'claude', cwd: '/x', resumeId: 'non-esiste', createdAt: Date.now() - ageMs });

test('Claude senza segnale e senza conversazione: dopo un po è fermo su una domanda', async () => {
  assert.equal(await engineWith(claude(1000)).state('f'), 'running');
  assert.equal(await engineWith(claude(60000)).state('f'), 'permission');
});

test('Claude senza hook: lo stato si ricava dalla conversazione', () => {
  const l = (type, message) => JSON.stringify({ type, message });
  const user = l('user', { role: 'user', content: 'fai' });
  const tool = l('assistant', { role: 'assistant', stop_reason: 'tool_use', content: [] });
  const end = l('assistant', { role: 'assistant', stop_reason: 'end_turn', content: [] });
  assert.equal(claudeTurnState([user, tool]), 'running');
  assert.equal(claudeTurnState([user, tool, end, JSON.stringify({ type: 'system' })]), 'waiting');
  assert.equal(claudeTurnState([user, end, user]), 'running');
  assert.equal(claudeTurnState([JSON.stringify({ type: 'system' })]), null);
});

test('Codex: si trova anche passando da un link simbolico', { skip: process.platform === 'win32' }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ais-link-')));
  const real = path.join(dir, 'vera'); const link = path.join(dir, 'link'); const day = path.join(dir, 'sessions', '2026', '12', '23');
  fs.mkdirSync(real); fs.symlinkSync(real, link); fs.mkdirSync(day, { recursive: true });
  const id = '11111111-2222-3333-4444-555555555555';
  const at = new Date().toISOString();
  fs.writeFileSync(path.join(day, `rollout-2026-12-23T10-00-00-${id}.jsonl`), [
    { timestamp: at, type: 'session_meta', payload: { id, cwd: real, timestamp: at } },
    { timestamp: at, type: 'event_msg', payload: { type: 'user_message', message: 'Compito: perché così' } },
  ].map((o) => JSON.stringify(o)).join('\n'));
  const found = findCodexConversation({ cwd: link, task: 'perché così', startedAt: Date.now() - 1000, sessionsRoot: path.join(dir, 'sessions') });
  assert.equal(found && found.id, id);
});
