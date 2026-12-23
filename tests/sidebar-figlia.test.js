// La card di una sessione aperta da un agente dice da chi è nata e il compito (piano 110)
const assert = require('node:assert');
const { test } = require('node:test');
const { installDocument, createElement, descendants, createStorage } = require('./fake-dom');
const Groups = require('../renderer/session-groups');
const { createSidebar } = require('../renderer/sidebar');
const { META_KEYS, FIELD_SEP, parseSessionList } = require('../lib/tmux');

function cardHtml(session) {
  const restore = installDocument();
  try {
    const list = createElement('div');
    const sidebar = createSidebar({
      list, count: createElement('span'), storage: createStorage(), Icons: { markup: () => '' }, Slice: { markup: () => '' }, Groups,
      escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), onSelect() {}, onRename() {}, onClose() {},
    });
    sidebar.render([{ id: 'a', type: 'codex', name: 'Test', cwd: '/x', alive: true, ...session }], null);
    return descendants(list).find((n) => n.classes.has('session-item')).innerHTML;
  } finally { restore(); }
}

test('figlia: da chi è nata, col compito nel suggerimento, tutto escapato', () => {
  const html = cardHtml({ parent: 'ais-m', parentLabel: 'Ma<dre', task: 'di "ciao"' });
  assert.match(html, /aperta da Ma&lt;dre/);
  assert.match(html, /title="[^"]*di &quot;ciao&quot;/);
});

test('una sessione aperta dall utente non ha la riga', () => {
  assert.doesNotMatch(cardHtml({}), /aperta da/);
});

test('tmux: parentela, compito e hash tornano dalla lista', () => {
  const meta = { type: 'codex', parent: 'ais-m', parent_label: 'Madre', task: 'conta', mcp_hash: 'abc' };
  const [s] = parseSessionList(['ais-codex-1', '1000', '0', ...META_KEYS.map((k) => meta[k] || '')].join(FIELD_SEP));
  assert.deepEqual([s.parent, s.parentLabel, s.task, s.mcpHash], ['ais-m', 'Madre', 'conta', 'abc']);
});
