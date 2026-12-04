/* Filtro dai contatori (docs/plans/100): un click su «N al lavoro» o «N da
   vedere» lascia nella sidebar solo quelle sessioni, un secondo click le
   rimostra tutte. I due si sommano (docs/plans/101): premuti entrambi, restano
   le sessioni al lavoro e quelle da vedere. Il filtro tiene i PROGETTI con
   almeno una sessione che lo passa, con tutte le loro sessioni
   (docs/plans/106). */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { test: ok } = require('node:test');
const { installDocument, createElement, descendants, createStorage, fire } = require('./fake-dom');
const Groups = require('../renderer/session-groups');
const { createSidebar, filterSessions, filterProjects } = require('../renderer/sidebar');

function mount(storage = createStorage({})) {
  const restore = installDocument();
  const list = createElement('div');
  const counters = createElement('div');
  const sidebar = createSidebar({
    list, count: createElement('span'), counters, storage,
    Icons: { markup: () => '' }, Slice: { markup: () => '' },
    Groups, escapeHtml: (s) => String(s),
    onSelect: () => {}, onClose: () => {}, onRename: () => {},
  });
  const [working, done] = counters.children;
  const cards = () => descendants(list).filter((n) => n.classes.has('session-item')).map((n) => n.dataset.id);
  const visibleCards = () => descendants(list)
    .filter((n) => n.classes.has('session-group-body') || n.classes.has('group-body'))
    .filter((b) => !b.hidden)
    .flatMap((b) => descendants(b).filter((n) => n.classes.has('session-item')).map((n) => n.dataset.id));
  const shown = () => counters.children.filter((c) => !c.hidden).map((c) => c.textContent);
  return { sidebar, list, working, done, cards, visibleCards, shown, restore };
}

// Ogni sessione nel suo progetto (`/a`, `/b`…), salvo dove il test dice altro
const s = (id, extra = {}) => ({ id, type: 'claude', name: id, cwd: `/${id}`, projectRoot: `/${id}`, alive: true, ...extra });
const sessions = () => [s('a', { running: true }), s('b', { needsAttention: true }), s('c'), s('d', { running: true })];

