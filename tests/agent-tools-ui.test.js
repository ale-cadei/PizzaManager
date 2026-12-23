// renderer/agent-tools-ui.js: interruttore e registro delle sessioni aperte dagli agenti (piano 110)
const assert = require('node:assert');
const { test } = require('node:test');
const { createAgentToolsDialog, describeEntry } = require('../renderer/agent-tools-ui');
const { createElement, descendants, fire } = require('./fake-dom');

function setup(state, entries = []) {
  const doc = createElement('html');
  doc.createElement = createElement;
  const els = Object.fromEntries(['backdrop', 'body', 'closeBtn'].map((k) => [k, createElement('div')]));
  els.backdrop.hidden = true;
  const sets = [];
  const api = {
    get: async () => state,
    set: async (change) => { sets.push(change); return { ...state, ...change }; },
    log: async () => ({ ok: true, entries }),
  };
  const dialog = createAgentToolsDialog({ doc, ...els, api });
  const texts = () => descendants(els.body).map((n) => n.textContent).filter(Boolean).join('\n');
  const toggle = () => descendants(els.body).find((n) => n.dataset.field === 'enabled');
  return { els, sets, dialog, texts, toggle };
}
const OFF = { available: true, enabled: false, running: false, error: null };

test('describeEntry: chi, cosa, dove; i rifiuti dicono perché', () => {
  const base = { at: 0, motherLabel: 'Madre', motherType: 'claude', agent: 'codex', name: 'Test', task: 'conta', cwd: '/p', worktree: null, error: null };
  assert.equal(describeEntry({ ...base, event: 'aperta' }).title, '«Madre» (Claude) ha aperto Codex · Test');
  assert.match(describeEntry({ ...base, event: 'aperta', profile: 'Lavoro' }).where, /profilo Lavoro/);
  assert.match(describeEntry({ ...base, event: 'aperta', worktree: 'feat/a' }).where, /feat\/a/);
  const no = describeEntry({ ...base, event: 'rifiutata', error: 'troppe' });
  assert.match(no.title, /non ha potuto aprire/); assert.equal(no.error, 'troppe');
  assert.match(describeEntry({ ...base, event: 'chiusa', agent: null, name: null }).title, /ha chiuso/);
});

test('si apre con lo stato vero e il registro; il testo degli agenti non diventa HTML', async () => {
  const s = setup(OFF, [{ event: 'aperta', at: 1, motherLabel: '<img src=x>', motherType: 'claude', agent: 'codex', task: '<b>x</b>', cwd: '/p' }]);
  await s.dialog.open();
  assert.equal(s.els.backdrop.hidden, false);
  assert.equal(s.toggle().checked, false);
  assert.match(s.texts(), /<img src=x>/); assert.match(s.texts(), /<b>x<\/b>/);
  assert.ok(!descendants(s.els.body).some((n) => /img|^b$/i.test(n.tagName || '')));
});

test('l interruttore vale subito', async () => {
  const s = setup(OFF);
  await s.dialog.open();
  s.toggle().checked = true;
  fire(s.toggle(), 'change', {});
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(s.sets, [{ enabled: true }]);
  assert.match(s.texts(), /Nessuna/);
});

test('con due profili Claude si sceglie quello per Codex; con uno solo la domanda non c è', async () => {
  const claudeProfiles = [{ id: 'p', label: 'Personale' }, { id: 'l', label: 'Lavoro' }];
  const buttons = (s) => descendants(s.els.body).filter((n) => n.dataset.field === 'claude-profile');
  const s = setup({ ...OFF, enabled: true, claudeProfiles, claudeProfileId: null });
  await s.dialog.open();
  assert.deepEqual(buttons(s).map((b) => b.textContent), ['Personale', 'Lavoro']);
  assert.match(s.texts(), /finché non scegli/i);
  fire(buttons(s)[1], 'click', {});
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(s.sets, [{ claudeProfileId: 'l' }]);
  assert.deepEqual(buttons(s).map((b) => b['aria-pressed'] ?? b.getAttribute('aria-pressed')), ['false', 'true']);
  assert.doesNotMatch(s.texts(), /finché non scegli/i);
  const one = setup({ ...OFF, claudeProfiles: claudeProfiles.slice(0, 1), claudeProfileId: null });
  await one.dialog.open();
  assert.equal(buttons(one).length, 0);
});

test('senza tmux è spento e spiega perché', async () => {
  const s = setup({ available: false, enabled: false, running: false, error: null });
  await s.dialog.open();
  assert.equal(s.toggle().disabled, true);
  assert.match(s.texts(), /tmux/);
});

test('un errore del server si vede', async () => {
  const s = setup({ available: true, enabled: true, running: false, error: 'porta negata' });
  await s.dialog.open();
  assert.match(s.texts(), /porta negata/);
});
