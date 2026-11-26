/* Contatori in testa alla sidebar (docs/plans/99): quante sessioni stanno
   lavorando e quante hanno finito e aspettano di essere viste. Prendono il
   posto del selettore Tipo | Progetto: i gruppi sono sempre per progetto. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { test: ok } = require('node:test');
const { installDocument, createElement, descendants, createStorage } = require('./fake-dom');
const Groups = require('../renderer/session-groups');
const { createSidebar, sessionCounts } = require('../renderer/sidebar');

function mount() {
  const restore = installDocument();
  const list = createElement('div');
  const counters = createElement('div');
  const sidebar = createSidebar({
    list, count: createElement('span'), counters, storage: createStorage({}),
    Icons: { markup: () => '' }, Slice: { markup: () => '' },
    Groups, escapeHtml: (s) => String(s),
    onSelect: () => {}, onClose: () => {}, onRename: () => {},
  });
  const shown = () => counters.children.filter((c) => !c.hidden).map((c) => c.textContent);
  const disabled = () => counters.children.map((c) => !!c.disabled);
  return { sidebar, list, counters, shown, disabled, restore };
}

const s = (id, extra = {}) => ({ id, type: 'claude', name: id, cwd: '/repo', projectRoot: '/repo', alive: true, ...extra });

ok('sessionCounts: al lavoro chi gira, da vedere chi ha finito o chiede un permesso', () => {
  assert.deepStrictEqual(sessionCounts([
    s('a', { running: true }),
    s('b', { running: true }),
    s('c', { needsAttention: true }),
    s('d', { needsAttention: true, attentionKind: 'permission' }),
    s('e'),
  ]), { working: 2, done: 2 });
  assert.deepStrictEqual(sessionCounts([]), { working: 0, done: 0 });
  assert.deepStrictEqual(sessionCounts(null), { working: 0, done: 0 });
});

ok('contatori: il render li scrive, anche a zero restano visibili ma non si premono', () => {
  const m = mount();
  try {
    m.sidebar.render([s('a', { running: true }), s('b', { running: true }), s('c', { needsAttention: true })], 'a');
    assert.deepStrictEqual(m.shown(), ['2 al lavoro', '1 da vedere']);
    assert.deepStrictEqual(m.disabled(), [false, false]);
    m.sidebar.render([s('a', { running: true })], 'a');
    assert.deepStrictEqual(m.shown(), ['1 al lavoro', '0 da vedere']);
    assert.deepStrictEqual(m.disabled(), [false, true]);
    m.sidebar.render([s('a')], 'a');
    assert.deepStrictEqual(m.shown(), ['0 al lavoro', '0 da vedere']);
    assert.deepStrictEqual(m.disabled(), [true, true]);
  } finally { m.restore(); }
});

ok('contatori: un segnale li aggiorna senza ridisegnare le card', () => {
  const m = mount();
  try {
    m.sidebar.render([s('a'), s('b')], 'a');
    const before = descendants(m.list).filter((n) => n.classes.has('session-item'));
    assert.strictEqual(m.sidebar.signal('b', { running: true }), true);
    assert.deepStrictEqual(m.shown(), ['1 al lavoro', '0 da vedere']);
    m.sidebar.signal('b', { running: false });
    m.sidebar.signal('b', { needsAttention: true });
    assert.deepStrictEqual(m.shown(), ['0 al lavoro', '1 da vedere']);
    m.sidebar.signal('b', { needsAttention: false });
    assert.deepStrictEqual(m.shown(), ['0 al lavoro', '0 da vedere']);
    const after = descendants(m.list).filter((n) => n.classes.has('session-item'));
    assert.deepStrictEqual(after, before, 'le card sono state ricreate');
  } finally { m.restore(); }
});

ok('contatori: il segnale di una card non disegnata non li tocca', () => {
  const m = mount();
  try {
    m.sidebar.render([s('a')], 'a');
    assert.strictEqual(m.sidebar.signal('sconosciuta', { running: true }), false);
    assert.deepStrictEqual(m.shown(), ['0 al lavoro', '0 da vedere']);
  } finally { m.restore(); }
});

ok('contatori: senza sessioni dicono zero', () => {
  const m = mount();
  try {
    m.sidebar.render([], null);
    assert.deepStrictEqual(m.shown(), ['0 al lavoro', '0 da vedere']);
  } finally { m.restore(); }
});

ok('gruppi sempre per progetto: due tipi nella stessa radice stanno in un gruppo solo', () => {
  const m = mount();
  try {
    m.sidebar.render([s('a'), s('b', { type: 'shell' })], 'a');
    const groups = descendants(m.list).filter((n) => n.classes.has('session-group'));
    assert.strictEqual(groups.length, 1);
  } finally { m.restore(); }
});

ok('index.html: il selettore Tipo | Progetto non c è più, i contatori sì', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  assert.ok(!html.includes('group-mode-type') && !html.includes('group-mode-project'));
  assert.ok(html.includes('id="session-counters"'));
});

ok('stile: il bordo colorato solo sul contatore premuto', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'styles.css'), 'utf8');
  const rules = css.match(/\n[^\n{}]*\.session-counter[^{]*\{[^}]*\}/g) || [];
  const lit = rules.filter((r) => /border-color:\s*(var\(--(accent|action)\)|color-mix)/.test(r));
  assert.ok(lit.length > 0, 'nessun contatore acceso');
  lit.forEach((r) => assert.ok(/\.is-active/.test(r.split('{')[0]), `bordo acceso fuori dal filtro: ${r.trim()}`));
  assert.ok(!rules.some((r) => /\[hidden\]/.test(r)), 'i contatori non si nascondono più');
});

ok('stile: testata su una riga, contatori troncati con «…», in colonna solo se stretta', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'styles.css'), 'utf8');
  const section = css.match(/\n\.side-section \{[^}]*\}/);
  assert.ok(section && !/flex-wrap:\s*wrap/.test(section[0]), 'la testata va a capo: i contatori scendono sotto «Aperte»');
  assert.ok(/container-type:\s*inline-size/.test(section[0]), 'senza container la colonna non scatta');
  const counter = css.match(/\n\.session-counter \{[^}]*display:\s*inline-block[^}]*\}/);
  assert.ok(counter && /text-overflow:\s*ellipsis/.test(counter[0]) && /min-width:\s*0/.test(counter[0]),
    'i contatori non si stringono con «…»');
  assert.ok(/@container \(max-width: \d+px\) \{\s*\.session-counters \{ flex-direction: column/.test(css),
    'manca la colonna per la sidebar stretta');
});

ok('contatori: il numero sta anche in data-count, per la sidebar collassata', () => {
  const m = mount();
  try {
    m.sidebar.render([s('a', { running: true }), s('b', { running: true })], 'a');
    assert.deepStrictEqual(m.counters.children.map((c) => c.dataset.count), ['2', '0']);
    m.sidebar.signal('a', { running: false });
    assert.deepStrictEqual(m.counters.children.map((c) => c.dataset.count), ['1', '0']);
  } finally { m.restore(); }
});

ok('stile: a sidebar collassata i contatori restano, in colonna, solo pallino e numero', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'styles.css'), 'utf8');
  const hidden = css.match(/([^{}]*)\{\s*display:\s*none;\s*\}/g) || [];
  assert.ok(!hidden.some((r) => /#sidebar\.collapsed \.side-section\s*[,{]/.test(r)),
    'da collassata la testata coi contatori sparisce');
  assert.ok(/#sidebar\.collapsed \.session-counters \{[^}]*flex-direction:\s*column/.test(css),
    'da collassata i contatori non sono in colonna');
  assert.ok(/#sidebar\.collapsed \.session-counter::after \{[^}]*content:\s*attr\(data-count\)/.test(css),
    'da collassata il contatore non mostra il numero');
  assert.ok(/#sidebar\.collapsed #count \{\s*display:\s*none/.test(css), 'da collassata «(N)» non ci sta');
});