ok('filterSessions: nessun filtro le lascia tutte, gli altri tengono le loro, insieme si sommano', () => {
  const all = sessions();
  const ids = (filters) => filterSessions(all, filters).map((t) => t.id);
  assert.deepStrictEqual(ids([]), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(ids(null), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(ids(['working']), ['a', 'd']);
  assert.deepStrictEqual(ids(['done']), ['b']);
  assert.deepStrictEqual(ids(['working', 'done']), ['a', 'b', 'd']);
  assert.deepStrictEqual(ids(['boh']), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(ids(['boh', 'done']), ['b']);
});

ok('filterProjects: tiene tutte le sessioni dei progetti dove almeno una passa il filtro', () => {
  const all = [
    s('a', { running: true, projectRoot: '/uno' }), s('b', { projectRoot: '/uno' }),
    s('c', { needsAttention: true, projectRoot: '/due' }), s('d', { projectRoot: '/due' }),
    s('e', { projectRoot: '/tre' }),
  ];
  const keyOf = Groups.projectKeyOf;
  const ids = (filters) => filterProjects(all, filters, keyOf).map((t) => t.id);
  assert.deepStrictEqual(ids([]), ['a', 'b', 'c', 'd', 'e']);
  assert.deepStrictEqual(ids(['working']), ['a', 'b']);
  assert.deepStrictEqual(ids(['done']), ['c', 'd']);
  assert.deepStrictEqual(ids(['working', 'done']), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(ids(['boh']), ['a', 'b', 'c', 'd', 'e']);
});

ok('click su «al lavoro»: restano i progetti con sessioni al lavoro, con tutte le loro sessioni', () => {
  const m = mount();
  try {
    const all = [
      s('a', { running: true, projectRoot: '/uno' }), s('b', { projectRoot: '/uno' }),
      s('c', { needsAttention: true, projectRoot: '/due' }), s('d', { projectRoot: '/tre' }),
    ];
    m.sidebar.render(all, 'a');
    fire(m.working, 'click');
    assert.deepStrictEqual(m.cards(), ['a', 'b']);
    fire(m.done, 'click');
    assert.deepStrictEqual(m.cards(), ['c', 'a', 'b']);
    fire(m.working, 'click');
    assert.deepStrictEqual(m.cards(), ['c']);
  } finally { m.restore(); }
});

ok('col filtro un progetto che smette di lavorare resta; uno che comincia compare', () => {
  const m = mount();
  try {
    const all = [s('a', { running: true, projectRoot: '/uno' }), s('b', { projectRoot: '/uno' }), s('c', { projectRoot: '/due' })];
    m.sidebar.render(all, 'a');
    fire(m.working, 'click');
    m.sidebar.render(all.map((t) => (t.id === 'a' ? { ...t, running: false } : t)), 'a');
    assert.deepStrictEqual(m.cards(), ['a', 'b'], 'il progetto non deve sparire sotto il mouse');
    assert.strictEqual(m.sidebar.signal('c', { running: true }), false);
    m.sidebar.render(all.map((t) => (t.id === 'c' ? { ...t, running: true } : t)), 'a');
    assert.deepStrictEqual(m.cards(), ['c', 'a', 'b']);
  } finally { m.restore(); }
});

ok('i contatori sono bottoni premibili', () => {
  const m = mount();
  try {
    assert.strictEqual(m.working.tag, 'button');
    assert.strictEqual(m.working.getAttribute('aria-pressed'), 'false');
    assert.strictEqual(m.done.getAttribute('type'), 'button');
  } finally { m.restore(); }
});

ok('click su «al lavoro»: solo le sessioni che lavorano; secondo click: tutte', () => {
  const m = mount();
  try {
    m.sidebar.render(sessions(), 'a');
    fire(m.working, 'click');
    assert.deepStrictEqual(m.cards(), ['a', 'd']);
    assert.strictEqual(m.working.getAttribute('aria-pressed'), 'true');
    assert.ok(m.working.classes.has('is-active'));
    // I contatori contano sempre tutte, non solo quelle filtrate
    assert.deepStrictEqual(m.shown(), ['2 al lavoro', '1 da vedere']);
    fire(m.working, 'click');
    assert.deepStrictEqual(m.cards(), ['a', 'b', 'c', 'd']);
    assert.strictEqual(m.working.getAttribute('aria-pressed'), 'false');
  } finally { m.restore(); }
});

ok('click su «da vedere» dopo «al lavoro»: i filtri si sommano, uno non spegne l altro', () => {
  const m = mount();
  try {
    m.sidebar.render(sessions(), 'a');
    fire(m.working, 'click');
    fire(m.done, 'click');
    assert.deepStrictEqual(m.cards(), ['a', 'b', 'd']);
    assert.strictEqual(m.working.getAttribute('aria-pressed'), 'true');
    assert.strictEqual(m.done.getAttribute('aria-pressed'), 'true');
    assert.ok(m.working.classes.has('is-active') && m.done.classes.has('is-active'));
    fire(m.working, 'click');
    assert.deepStrictEqual(m.cards(), ['b']);
    assert.strictEqual(m.working.getAttribute('aria-pressed'), 'false');
  } finally { m.restore(); }
});

ok('con due filtri, quello che va a zero resta acceso e le sue card restano', () => {
  const m = mount();
  try {
    m.sidebar.render(sessions(), 'a');
    fire(m.working, 'click');
    fire(m.done, 'click');
    m.sidebar.signal('b', { needsAttention: false });
    assert.deepStrictEqual(m.cards(), ['a', 'b', 'd']);
    assert.strictEqual(m.done.getAttribute('aria-pressed'), 'true');
    assert.strictEqual(m.working.getAttribute('aria-pressed'), 'true');
  } finally { m.restore(); }
});

ok('con due filtri, una sessione che passa da al lavoro a da vedere resta in lista', () => {
  const m = mount();
  try {
    m.sidebar.render(sessions(), 'a');
    fire(m.working, 'click');
    fire(m.done, 'click');
    m.sidebar.signal('a', { needsAttention: true });
    m.sidebar.signal('a', { running: false });
    assert.deepStrictEqual(m.cards(), ['a', 'b', 'd']);
  } finally { m.restore(); }
});

ok('col filtro i gruppi chiusi si mostrano aperti, senza toccare i collassi salvati', () => {
  const storage = createStorage({ 'aisess.collapsedProjects': JSON.stringify(['/a', '/b', '/c', '/d']) });
  const m = mount(storage);
  try {
    m.sidebar.render(sessions(), 'a');
    assert.deepStrictEqual(m.visibleCards(), []);
    fire(m.done, 'click');
    assert.deepStrictEqual(m.visibleCards(), ['b']);
    fire(m.done, 'click');
    assert.deepStrictEqual(m.visibleCards(), []);
    assert.deepStrictEqual(JSON.parse(storage.getItem('aisess.collapsedProjects')), ['/a', '/b', '/c', '/d']);
  } finally { m.restore(); }
});

ok('col filtro un gruppo si può chiudere e riaprire, senza toccare i collassi salvati', () => {
  const storage = createStorage({});
  const m = mount(storage);
  try {
    const repo = { cwd: '/repo', projectRoot: '/repo' };
    const all = [
      s('a', { running: true, ...repo }), s('b', { needsAttention: true, projectRoot: '/b2' }),
      s('c', { projectRoot: '/c2' }), s('d', { running: true, ...repo }),
      s('x', { running: true, projectRoot: '/altro', cwd: '/altro' }),
    ];
    m.sidebar.render(all, 'a');
    fire(m.working, 'click');
    assert.deepStrictEqual(m.visibleCards(), ['x', 'a', 'd']);
    const header = (root) => descendants(m.list).find((n) => n.classes.has('group-header') && n.title && n.title.includes(root));
    fire(header('/repo'), 'click');
    assert.deepStrictEqual(m.visibleCards(), ['x'], 'col filtro il gruppo non si chiude');
    assert.strictEqual(storage.getItem('aisess.collapsedProjects'), null, 'il collasso col filtro è finito nei salvati');
    fire(header('/repo'), 'click');
    assert.deepStrictEqual(m.visibleCards(), ['x', 'a', 'd'], 'col filtro il gruppo non si riapre');
    fire(header('/repo'), 'click');
    fire(m.done, 'click');
    assert.deepStrictEqual(m.visibleCards(), ['x', 'b', 'a', 'd'], 'cambiando filtro i gruppi devono ripartire aperti');
    fire(m.done, 'click');
    fire(m.working, 'click');
    assert.deepStrictEqual(m.visibleCards(), ['x', 'b', 'c', 'a', 'd'], 'senza filtro tornano i collassi salvati');
  } finally { m.restore(); }
});

ok('col filtro una sessione che smette di lavorare resta in lista, senza ridisegnare', () => {
  const m = mount();
  try {
    m.sidebar.render(sessions(), 'a');
    fire(m.working, 'click');
    const before = descendants(m.list).filter((n) => n.classes.has('session-item'));
    assert.strictEqual(m.sidebar.signal('a', { running: false }), true);
    assert.deepStrictEqual(m.cards(), ['a', 'd']);
    assert.deepStrictEqual(descendants(m.list).filter((n) => n.classes.has('session-item')), before);
    assert.deepStrictEqual(m.shown(), ['1 al lavoro', '1 da vedere']);
  } finally { m.restore(); }
});

ok('col filtro una sessione uscita resta anche ai render successivi', () => {
  const m = mount();
  try {
    const all = sessions();
    m.sidebar.render(all, 'a');
    fire(m.working, 'click');
    m.sidebar.render(all.map((t) => (t.id === 'a' ? { ...t, running: false } : t)), 'a');
    assert.deepStrictEqual(m.cards(), ['a', 'd']);
  } finally { m.restore(); }
});

ok('cambiando filtro le sessioni rimaste per inerzia se ne vanno', () => {
  const m = mount();
  try {
    const all = sessions().map((t) => (t.id === 'a' ? { ...t, running: false } : t));
    m.sidebar.render(sessions(), 'a');
    fire(m.working, 'click');
    m.sidebar.render(all, 'a');
    assert.deepStrictEqual(m.cards(), ['a', 'd']);
    fire(m.working, 'click');
    fire(m.working, 'click');
    assert.deepStrictEqual(m.cards(), ['d'], 'spegnere e riaccendere il filtro deve ripartire da capo');
    fire(m.done, 'click');
    assert.deepStrictEqual(m.cards(), ['b', 'd']);
  } finally { m.restore(); }
});

ok('col filtro una sessione nascosta che si mette al lavoro chiede un nuovo render', () => {
  const m = mount();
  try {
    const all = sessions();
    m.sidebar.render(all, 'a');
    fire(m.working, 'click');
    assert.strictEqual(m.sidebar.signal('c', { running: true }), false);
    m.sidebar.render(all.map((t) => (t.id === 'c' ? { ...t, running: true } : t)), 'a');
    assert.deepStrictEqual(m.cards(), ['a', 'c', 'd']);
  } finally { m.restore(); }
});

ok('quando il contatore filtrato va a zero il filtro resta acceso e si può spegnere', () => {
  const m = mount();
  try {
    m.sidebar.render(sessions(), 'a');
    fire(m.done, 'click');
    m.sidebar.signal('b', { needsAttention: false });
    assert.deepStrictEqual(m.cards(), ['b']);
    assert.strictEqual(m.done.getAttribute('aria-pressed'), 'true');
    assert.strictEqual(m.done.disabled, false, 'un filtro acceso a zero non si potrebbe più spegnere');
    fire(m.done, 'click');
    assert.deepStrictEqual(m.cards(), ['a', 'b', 'c', 'd']);
    assert.strictEqual(m.done.disabled, true);
  } finally { m.restore(); }
});

ok('index.html: la sezione si chiama «Aperte»', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
  assert.ok(/<div class="side-section">APERTE </.test(html));
  assert.ok(!html.includes('SESSIONI APERTE'));
});
